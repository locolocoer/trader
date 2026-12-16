# Trader

一个后端、一个 Web 端、一个 Windows 桌面端的基金/多资产投资平台。

```
                                  ┌──────────────────────────────┐
  Web 浏览器 ── /api/trpc ───────▶ │  apps/server                 │
  Electron 桌面端 ── /api/trpc ──▶ │  Hono + tRPC + MariaDB       │
                                  └──────────────┬───────────────┘
                                                 │
  apps/web / apps/desktop / apps/server 共同依赖 packages/shared
  （契约类型、收益/TWR/策略计算、基金定投执行与持仓计算）
```

## 目录

| 路径 | 说明 |
| --- | --- |
| `apps/server` | 统一后端：Hono + tRPC + Drizzle + MariaDB；同时托管 Web 静态文件、定时更新净值并执行定投计划 |
| `apps/web` | Web 端：React + Vite + Tailwind + tRPC 客户端 |
| `apps/desktop` | Windows 桌面端：Electron + electron-vite + electron-updater |
| `packages/shared` | 三端共用：数据契约（zod）、组合收益/TWR/策略、基金分类/定投/持仓收益计算 |

## 新增能力（基金定投）

- **按 6 位基金代码识别基金**：输入基金代码，后端通过天天基金（东方财富）查询基金名称、类型、基金公司，并拉取历史净值。
- **保持现有分类并增加基金维度**：资产配置仍按沪深300、纳指100、标普500、标普红利低波50、其他科技、债券基金、黄金、现金八类展示；每只基金归属其中一个现有分类，分类下展开具体基金账户。基金自身还带细分类（A股宽基/行业、港股、美股宽基/行业、债券、商品等）。
- **每只基金独立账本**：在「资产配置」的分类下点开某只基金，即可看到该基金自己的份额、成本、最新净值、持仓/已实现/累计收益、定投计划和交易流水。
- **旧版汇总与基金账本衔接**：旧版按分类登记的金额会在分类下显示为「旧版未拆分」；在分类下选择一只基金并点「转入基金」，旧版分类余额减少、基金买入记录增加，分类合计保持不变。基金账户与旧版未拆分金额叠加参与当前持仓、配置权重和今日执行计算。
- **每只基金独立定投计划**：金额、每日/每周/每月、开始/结束日期、平台、备注；可启用/停用/编辑/删除。
- **自动执行**：后台定时任务在每个交易日收盘后更新净值；到期计划按最新已公布净值生成买入记录（`fund.plan.create` / 调度器均幂等，不会重复买同一期）。
- **自动收益**：持仓按移动加权平均成本计算；累计收益、已实现收益、持仓收益；自动生成逐日总市值净值做时间加权收益率（TWR）。
- **手动补录**：支持首次建仓/漏录时按日期补买、卖出；日常定投无需手工录入。
- **兼容旧数据**：旧版 `portfolio_states` JSON、收益记录、量化模拟盘原样保留。旧版按资产桶登记的持仓不会被猜测成某只基金，而是保留为「旧版未拆分」，可用转入功能分配给实际基金代码。

## 本地开发

环境：Node.js 22+、Windows/Linux。数据库可用 MariaDB 11。

```bash
npm install

# 后端：复制 apps/server/.env.example（或本地 .env）并配置 DATABASE_URL
# 建表（本地便携 MariaDB 3307）：
#   mariadb --skip-ssl -h 127.0.0.1 -P 3307 -u app -papp_local_pw nasdaq100 < apps/server/db/local-schema.sql
npm run dev          # 同时启动后端(3000) + Web(5173，/api 代理到后端)

npm run dev:desktop  # 启动 Electron 桌面端（默认连线上后端）
# 桌面端联调本地后端：
#   PowerShell: $env:TRADER_API_BASE='http://127.0.0.1:3000'; npm run dev:desktop
```

开发环境后端没有 Kimi OAuth 时，`apps/server/.env` 中 `LOCAL_AUTH=1` 开启本地口令登录；生产环境建议只配置 `LOCAL_AUTH_PASSWORD` 并限制访问，或切回 Kimi OAuth。

## 测试与构建

```bash
npm run typecheck    # 四个工作区类型检查
npm test             # 后端 vitest（需要本地 MariaDB，默认 3307 端口）
npm run build        # Web 构建到 apps/server/dist/public，再打包后端与桌面端
npm run package:desktop  # Windows NSIS 安装包（apps/desktop/dist）
```

后端测试中的数据库用例使用固定测试账户 id（900000001 等）并在结束时清理，不会碰真实账户。

## 后端 API（新增）

所有基金接口都要求登录；通过 tRPC `fund.*` 提供，Web 与桌面端共用：

| 接口 | 作用 |
| --- | --- |
| `fund.dashboard` | 基金账本总览：持仓、计划、交易、分类收益、TWR 曲线 |
| `fund.resolve` | 按基金代码识别基金、拉取历史净值并入库 |
| `fund.refresh` | 更新用户基金的净值并执行到期定投 |
| `fund.setAllocation` | 修改基金归属的现有资产配置分类 |
| `fund.importLegacy` | 把旧版某分类未拆分金额转入一只基金账户（同步减少旧版分类余额） |
| `fund.plan.create/update/delete` | 定投计划管理 |
| `fund.transaction.add/delete` | 手动买入/卖出补录（计划自动记录不可单独删除） |

## 数据库迁移

新增表（全为可重复执行的 `CREATE TABLE IF NOT EXISTS`）：

- `apps/server/db/migrations/0001_fund_ledger.sql`（线上/已有库执行）
- `apps/server/db/migrations/0002_fund_allocation.sql`（给基金增加所属现有分类列，并填充默认分类）
- `apps/server/db/local-schema.sql`（本地新库全量建表）

表：`funds`、`fund_nav_history`、`fund_plans`、`fund_transactions`。

## 部署

应用目录仍为 `/opt/nasdaq100`，只部署 `apps/server/dist`（`boot.js` + `public/`）：

```bash
npm run build
# 备份旧 dist 与数据库后：
# 1) 在 nasdaq100 库执行 0001_fund_ledger.sql
# 2) 上传 dist/ 到 /opt/nasdaq100/dist/
# 3) systemctl restart nasdaq100
```

环境变量与旧版一致；`HOST=127.0.0.1`、`PORT=8899`，由 Caddy 反代 TLS。`apps/server/api/runtime.ts` 会启动原有量化模拟盘调度器和新的基金净值/定投调度器（每 30 分钟一次，启动 20 秒后首次执行）。

## 桌面端发布

桌面端版本发布由 GitHub Actions 打包 Windows 安装包并通过 electron-updater 自动更新。发版前先确认后端基金接口已上线，再打标签（如 `v1.1.0`）。

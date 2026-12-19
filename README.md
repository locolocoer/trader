# Trader

一个后端、一个 Web 端、一个 Tauri 2 Windows 桌面端的基金账本 / 定投 / 行情看盘平台。v2 是全新软件：只从空的基金账本开始，旧版数据在升级前独立备份归档，不导入新软件。桌面端已经移除 Electron；界面由独立前端工程用 HTML/CSS 实现，登录、API、会话和自动更新由 Rust 负责。

```
                                      ┌──────────────────────────────┐
  Web 浏览器 ── /api/trpc ───────────▶ │  apps/server                 │
  桌面端（Rust 后端）── /api/trpc ──▶ │  Hono + tRPC + MariaDB       │
                                      └──────────────┬───────────────┘
                                                     │
  Web：React + Vite + packages/ui
  Desktop：Tauri 2 + 独立桌面前端（apps/desktop/ui）+ Rust 后端 / 系统 WebView2
  两端共享后端 API 与 packages/shared 数据契约；桌面端不引用 packages/ui、apps/web 的页面、路由或状态
```

## 目录

| 路径 | 说明 |
| --- | --- |
| `apps/server` | 统一后端：Hono + tRPC + Drizzle + MariaDB；托管 Web 静态文件、更新基金净值、执行定投计划 |
| `apps/web` | Web 端：React + Vite；用 HTTP 适配器接入共享界面 |
| `apps/desktop` | Windows 桌面端：Tauri 2；Rust 后端负责登录、API、会话和更新；独立 React 前端在 `ui/`，由系统 WebView2 渲染 |
| `apps/desktop/ui` | 桌面端独立界面：侧栏、资产配置、定投回测、行情、审计、设置与抽屉表单；不依赖 `packages/ui` 或 `apps/web` |
| `packages/ui` | Web 界面：侧边栏外壳、资产配置工作台（含定投管理）、定投回测、行情走势、审计、设置和登录组件 |
| `packages/shared` | 数据契约（zod）、基金分类/净值/持仓/TWR 计算、图表指标、接口类型 |

## 功能

- **资产配置**：保留沪深300、纳指100、标普500、标普红利低波50、其他科技、债券基金、黄金、现金八类；每只基金归属一个现有分类，分类下展开具体基金账户。每只基金有自己的份额、成本、最新净值、最新净值日收益额、持仓/已实现/累计收益、定投计划和交易流水。
- **工作台式交互**：资产配置页左侧是分类与基金树，右侧是选中基金的账本；左侧分类和基金账本内的「定投计划 / 交易流水」默认折叠，点击展开（搜索时自动展开匹配分类）。两端统一使用右侧抽屉表单；删除操作使用应用内确认，不跳转到独立的定投计划页面。
- **定投计划**：按 6 位基金代码设置每期金额和每日/每周/每月频率，选择归属分类；支持开始/结束日期（开始日期可早于今天，已到期期次会按历史净值补记）、平台、备注、启用/停用、编辑、删除和重置。美股 QDII 定投自动跳过 NYSE/Nasdaq 全天休市日（如感恩节）。
- **定投回测**：侧栏新增「定投回测」页面，从已添加的基金中选择一只，按开始/结束日期、每日/每周/每月和每期金额模拟纯定投（不含期初持仓）；每周/每月按开始日期的星期/日期对齐。结果展示总投入、期末份额、期末市值、收益、收益率、年化收益率（XIRR）、最大回撤和定投收益曲线。回测优先使用累计净值（含分红），缺少完整累计净值时回退单位净值并在结果中标注；只读取历史净值，不会创建计划或交易。
- **自动记账与刷新**：后台每 30 分钟刷新基金净值并执行到期计划；已到期但净值尚未公布的期次会先显示为「份额待确认」，提交时从现金账户扣款，净值公布后自动转为正式买入记录；QDII 定投按 T+2 个交易日、境内基金按 T+1 个交易日确认份额，确认前显示「份额待确认」，不计入持有份额和持仓成本，但金额仍计入总资产。重复执行不会重复扣款或重复买同一期。自动定投是账本记录，不会替你向基金平台下单。基金账本、审计、现金和回测基金列表会按账号缓存到本机 localStorage（5 分钟）：进入页面优先显示本机缓存，缓存过期后在后台刷新，写操作会立即淘汰相关缓存并重新拉取；页面上的手动刷新按钮仍会强制拉取。退出登录会清理当前账号的缓存。行情数据也使用本机缓存：报价 60 秒、日线历史 5 分钟、日内分时 15 秒；行情属于公共数据，多账号共用一份缓存，不受基金账本写操作失效影响。
- **定投历史**：每只计划可展开历史明细，逐期显示金额、状态（已执行 / 份额待确认 / 待执行 / 未执行 / 已撤销）、实际记账日、成交份额和净值；QDII 已成交但尚未确认份额的期次和境内基金未到下一净值日的期次显示为份额待确认。创建或编辑计划时，开始日期早于今天的到期期次会立即补记，重复保存不会重复入账。
- **手动补录与撤销**：首次建仓、漏录或卖出可按日期补录买入/卖出；手动交易和期初持仓可以删除，定投生成的记录可以撤销，撤销后该期不会再次自动补记。
- **重置定投计划**：计划卡上的“重置”会删除该计划及其自动生成的全部交易、份额待确认定投和跳过记录，并退回相应现金、重新计算持仓与收益；手工补录、期初持仓和其他计划不受影响，之后可以重新创建计划。
- **补记已有持仓**：在「添加基金 → 添加期初持仓」或基金账本的交易页里，按平台分别登记持有份额和该笔持仓成本，一次可以添加多笔；当前市值按最新净值计算，后续与定投/手动买入合并计算成本。
- **资产配置与收益**：资产配置顶部显示全部基金合并后的当日总收益、基金累计收益和 TWR（TWR 卡片同时显示年化收益率），并嵌入总收益曲线。基金详情保留当前市值、今日收益、持仓成本、持仓收益、已实现收益和累计收益；选中基金后，右侧自动显示该基金的累计收益曲线。日收益统一按「账户日」归属：境内基金使用净值日当天，QDII 使用净值日的下一个交易日，例如 QDII 12-17 净值计入 12-18 账户收益。顶部当日总收益、基金今日收益、总收益曲线和每日报告都按账户日汇总，QDII 的净值日滞后不会造成当日收益与曲线错开；当天还没有新净值时，今日收益和当日总收益显示「—」，并提示最近账户日及当日收益。
- **盘中预估收益**：在 A 股交易日正式净值尚未更新时，按持仓基金对应的指数/ETF 盘中行情估算当日收益；QDII 使用最近一个完整美股交易日的涨跌，并按账户日归入下一交易日。多数指数/ETF 基金显示「指数预估」，没有精确实时基准的主动或近似基金显示「参考预估」。已出正式净值的基金用正式数据，未出的用预估；今日收益、当日总收益和基金列表都用「预估」标识区分。预估不会写入正式收益曲线、累计收益、TWR 和每日报告；休市、行情缺失或没有基准时当日收益显示「—」。周末还会单独显示一行下一交易日 QDII 预估（按最近一个完整美股交易日收盘估算，仅 QDII）；境内基金仍需等下一交易日盘中再估。
- **月度收益与收益日历**：侧栏独立「月度收益」tab，按账户日把正式日收益汇总成月度复盘：本月收益、最佳/最差月份、月历热力、最佳/最差单日，以及本月主要贡献和拖累基金。可按月份切换；只统计正式净值，不含盘中预估。
- **账本导出 CSV**：设置页可导出持仓与基金、交易流水（含份额待确认）、定投计划、定投历史、每日收益记录和月度收益汇总六类 UTF-8 CSV（带 BOM，可直接用 Excel 打开）。文件在本机生成，不修改账本数据。
- **审计**：只读查看全部基金的交易、期初持仓、定投执行和份额待确认订单，支持按基金、日期、来源筛选，并可查看每条记录的原始快照；不新增数据库表。
- **总资产与累计投入**：资产配置顶部显示总资产额 = 基金市值 + 现金账户余额 + 份额待确认定投（含 QDII T+2 与境内 T+1 确认中金额）；累计投入也包含待确认金额。定投提交待确认订单或净值公布后确认份额时，在不考虑净值波动的情况下总资产不变。
- **现金账户**：全局一个用于定投扣款的现金余额；定投提交（含份额待确认）时自动减少，撤销、重置或删除尚未确认的定投时自动退回。入口在资产配置的「现金」分类里，展开分类后点击「现金账户」可查看余额、上次校准、最近变动和定期校准；不登记逐笔现金流水，也不要求把现金变动与基金定投匹配；手动买入、卖出和期初持仓不影响余额。
- **外观**：浅色优先的 Apple HIG 风格，默认浅色；设置里可切换浅色、深色或跟随系统，选择会保存在本机。所有颜色通过主题 token 定义，支持语义色、焦点光环、键盘操作和减少动效。
- **前端更新提示**：Web 入口 HTML 每次都重新验证、带哈希的静态资源长期缓存；页面会定时以及回到前台时检查线上构建，发现新版本就在右下角提示「刷新页面」，避免已部署的新版本在旧标签页里仍看不到。桌面端继续通过安装包自动更新。
- **行情走势**：指数、ETF、波动率行情；日线历史、日内分时。日内分时固定使用常规交易时段（美股 09:30–16:00 ET、A股 09:30–11:30 / 13:00–15:00），未走完的时段留空；美股日内优先使用东方财富公开行情，失败时回退 Nasdaq。包含 MA20/MA50/MA200、RSI、MACD 指标和常用涨跌/回撤/年线偏离指标。
- **每日报告**：每天 22:30（北京时间）通过 163 邮箱 SMTP 发送完整日报到 `flyingfry@163.com`（可通过环境变量修改收件人、发送时间和 SMTP）。内容包含总资产、现金、当日总收益、累计收益、持仓基金、定投计划、份额待确认和市场快照。报告里的当日总收益和基金今日收益也按账户日判断，当天还没有新净值时显示「—」并提示最近账户日。HTML 报告采用两列卡片式行布局，窄屏阅读时也不会出现多列数字相互挤压错位。SMTP 授权码只从服务器环境变量读取。
- **设置**：账户、版本、数据与执行说明；桌面端带自动更新。

新软件不再包含：AI 交易助手、量化模拟盘、旧版按资产桶登记、旧版手工收益录入和旧版「今日执行」策略页面；收益统计仍只基于当前基金账本、交易和净值历史计算。

## 全新数据与旧数据备份

- 旧版数据在升级前通过备份脚本导出为 `.sql.gz` 归档，保存在服务器备份目录，并另存一份到本地备份目录。
- 新软件使用全新的数据库结构：仅 `users`、`market_snapshots`、`funds`、`fund_nav_history`、`fund_plans`、`fund_transactions`、`fund_plan_skips`、`fund_plan_pending_orders`、`cash_accounts`、`daily_report_logs`。
- `portfolio_states`、`quant_paper_states` 等旧表不保留在新库；旧软件代码、旧 API 和旧界面已移除。旧数据只在备份归档文件中，不参与运行，也不提供界面入口。
- 首次登录会在新库自动创建当前口令账户；基金账本从空开始。

## 本地开发

环境：Node.js 22+、Rust stable（Windows 桌面端需要 MSVC 工具链）、Windows/Linux。数据库可用 MariaDB 11。桌面端运行时需要系统 WebView2 Runtime（Windows 10/11 通常已自带）。Web 和桌面端默认共用线上后端。

```bash
npm install

# 后端：复制 apps/server/.env.example（或本地 .env）并配置 DATABASE_URL
# 本地便携 MariaDB 3307 建表（新库只含新软件表）：
#   mariadb --skip-ssl -h 127.0.0.1 -P 3307 -u app -papp_local_pw nasdaq100 < apps/server/db/local-schema.sql
npm run dev          # 后端(3000) + Web(5173，/api 代理到后端)

npm run dev:desktop  # 构建桌面前端 + 启动 Tauri 应用（默认连线上后端）
# 桌面端联调本地后端：
#   PowerShell: $env:TRADER_API_BASE='http://127.0.0.1:3000'; npm run dev:desktop
```

登录方式沿用网站访问口令，Web 与桌面端共用同一账号和同一份云端数据。桌面端不保存口令，Rust 后端在本机配置目录保存会话 cookie。

## 测试与构建

```bash
npm run typecheck    # shared / ui / server / web / desktop-ui 类型检查
npm test             # 后端 vitest（需要本地 MariaDB）
npm run build        # Web 构建到 apps/server/dist/public，再打包后端

npm run check:desktop    # cargo check
npm run test:desktop     # cargo test
npm run build:desktop    # 构建桌面前端 + Tauri release 可执行文件
npm run package:desktop  # Windows NSIS 安装包和 latest.yml（apps/desktop/dist）
```

## 后端 API（v2）

所有登录后的接口都通过 tRPC 提供，Web 和桌面端使用同一套契约：

| 接口 | 作用 |
| --- | --- |
| `auth.me` / `auth.logout` | 会话查询与退出；本地口令登录为 `POST /api/local/login` |
| `fund.dashboard` | 基金账本总览：基金、持仓、分类、计划、交易、总收益曲线与每只基金的收益曲线 |
| `fund.audit` | 审计全量记录：所有交易和份额待确认订单，不截断为 dashboard 的 500 条 |
| `fund.resolve` | 识别基金代码，拉取基金信息和历史净值 |
| `fund.refresh` | 刷新用户基金净值并执行到期定投 |
| `fund.setAllocation` | 修改基金归属的现有分类 |
| `fund.plan.create/update/delete/reset` | 定投计划管理；创建/更新时立即补记到期期次，重置会清空该计划的自动交易 |
| `fund.transaction.add/delete` | 手动买入/卖出补录；手动/期初记录删除，定投记录撤销并跳过该期 |
| `fund.opening.create` / `fund.opening.createMany` | 按持有份额和持仓成本登记期初持仓；`createMany` 一次写入多笔，每笔可分别填写平台和备注（旧客户端金额输入仍兼容） |
| `backtest.funds` | 返回可用于回测的已添加基金及各自可用净值区间 |
| `backtest.run` | 按基金、起止日期、频率和每期金额执行单只基金定投回测，返回指标和历史曲线 |
| `cash.get` / `cash.calibrate` | 查询或校准全局现金账户余额；定投执行/撤销/重置会自动扣减或退回现金 |
| `market.quotes` | 指数/ETF/债券/黄金的实时行情摘要 |
| `market.history` | 指数和波动率的日线历史 |
| `market.intraday` | 沪深300/纳指100/标普500/红利低波的日内分时 |
| `report.status` | 查询每日报告的收件人、发送时间、SMTP 配置状态和最近发送结果 |
| `report.sendNow` | 立即生成并发送一份当前日报，用于配置校验或手动补发 |

旧版 `portfolio.*`、`quantPaper.*`、`intelligence.*`、`tradingAssistant.*`、`fund.importLegacy` 等接口已删除。

## 数据库建表

- `apps/server/db/local-schema.sql`：新软件完整建表（新库/本地开发）
- `apps/server/db/migrations/0001_fund_ledger.sql`、`0002_fund_allocation.sql`、`0003_fund_plan_skips.sql`、`0004_cash_account.sql`、`0005_pending_orders.sql`、`0006_daily_report_logs.sql`：迁移记录，保留备查

## 部署

应用目录为 `/opt/nasdaq100`，部署 `apps/server/dist`（`boot.js` + `public/`）。

全新安装/清空旧版数据时，必须先备份数据库，再只重建下表；当前线上已按此流程完成并保留旧库备份。升级前先备份数据库和旧 dist：

仅给已有数据库增加现金账户时，执行 `apps/server/db/migrations/0004_cash_account.sql`（增加 `fund_transactions.cash_applied` 和 `cash_accounts` 表），再部署后端/前端 dist；该迁移不会追溯扣减历史定投记录。升级到带份额待确认定投的版本时，再执行 `apps/server/db/migrations/0005_pending_orders.sql` 创建 `fund_plan_pending_orders` 表。

```bash
npm run build
# 备份数据库与 dist 后：
# 1) 上传 apps/server/dist/ 到 /opt/nasdaq100/dist/
# 2) 在 nasdaq100 库执行干净的 local-schema.sql（或先备份后清空重建）
# 3) systemctl restart nasdaq100
```

`HOST=127.0.0.1`、`PORT=8899`，由 Caddy 反代 TLS。`apps/server/api/runtime.ts` 只启动基金净值/定投调度器（每 30 分钟一次，启动约 20 秒后首次执行）。

## 桌面端发布

桌面端由 GitHub Actions 使用 Rust stable + Node.js 构建 Tauri 2 应用，并用 NSIS 生成 Windows 安装包。发版时打标签（例如 v2.20.12），同时升级根 `package.json`、`apps/desktop/Cargo.toml` 和 `apps/desktop/ui/package.json` 的版本；CI 会校验这些版本与 tag 一致。

发布时安装包 `Nasdaq100-Desktop-Setup-<version>.exe` 和 `latest.yml` 会同时上传到 GitHub Release 和阿里云 OSS（`oss://fryappstore/nasdaq100/`）。Rust 客户端直接读取 `https://fryappstore.oss-cn-beijing.aliyuncs.com/nasdaq100/latest.yml`，下载安装包，校验 SHA-512 后静默安装。OSS 目录中 `latest.yml` 固定在根目录，安装包放在 `vX.Y.Z/` 子目录；CI 使用仓库 Secrets 中的 `OSS_ACCESS_KEY_ID` 和 `OSS_ACCESS_KEY_SECRET` 上传。

安装器沿用旧 Electron 客户端的安装目录、可执行文件名和卸载注册键；首次安装桌面端时会清理旧 Electron 运行时文件，之后由 Rust 内置更新器完成升级。桌面端图标与版本信息由 Tauri 在构建时写入 exe；桌面前端构建到 `apps/desktop/ui/dist` 后嵌入 Tauri 可执行文件。

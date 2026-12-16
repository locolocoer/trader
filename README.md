# 多资产定投监控台 · Windows 桌面客户端

独立的 Windows 桌面 UI（Electron + React 19 + TypeScript），视觉风格参考 `audioPlayer` 项目（无边框标题栏、深色圆角侧边栏、卡片式内容区），数据通过 HTTP 直接调用线上网站接口读写，**与线上网站共用同一账户、同一份云端数据**。桌面端的改动不会影响线上网站代码。

## 数据同步机制

- 登录：调用线上 `POST /api/local/login`（访问口令），服务端签发 `kimi_sid` 会话 cookie，客户端把它存到 Electron 用户目录（`state.json`）。口令本身不落盘。
- 读取：`GET /api/trpc/portfolio.get`（持仓、逐次登记、每日收益、暂缓状态）及其它公开接口（`market.quotes`、`market.history`、`market.intraday`、`quantPaper.dashboard`）。
- 写入：`POST /api/trpc/portfolio.save`，带 `expectedRevision` 修订号。云端被其它设备改过时会返回 `conflict`，界面提示刷新后重试，不会静默覆盖。
- 因此：桌面端保存后网页端刷新即可看到；网页端修改后桌面端刷新（每 60 秒也会自动重拉）即可同步。

## 页面

| 页面 | 说明 |
| --- | --- |
| 今日执行 | 读取云端持仓与本月净出入，按网站相同的低配优先规则计算本期建议投入；展示实时行情报价 |
| 资产配置 | 编辑五类资产（含纳指100场内+场外合并、现金）市值与本月可投资金、风险暂缓，保存即同步云端 |
| 收益跟踪 | 使用与网站一致的时间加权收益算法，展示累计收益、收益率 vs 10% 年化目标曲线、逐日记录 |
| 走势看盘 | 沪深300、纳指100(QQQ)、标普500(SPY)、红利低波50 的日线与日内走势（含昨收参考线） |
| 模拟盘 | 14 个量化模型等额资金并行对比：收益率曲线同图对比、各模型卡片、折叠调仓明细 |
| 设置与说明 | 账户信息、导出 JSON 备份、打开网页版、退出登录 |

数据口径直接复用线上前端源码的 `strategy.ts` / `performance.ts` 逻辑（复制到 `src/renderer/lib/`），保证与网站算出相同结果。

## 开发与打包

要求：Node.js ≥ 20、Windows x64。

```bash
npm install
npm run dev        # 开发模式（需 Electron 二进制）
npm run build      # 构建 out/
npm run package    # 打出 Windows NSIS 安装包到 dist/
```

若 `npm install` 跳过了 Electron 的下载脚本，可执行：

```bash
node node_modules/electron/install.js
```

打包产物：

- `dist/Nasdaq100-Desktop-Setup-1.0.0.exe`（NSIS 安装包，约 117MB）
- `dist/win-unpacked/多资产定投监控台.exe`（免安装目录版）

> 首次打包时 electron-builder 需要联网下载 nsis 等工具；若网络超时，可重试或配置 `ELECTRON_BUILDER_CACHE` 指向已有缓存目录。

## 安全说明

- 桌面端在主进程（`src/main/index.ts`）代为请求线上接口，渲染层不直接接触网络请求源码；`contextIsolation: true`、`nodeIntegration: false`。
- 会话 cookie 以明文形式存放在 `%APPDATA%/多资产定投监控台/state.json`，退出登录会清除。
- 桌面端的任何操作都通过线上接口，不直接连数据库。

## 目录结构

```
src/main/index.ts          主进程：窗口、IPC、调用线上接口（cookie 维护）
src/preload/index.ts       contextBridge 暴露 window.api
src/renderer/              本地 UI（App.tsx、pages/、lib/、components/）
src/renderer/lib/          复用的计算逻辑与类型
build/icon.png             应用图标（256×256）
electron-builder.yml       Windows NSIS 打包配置
```

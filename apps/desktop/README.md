# 多资产定投监控台 · Windows 桌面客户端

本目录是 monorepo 的桌面端（`apps/desktop`），与 Web 端共用同一个后端、同一份账户数据，以及 `packages/ui` 的新界面。

- 界面：无边框标题栏、深色圆角侧边栏、卡片式页面（参考音频播放器风格）
- 登录：网站口令换取会话 cookie，保存在本机 Electron 用户目录，不保存口令
- 数据：通过主进程 `net.request` 调用线上统一后端，支持系统代理与证书
- 页面：资产配置、收益分析、行情走势、设置。定投计划在资产配置工作台中收进每只基金的账本
- 自动更新：electron-updater 监听 GitHub Release（`locolocoer/trader`），启动 5 秒后检查、之后每 6 小时，下载完成后可立即重启安装
- 本地联调：设置环境变量 `TRADER_API_BASE=http://127.0.0.1:3000` 可指向本地后端；发布默认使用 `https://fdx.flyingfry.cn`

新软件不包含旧版数据：旧版 AI 助手、量化模拟盘、按资产桶登记和旧数据查看页面都已移除；旧数据只在备份归档中。

资产配置页采用「左侧分类/基金树 + 右侧基金账本」的工作台结构；新增基金、设置定投、补录交易通过右侧抽屉完成，删除使用应用内确认。

补记已有持仓时填持有份额和持仓总成本，桌面端按最新净值计算当前市值并记为期初持仓；普通补录交易仍按实际买入日期/金额或卖出份额记录。

收益分析页展示全部基金合并后的总收益和总收益曲线，并可按基金查看各自收益和曲线；曲线可切换收益额和按投入成本计算的收益率。

定投计划可展开历史明细，查看每期金额、已执行 / 待执行 / 未执行状态、实际记账日、份额和净值；开始日期允许早于今天，创建或编辑后会按历史净值立即补记到期期次。

基金账本和收益分析页每 60 秒自动静默刷新，窗口重新获得焦点时也会刷新。定投生成的交易记录可以撤销，撤销后该期不会再次自动补记；手动与期初记录仍可删除。

定投计划卡新增“重置”：删除计划及其自动生成的全部交易记录，重新计算基金份额与收益，保留手动补录、期初持仓和其他计划。

## 开发

```bash
npm install
npm run dev:desktop
# 或者联调本地后端：
$env:TRADER_API_BASE='http://127.0.0.1:3000'
npm run dev:desktop
```

## 构建与打包

```bash
npm run build:desktop      # 根目录
npm run package:desktop    # 根目录；产物在 apps/desktop/dist
```

## 目录

```
src/main/index.ts         主进程：窗口、IPC、调用后端（cookie 维护）、自动更新
src/preload/index.ts      contextBridge 暴露 window.api
src/renderer/App.tsx      桌面外壳：标题栏、登录状态、侧边栏、更新面板
src/renderer/desktop.css  标题栏与窗口控制样式
src/renderer/lib/client.ts  把 window.api 适配成共享 TraderApi
```

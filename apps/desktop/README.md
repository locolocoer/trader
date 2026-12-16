# 多资产定投监控台 · Windows 桌面客户端

本目录是 monorepo 的桌面端（`apps/desktop`），与 Web 端共用同一个后端与 `packages/shared` 计算逻辑。

- 界面：无边框标题栏、深色圆角侧边栏、卡片式页面（参考音频播放器风格）
- 登录：网站口令换取会话 cookie，保存在本机 Electron 用户目录，不保存口令
- 数据：通过主进程 `net.request` 调用线上统一后端，支持系统代理与证书
- 页面：今日执行、资产配置、基金定投、收益跟踪、走势看盘、模拟盘、设置与说明
- 自动更新：electron-updater 监听 GitHub Release（`locolocoer/trader`），启动 5 秒后检查、之后每 6 小时，下载完成后可立即重启安装
- 本地联调：设置环境变量 `TRADER_API_BASE=http://127.0.0.1:3000` 可指向本地后端；发布默认使用 `https://fdx.flyingfry.cn`

## 开发

在仓库根目录执行：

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
src/main/index.ts       主进程：窗口、IPC、调用后端（cookie 维护）、自动更新
src/preload/index.ts    contextBridge 暴露 window.api
src/renderer/           本地 UI（React）
src/renderer/pages      今日执行/资产配置/基金定投/收益跟踪/走势看盘/模拟盘/设置
```

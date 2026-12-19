# 多资产定投监控台 · Windows 桌面端（Tauri 2）

`apps/desktop` 是独立的 Tauri 2 Windows 桌面应用。界面由 `apps/desktop/ui` 的独立 React 前端实现，Rust 后端负责登录、API、会话、更新和本地配置。桌面端不依赖 Electron，也不从 `packages/ui` 或 `apps/web` 导入页面、路由或状态；视觉样式对齐 Web 端的设计规范。

- 外壳：Tauri 2 + 系统 WebView2（Windows 10/11 通常已自带 Runtime）
- 界面：React + Vite，独立放在 `ui/`，构建到 `ui/dist` 后嵌入可执行文件
- 网络：Rust 侧用 `reqwest` blocking + rustls 调用 `/api/trpc`
- 登录：Rust 侧调用 `/api/local/login` 换取并保存会话 cookie，不保存口令
- 页面：资产配置（含基金账本、定投计划、交易流水和收益曲线）、月度收益、定投回测、行情走势、审计、设置
- 更新：Rust 读取阿里云 OSS 的 `latest.yml`，校验 SHA-512 后静默安装；设置页和启动后的更新提示可手动触发
- 打包：Tauri 写入 exe 图标与版本信息；NSIS 生成安装包和 `latest.yml`

## 开发

环境：Node.js 22+、Rust stable + MSVC 工具链（Windows）、系统 WebView2 Runtime。桌面端默认调用线上后端。

```powershell
# 根目录
npm install
npm run dev:desktop

# 联调本地后端
$env:TRADER_API_BASE = 'http://127.0.0.1:3000'
npm run dev:desktop
```

`dev:desktop` 会先执行 `npm run build:desktop-ui` 生成桌面前端，再启动 Tauri 应用。也可以直接运行：

```powershell
npm run build:desktop-ui
cargo run --manifest-path apps/desktop/Cargo.toml
```

### 本地配置与调试

- 配置：`%APPDATA%\Nasdaq100Desktop\config.json`
- 更新缓存：`%LOCALAPPDATA%\Nasdaq100Desktop\updates`
- `TRADER_API_BASE`：覆盖后端地址
- `TRADER_UPDATE_FEED`：覆盖更新源地址
- `ND_CONFIG_PATH`：指定配置文件路径（本地调试或自动化使用）

## 构建与打包

```powershell
# 根目录
npm run build:desktop      # 构建桌面前端 + Tauri release 可执行文件
npm run package:desktop    # 构建并生成 apps/desktop/dist/Nasdaq100-Desktop-Setup-<version>.exe
```

直接使用脚本：

```powershell
pwsh apps/desktop/scripts/package.ps1
# 仅在前端和 release 可执行文件均已生成时，只重打安装包：
pwsh apps/desktop/scripts/package.ps1 -SkipBuild
```

打包需要 NSIS 的 `makensis.exe`（CI 用 `choco install nsis` 安装）。脚本会先执行 `npm run build:desktop-ui`，同时生成：

- `dist/Nasdaq100-Desktop-Setup-<version>.exe`
- `dist/latest.yml`（包含 `path`、`sha512`、`size`）

安装器沿用旧 Electron 客户端的安装目录 `%LOCALAPPDATA%\Programs\nasdaq100-desktop`、可执行文件名 `多资产定投监控台.exe` 和卸载注册键，因此可以覆盖升级旧客户端，并在安装时清理旧 Electron 运行时文件。

## 更新流程

1. 桌面前端启动约 5 秒后检查一次更新，之后每 6 小时一次；设置页也可以手动检查。
2. Rust 后端读取 `https://fryappstore.oss-cn-beijing.aliyuncs.com/nasdaq100/latest.yml`。
3. 比较版本；下载安装包到本地更新缓存。
4. 下载完成后校验 `files[0].sha512`。
5. 用户确认后启动安装包 `/S` 参数，并关闭当前进程；NSIS 安装器等待旧进程退出后覆盖安装，安装完成后重新启动客户端。

当前更新只使用 OSS 更新源；可以通过 `TRADER_UPDATE_FEED` 指向测试源。

## 目录

```
ui/                      独立桌面前端工程（React + Vite）
src/main.rs              Tauri 应用入口与命令注册
src/backend.rs           Tauri 命令：登录、API 查询/变更、更新
src/api.rs               tRPC HTTP 客户端、cookie 登录、错误提取
src/models.rs            SessionUser DTO
src/config.rs            本机配置与缓存目录
src/update.rs            更新源解析、下载、SHA-512 校验、安装
tauri.conf.json          Tauri 应用配置
capabilities/            Tauri 权限配置
build.rs                 tauri-build
assets/                  应用图标
installer/installer.nsi  NSIS 安装器
scripts/package.ps1      release 构建与安装包/更新源生成
```

## 说明

- 桌面端前端工程与 Web 端前端分开维护；登录、API、会话和更新都在 Rust 后端。
- 桌面端不包含旧版 Electron 主进程、preload、renderer，也不再使用 `electron-updater`。
- 运行时需要系统 WebView2 Runtime；安装包不会内置 WebView2 浏览器。
- 旧 Electron 客户端留下的用户数据不会被导入；桌面端从自己的配置目录读取会话。

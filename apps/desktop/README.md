# 多资产定投监控台 · Windows 桌面端（纯 Rust）

`apps/desktop` 是独立的 Rust 原生桌面应用，和 Web 端只共享后端 API 与账户数据。桌面端不依赖 Electron、Tauri、WebView、React 或 `packages/ui`；窗口、页面、表单、图表、登录、HTTP 请求和自动更新都在 Rust 里实现。

- GUI：`eframe` / `egui` 0.38，图表用 `egui_plot`；系统原生标题栏
- 网络：`reqwest` blocking + rustls；后台线程请求，UI 通过 channel 接收结果
- 页面：资产配置（含基金账本、定投计划、交易流水、收益分析）、行情走势、设置
- 登录：调用 `/api/local/login` 换取并保存会话 cookie，不保存口令
- 数据：直接调用 `/api/trpc`，与 Web 端共用同一套后端 API
- 主题：浅色 / 深色 / 跟随系统，配置保存到本机
- 自动更新：读取阿里云 OSS 的 `latest.yml`，比较 semver、下载安装包、校验 SHA-512 后静默安装
- 打包：`winresource` 写入 exe 图标与版本信息；NSIS 生成 Windows 安装包和 `latest.yml`

## 开发

环境：Rust stable + MSVC 工具链（Windows）。本地后端默认在 `http://127.0.0.1:3000`。

```powershell
# 根目录
npm run dev:desktop

# 联调本地后端
$env:TRADER_API_BASE = 'http://127.0.0.1:3000'
npm run dev:desktop
```

也可以直接运行：

```powershell
cargo run --manifest-path apps/desktop/Cargo.toml
cargo check --manifest-path apps/desktop/Cargo.toml
cargo test --manifest-path apps/desktop/Cargo.toml
```

### 本地配置与调试

- 配置：`%APPDATA%\Nasdaq100Desktop\config.json`
- 更新缓存：`%LOCALAPPDATA%\Nasdaq100Desktop\updates`
- `TRADER_API_BASE`：覆盖后端地址
- `TRADER_UPDATE_FEED`：覆盖更新源地址
- `ND_CONFIG_PATH`：本地调试时指定配置文件路径（CI/沙箱环境使用）
- `ND_SCREENSHOT_TO` + `ND_SCREENSHOT_DELAY_MS`：渲染完成后把 egui 画面保存为 PNG，便于自动化检查界面；`ND_SCREENSHOT_EXIT=1` 保存后退出
- `ND_TEST_VIEW`：本地联调时直接打开 `plan`、`transactions`、`cash`、`plan-form`、`manual`、`opening`、`add-fund`、`add-fund-ready`、`add-fund-opening` 或 `confirm` 视图

## 构建与打包

```powershell
# 根目录
npm run build:desktop      # 只构建 Rust 可执行文件
npm run package:desktop    # 构建并生成 apps/desktop/dist/Nasdaq100-Desktop-Setup-<version>.exe
```

直接使用脚本：

```powershell
pwsh apps/desktop/scripts/package.ps1
# 已构建 release 包、只重打安装包：
pwsh apps/desktop/scripts/package.ps1 -SkipBuild
```

打包需要 NSIS 的 `makensis.exe`（CI 用 `choco install nsis` 安装）。脚本同时生成：

- `dist/Nasdaq100-Desktop-Setup-<version>.exe`
- `dist/latest.yml`（包含 `path`、`sha512`、`size`）

安装器沿用旧 Electron 客户端的安装目录 `%LOCALAPPDATA%\Programs\nasdaq100-desktop`、可执行文件名 `多资产定投监控台.exe` 和卸载注册键，因此可以覆盖升级旧客户端，并在安装时清理旧 Electron 运行时文件。

## 更新流程

1. 启动约 5 秒后检查更新，之后每 6 小时一次，设置页也可以手动检查。
2. 读取 `https://fryappstore.oss-cn-beijing.aliyuncs.com/nasdaq100/latest.yml`。
3. 比较版本；下载安装包到本地更新缓存。
4. 下载完成后校验 `files[0].sha512`。
5. 用户确认后启动安装包 `/S` 参数，并关闭当前进程；NSIS 安装器等待旧进程退出后覆盖安装，安装完成后重新启动客户端。

当前更新只使用 OSS 更新源；可以通过 `TRADER_UPDATE_FEED` 指向测试源。

## 目录

```
src/main.rs             程序入口、窗口图标、eframe 启动
src/app.rs              登录/会话、页面状态、后台消息、自动刷新、更新调度
src/api.rs              tRPC HTTP 客户端、cookie 登录、错误提取
src/models.rs           后端 DTO 与分类/频率等展示常量
src/format.rs           金额、百分比、权重、日期格式化
src/indicators.rs       MA / RSI / MACD 计算与趋势描述
src/config.rs           本机配置与缓存目录
src/update.rs           更新源解析、下载、SHA-512 校验、安装
src/theme.rs            浅色/深色 palette 与系统字体加载
src/widgets.rs          卡片、指标、按钮、提示、基金树等原生组件
src/charts.rs           egui_plot 图表封装
src/forms.rs            表单状态、JSON 校验与提交结构
src/ui_allocation.rs    资产配置工作台
src/ui_performance.rs   收益分析
src/ui_market.rs        行情走势
src/ui_settings.rs      设置与更新
src/ui_forms.rs         添加基金、定投、补录交易、期初持仓等模态表单
build.rs                Windows 图标/版本资源
assets/                 应用图标
installer/installer.nsi NSIS 安装器
scripts/package.ps1     release 构建与安装包/更新源生成
```

## 说明

- 桌面端与 Web 端分别实现 UI，不保持组件代码共享；后端 API 契约由两边各自适配。
- 桌面端不包含旧版 Electron 主进程、preload、renderer，也不再使用 `electron-updater`。
- 旧 Electron 客户端留下的用户数据不会被导入；Rust 桌面端从自己的配置目录读取会话和偏好。

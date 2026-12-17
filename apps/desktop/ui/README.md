# 桌面端独立前端

本目录是 Tauri 桌面端专用的 React + Vite 前端，和 Web 端前端分开维护。

- 不从 `packages/ui` 或 `apps/web` 导入页面、组件、路由或状态。
- 数据访问统一通过 `src/lib/tauri-client.ts` 调用 Rust 命令，不直接访问网站 API。
- 视觉规范对齐 Web 端：浅色/深色主题、配色、字体和控件样式保持相同设计语言。
- 构建输出到 `dist/`，由 Tauri 嵌入桌面应用。

开发与打包命令见 `../README.md`。

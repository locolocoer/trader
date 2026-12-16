import react from "@vitejs/plugin-react";
import path from "path";
import { defineConfig } from "vite";

const root = import.meta.dirname;

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: "127.0.0.1",
    strictPort: true,
    // 开发时后端独立运行在 3000 端口，前端通过代理保持同源 /api 请求
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3000",
        changeOrigin: false,
      },
    },
    watch: {
      ignored: ["**/.*.tmpdir/**", "**/.*.tmp", "**/.git/**", "**/node_modules/**"],
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(root, "./src"),
      "@server": path.resolve(root, "../server/api"),
    },
  },
  envDir: path.resolve(root),
  build: {
    outDir: path.resolve(root, "../server/dist/public"),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks: {
          charts: ["recharts"],
        },
      },
    },
  },
});

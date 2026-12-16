import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import path from "path";
import { defineConfig } from "vite";

const root = import.meta.dirname;
const pkg = JSON.parse(readFileSync(path.resolve(root, "package.json"), "utf8")) as { version: string };

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: "127.0.0.1",
    strictPort: true,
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
    },
  },
  envDir: path.resolve(root),
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    outDir: path.resolve(root, "../server/dist/public"),
    emptyOutDir: true,
  },
});

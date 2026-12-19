import type { Hono } from "hono";
import type { HttpBindings } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import fs from "fs";
import path from "path";

type App = Hono<{ Bindings: HttpBindings }>;

export function serveStaticFiles(app: App) {
  const distPath = path.resolve(import.meta.dirname, "../dist/public");

  app.use("*", async (c, next) => {
    await next();
    const contentType = c.res.headers.get("content-type") ?? "";
    if (contentType.includes("text/html")) {
      // HTML 入口必须每次重新验证，否则部署新版本后旧标签页/刷新可能仍拿到旧资源入口。
      c.res.headers.set("Cache-Control", "no-cache, no-store, must-revalidate");
      c.res.headers.set("Pragma", "no-cache");
      c.res.headers.set("Expires", "0");
    } else if (c.req.path.startsWith("/assets/") && c.res.status === 200) {
      c.res.headers.set("Cache-Control", "public, max-age=31536000, immutable");
    }
  });

  app.use("*", serveStatic({ root: "./dist/public" }));

  app.notFound((c) => {
    const accept = c.req.header("accept") ?? "";
    if (!accept.includes("text/html")) {
      return c.json({ error: "Not Found" }, 404);
    }
    const indexPath = path.resolve(distPath, "index.html");
    const content = fs.readFileSync(indexPath, "utf-8");
    return c.html(content);
  });
}

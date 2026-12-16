import { serve } from "@hono/node-server";
import app from "./boot";
import { env } from "./lib/env";
import { log } from "./lib/logger";
import { serveStaticFiles } from "./lib/vite";
import { startQuantPaperScheduler } from "./quant-paper";
import { startFundScheduler } from "./fund-service";

if (env.isProduction) {
  serveStaticFiles(app);
}

const port = parseInt(process.env.PORT || "3000");
// HOST 用于反向代理部署：只监听回环，外部流量一律走代理的 TLS。
const hostname = process.env.HOST || undefined;

serve({ fetch: app.fetch, port, ...(hostname ? { hostname } : {}) }, () => {
  log.info(`Server running on http://${hostname ?? "localhost"}:${port}/`);
  startQuantPaperScheduler();
  startFundScheduler();
});

// 本地部署专用的登录入口（仅当 LOCAL_AUTH=1 时由 boot.ts 挂载）。
//
// 线上站点的登录是 Kimi OAuth：浏览器跳到 kimi.com 授权，回调再换 access token。
// 本地/自建部署没有 APP_ID/APP_SECRET，也拿不到回调域名白名单，那条链路走不通。
// 但登录之后的所有东西（会话 JWT、用户表、持仓云同步、量化模拟盘）都与 OAuth
// 无关 —— 它们只认 kimi_sid 这个签名 cookie。因此这里只补「怎么拿到 cookie」：
// 固定账户 + 口令，签发同样的会话 token，其余代码一行不用改。
import type { Context } from "hono";
import { setCookie } from "hono/cookie";
import { timingSafeEqual } from "node:crypto";
import { env } from "./lib/env";
import { getSessionCookieOptions } from "./lib/cookies";
import { Session } from "@trader/shared/contracts/constants";
import { signSessionToken } from "./kimi/session";
import { upsertUser } from "./queries/users";
import { log } from "./lib/logger";

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

export function createLocalLoginHandler() {
  return async (c: Context) => {
    const expected = env.localAuthPassword;

    // 生产环境下不允许「无口令的固定账户」——那等于把站点公开出去。
    if (env.isProduction && !expected) {
      log.error("local login refused: LOCAL_AUTH_PASSWORD not set");
      return c.json(
        { ok: false, error: "服务端未配置 LOCAL_AUTH_PASSWORD，拒绝登录。" },
        500,
      );
    }

    if (expected) {
      let body: { password?: unknown } = {};
      try {
        body = (await c.req.json()) as { password?: unknown };
      } catch {
        body = {};
      }
      const given = typeof body.password === "string" ? body.password : "";
      if (!given || !safeEqual(given, expected)) {
        log.warn("local login failed: bad password", {
          ip: c.req.header("x-forwarded-for") ?? "direct",
        });
        return c.json({ ok: false, error: "口令不正确。" }, 401);
      }
    }

    const unionId = env.localAuthUnionId;
    const name = env.localAuthName;

    try {
      await upsertUser({ unionId, name, lastSignInAt: new Date() });

      const token = await signSessionToken({ unionId, clientId: env.appId });
      setCookie(c, Session.cookieName, token, {
        ...getSessionCookieOptions(c.req.raw.headers),
        maxAge: Session.maxAgeMs / 1000,
      });

      log.info("local login", { unionId });
      return c.json({ ok: true, unionId, name });
    } catch (error) {
      log.error("local login failed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return c.json(
        {
          ok: false,
          error:
            "登录失败：请确认数据库已启动、迁移已执行（npm run db:push 或 db/local-schema.sql）。",
        },
        500,
      );
    }
  };
}

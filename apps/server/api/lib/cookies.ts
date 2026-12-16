import type { CookieOptions } from "hono/utils/cookie";

function isLocalhost(headers: Headers): boolean {
  const host = headers.get("host") || "";
  return host.startsWith("localhost:") || host.startsWith("127.0.0.1:");
}

export function getSessionCookieOptions(headers: Headers): CookieOptions {
  const localhost = isLocalhost(headers);
  // 通过裸 IP / 纯 HTTP 暴露时，带 Secure 的 cookie 会被浏览器直接丢掉，
  // 表现为「登录接口 200 但立刻又要求登录」。COOKIE_INSECURE=1 用来显式放开。
  // SameSite=None 强制要求 Secure，因此不安全通道下必须退回 Lax。
  const insecureForced = process.env.COOKIE_INSECURE === "1";
  const secure = !localhost && !insecureForced;

  return {
    httpOnly: true,
    path: "/",
    sameSite: secure ? "None" : "Lax",
    secure,
  };
}

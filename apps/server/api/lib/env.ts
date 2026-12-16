import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value && process.env.NODE_ENV === "production") {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value ?? "";
}

export const env = {
  appId: required("APP_ID"),
  appSecret: required("APP_SECRET"),
  isProduction: process.env.NODE_ENV === "production",
  databaseUrl: required("DATABASE_URL"),
  kimiAuthUrl: required("KIMI_AUTH_URL"),
  kimiOpenUrl: required("KIMI_OPEN_URL"),
  ownerUnionId: process.env.OWNER_UNION_ID ?? "",
  // 本地部署：没有 Kimi OAuth 凭据时，用固定账户签发同款会话 cookie。
  // 必须显式打开，避免误配到线上环境；生产构建里默认关闭。
  localAuthEnabled: process.env.LOCAL_AUTH === "1",
  localAuthUnionId: process.env.LOCAL_AUTH_UNION_ID ?? "local-owner",
  localAuthName: process.env.LOCAL_AUTH_NAME ?? "本地账户",
  // 口令：为空时仅本机可用；生产环境下为空会直接拒绝登录
  localAuthPassword: process.env.LOCAL_AUTH_PASSWORD ?? "",
  // 模拟盘归属账户：未登录访问模拟盘时回落到该账户（模拟账户，不涉及真实持仓）
  quantPaperUnionId:
    process.env.QUANT_PAPER_UNION_ID ??
    process.env.LOCAL_AUTH_UNION_ID ??
    "local-owner",
};

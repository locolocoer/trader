import nodemailer from "nodemailer";
import { and, desc, eq } from "drizzle-orm";
import type { IntradayPayload, MarketQuotes } from "@trader/shared/contracts/market";
import {
  buildDailyReportEmail,
  formatShanghaiDateTime,
  getDailyReportConfig,
  getShanghaiReportDate,
  isDailyReportDue,
} from "./daily-report";
import { getCashAccount } from "./cash-service";
import { refreshFundData, getFundDashboard } from "./fund-service";
import { getDashboardQuotes, getIntradaySnapshot } from "./market";
import { getDb } from "./queries/connection";
import { dailyReportLogs, users } from "../db/schema";
import { log } from "./lib/logger";

export type DailyReportKind = "scheduled" | "manual";

type DailyReportDelivery = {
  reportDate: string;
  messageId: string;
  subject: string;
};

type DailyReportStatus = {
  enabled: boolean;
  recipient: string;
  reportTime: string;
  smtpConfigured: boolean;
  lastScheduled: {
    reportDate: string;
    status: string;
    attemptedAt: string;
    sentAt: string | null;
    error: string | null;
  } | null;
  lastAttempt: {
    reportDate: string;
    kind: string;
    status: string;
    attemptedAt: string;
    sentAt: string | null;
    error: string | null;
  } | null;
};

let dailyReportSchedulerStarted = false;
let scheduledDeliveryRunning = false;
let lastScheduledFailureAt = 0;
const sentThisProcess = new Set<string>();

function errorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, 500);
}

async function recordDelivery(input: {
  userId: number;
  reportDate: string;
  recipient: string;
  kind: DailyReportKind;
  status: "sent" | "failed";
  messageId?: string | null;
  error?: string | null;
  sentAt?: Date | null;
}): Promise<void> {
  try {
    await getDb().insert(dailyReportLogs).values({
      userId: input.userId,
      reportDate: input.reportDate,
      recipient: input.recipient,
      kind: input.kind,
      status: input.status,
      messageId: input.messageId ?? null,
      error: input.error ? input.error.slice(0, 500) : null,
      attemptedAt: new Date(),
      sentAt: input.sentAt ?? null,
    });
  } catch (error) {
    // 邮件已经发出时，日志失败不应让定时任务误以为还需要重复发送。
    log.error("每日报告发送记录写入失败", { error: errorMessage(error) });
  }
}

async function deliverReport(userId: number, reportDate: string, kind: DailyReportKind): Promise<DailyReportDelivery> {
  const config = getDailyReportConfig();
  if (!config.smtpConfigured) {
    throw new Error("每日报告未配置 SMTP 授权码");
  }

  try {
    await refreshFundData(userId);
  } catch (error) {
    log.warn("每日报告刷新基金数据失败，继续使用现有数据", { error: errorMessage(error) });
  }

  const [dashboard, cash] = await Promise.all([
    getFundDashboard(userId),
    getCashAccount(userId),
  ]);
  let quotes: MarketQuotes | null = null;
  const [dashboardQuotesResult, nasdaqResult, sp500Result] = await Promise.allSettled([
    getDashboardQuotes(),
    getIntradaySnapshot("nasdaq"),
    getIntradaySnapshot("sp500"),
  ]);
  if (dashboardQuotesResult.status === "fulfilled") {
    quotes = {
      fetchedAt: dashboardQuotesResult.value.fetchedAt,
      quotes: { ...dashboardQuotesResult.value.quotes },
    };
  }
  const extraQuotes: Array<["nasdaq" | "sp500", PromiseSettledResult<IntradayPayload>]> = [
    ["nasdaq", nasdaqResult],
    ["sp500", sp500Result],
  ];
  for (const [key, result] of extraQuotes) {
    if (result.status !== "fulfilled") continue;
    if (!quotes) quotes = { fetchedAt: new Date().toISOString(), quotes: {} };
    quotes.quotes[key] = {
      label: key === "nasdaq" ? "QQQ" : "SPY",
      price: result.value.price,
      previousClose: result.value.previousClose,
      changePercent: result.value.changePercent,
      quoteTime: result.value.quoteTime,
      source: result.value.source,
      stale: false,
    };
  }
  if (quotes && extraQuotes.some(([, result]) => result.status === "fulfilled")) {
    quotes.fetchedAt = new Date().toISOString();
  }
  const quoteFailures = [dashboardQuotesResult, nasdaqResult, sp500Result].filter((result) => result.status === "rejected");
  if (quoteFailures.length > 0) {
    log.warn("每日报告部分市场快照获取失败", {
      failed: quoteFailures.length,
    });
  }

  const generatedAt = new Date();
  const email = buildDailyReportEmail({
    reportDate,
    generatedAt,
    dashboard,
    cash,
    quotes,
  });

  const transporter = nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpSecure,
    auth: {
      user: config.smtpUser,
      pass: config.smtpPass,
    },
    connectionTimeout: 20_000,
    greetingTimeout: 20_000,
    socketTimeout: 30_000,
  });

  let messageId: string | null = null;
  try {
    const info = await transporter.sendMail({
      from: { name: "多资产定投监控台", address: config.smtpFrom },
      to: config.recipient,
      replyTo: config.smtpFrom,
      subject: email.subject,
      text: email.text,
      html: email.html,
      headers: {
        "X-Report-Date": reportDate,
      },
    });
    messageId = info.messageId || null;
    await recordDelivery({
      userId,
      reportDate,
      recipient: config.recipient,
      kind,
      status: "sent",
      messageId,
      sentAt: generatedAt,
    });
    sentThisProcess.add(`${userId}:${reportDate}:${kind}`);
    log.info("每日报告已发送", { userId, reportDate, kind, messageId });
    return { reportDate, messageId: messageId ?? "", subject: email.subject };
  } catch (error) {
    await recordDelivery({
      userId,
      reportDate,
      recipient: config.recipient,
      kind,
      status: "failed",
      error: errorMessage(error),
    });
    log.warn("每日报告发送失败", { userId, reportDate, kind, error: errorMessage(error) });
    throw error;
  } finally {
    transporter.close();
  }
}

function asIso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

export async function getDailyReportStatus(userId: number): Promise<DailyReportStatus> {
  const config = getDailyReportConfig();
  const db = getDb();
  const [lastScheduled] = await db.select().from(dailyReportLogs)
    .where(and(eq(dailyReportLogs.userId, userId), eq(dailyReportLogs.kind, "scheduled"), eq(dailyReportLogs.status, "sent")))
    .orderBy(desc(dailyReportLogs.attemptedAt))
    .limit(1);
  const [lastAttempt] = await db.select().from(dailyReportLogs)
    .where(eq(dailyReportLogs.userId, userId))
    .orderBy(desc(dailyReportLogs.attemptedAt))
    .limit(1);
  return {
    enabled: config.enabled,
    recipient: config.recipient,
    reportTime: config.reportTime,
    smtpConfigured: config.smtpConfigured,
    lastScheduled: lastScheduled ? {
      reportDate: lastScheduled.reportDate,
      status: lastScheduled.status,
      attemptedAt: formatShanghaiDateTime(lastScheduled.attemptedAt),
      sentAt: asIso(lastScheduled.sentAt),
      error: lastScheduled.error,
    } : null,
    lastAttempt: lastAttempt ? {
      reportDate: lastAttempt.reportDate,
      kind: lastAttempt.kind,
      status: lastAttempt.status,
      attemptedAt: formatShanghaiDateTime(lastAttempt.attemptedAt),
      sentAt: asIso(lastAttempt.sentAt),
      error: lastAttempt.error,
    } : null,
  };
}

export async function sendDailyReportNow(userId: number): Promise<DailyReportDelivery> {
  return deliverReport(userId, getShanghaiReportDate(), "manual");
}

async function findReportUserId(): Promise<number | null> {
  const unionId = process.env.DAILY_REPORT_UNION_ID?.trim();
  if (unionId) {
    const [user] = await getDb().select({ id: users.id }).from(users).where(eq(users.unionId, unionId)).limit(1);
    if (user) return user.id;
  }
  if (unionId) return null;
  const [user] = await getDb().select({ id: users.id }).from(users).orderBy(users.id).limit(1);
  return user?.id ?? null;
}

async function scheduledReportAlreadySent(userId: number, reportDate: string): Promise<boolean> {
  if (sentThisProcess.has(`${userId}:${reportDate}:scheduled`)) return true;
  const [row] = await getDb().select({ id: dailyReportLogs.id }).from(dailyReportLogs)
    .where(and(
      eq(dailyReportLogs.userId, userId),
      eq(dailyReportLogs.reportDate, reportDate),
      eq(dailyReportLogs.kind, "scheduled"),
      eq(dailyReportLogs.status, "sent"),
    ))
    .limit(1);
  return Boolean(row);
}

async function checkScheduledReport(now: Date): Promise<void> {
  const config = getDailyReportConfig();
  if (!config.enabled || !config.smtpConfigured) return;
  if (!isDailyReportDue(now, config.reportTime)) return;
  if (lastScheduledFailureAt > 0 && now.getTime() - lastScheduledFailureAt < 10 * 60 * 1000) return;

  scheduledDeliveryRunning = true;
  try {
    const userId = await findReportUserId();
    if (!userId) return;
    const reportDate = getShanghaiReportDate(now);
    if (await scheduledReportAlreadySent(userId, reportDate)) return;
    await deliverReport(userId, reportDate, "scheduled");
    lastScheduledFailureAt = 0;
  } catch (error) {
    lastScheduledFailureAt = now.getTime();
    log.warn("每日报告定时发送失败", { error: errorMessage(error) });
  } finally {
    scheduledDeliveryRunning = false;
  }
}

export function startDailyReportScheduler(): void {
  if (dailyReportSchedulerStarted) return;
  dailyReportSchedulerStarted = true;
  const config = getDailyReportConfig();
  if (!config.smtpConfigured) {
    log.warn("每日报告定时任务未启用：SMTP 未配置");
    return;
  }
  if (!config.enabled) {
    log.info("每日报告定时任务已关闭");
    return;
  }
  const tick = (): void => {
    if (scheduledDeliveryRunning) return;
    void checkScheduledReport(new Date()).catch((error) => {
      log.warn("每日报告定时检查失败", { error: errorMessage(error) });
    });
  };
  const initial = setTimeout(tick, 30_000);
  const interval = setInterval(tick, 60_000);
  initial.unref();
  interval.unref();
}

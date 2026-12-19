import type { CashAccount } from "@trader/shared/contracts/cash";
import type {
  FundDashboard,
  FundPendingOrder,
  FundPlanView,
  FundPosition,
} from "@trader/shared/contracts/fund";
import type { MarketQuotes } from "@trader/shared/contracts/market";

export type DailyReportConfig = {
  enabled: boolean;
  recipient: string;
  reportTime: string;
  smtpConfigured: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpFrom: string;
  smtpPass: string;
};

const DEFAULT_REPORT_TO = "flyingfry@163.com";
const DEFAULT_REPORT_TIME = "22:30";
const DEFAULT_SMTP_HOST = "smtp.163.com";

function normalizeReportTime(value: string | undefined): string {
  const match = value?.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return DEFAULT_REPORT_TIME;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return DEFAULT_REPORT_TIME;
  return `${String(hours).padStart(2, "0")}:${match[2]}`;
}

export function getDailyReportConfig(): DailyReportConfig {
  const recipient = process.env.DAILY_REPORT_TO?.trim() || DEFAULT_REPORT_TO;
  const smtpUser = process.env.SMTP_USER?.trim() || recipient;
  const smtpFrom = process.env.SMTP_FROM?.trim() || smtpUser;
  const smtpPass = process.env.SMTP_PASS ?? "";
  const smtpHost = process.env.SMTP_HOST?.trim() || DEFAULT_SMTP_HOST;
  const smtpPort = Number(process.env.SMTP_PORT ?? "465");
  const smtpSecure = process.env.SMTP_SECURE !== "false";
  const smtpConfigured = Boolean(smtpHost && Number.isFinite(smtpPort) && smtpPort > 0 && smtpUser && smtpPass && smtpFrom && recipient);
  return {
    enabled: process.env.DAILY_REPORT_ENABLED !== "0",
    recipient,
    reportTime: normalizeReportTime(process.env.DAILY_REPORT_TIME),
    smtpConfigured,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpFrom,
    smtpPass,
  };
}

function shanghaiClock(now: Date): { date: string; time: string; minutes: number } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  const hour = Number(parts.hour);
  const minute = Number(parts.minute);
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    minutes: hour * 60 + minute,
  };
}

export function getShanghaiReportDate(now = new Date()): string {
  return shanghaiClock(now).date;
}

export function isDailyReportDue(now: Date, reportTime = DEFAULT_REPORT_TIME): boolean {
  const [hour, minute] = normalizeReportTime(reportTime).split(":").map(Number);
  const clock = shanghaiClock(now);
  return clock.minutes >= hour * 60 + minute;
}

export function formatShanghaiDateTime(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return String(value);
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

function escapeHtml(value: unknown): string {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function money(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const formatted = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(value));
  return `${value < 0 ? "-" : ""}¥${formatted}`;
}

function signedMoney(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return `${sign}${money(Math.abs(value))}`;
}

function signedPercent(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return `${sign}${Math.abs(value * 100).toFixed(digits)}%`;
}

function signedPoints(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return `${sign}${Math.abs(value).toFixed(digits)}%`;
}

function fixed(value: number, digits: number): string {
  return Number.isFinite(value) ? value.toFixed(digits) : "—";
}

function tone(value: number): string {
  return value > 0 ? "#0a7a43" : value < 0 ? "#b42318" : "#475467";
}

function orderedQuotes(quotes: MarketQuotes | null) {
  if (!quotes) return [];
  const keys = ["csi300", "nasdaq", "sp500", "dividend", "bond", "gold"] as const;
  return keys.flatMap((key) => {
    const quote = quotes.quotes[key];
    return quote ? [quote] : [];
  });
}

function planSchedule(plan: FundPlanView): string {
  if (plan.frequency === "daily") return "每日";
  if (plan.frequency === "weekly") {
    const weekdays = ["", "一", "二", "三", "四", "五"];
    return `每周${weekdays[plan.weekday ?? 0] ?? ""}`;
  }
  return `每月${plan.dayOfMonth ?? "—"}日`;
}

function fundName(dashboard: FundDashboard, code: string): string {
  return dashboard.funds.find((fund) => fund.code === code)?.name ?? code;
}

function latestPerformance(dashboard: FundDashboard) {
  const entries = Object.entries(dashboard.fundPerformance).map(([code, series]) => ({
    code,
    point: series.points.at(-1) ?? null,
  }));
  return {
    byCode: new Map(entries.map((entry) => [entry.code, entry.point])),
    points: entries.map((entry) => entry.point).filter((point): point is NonNullable<typeof point> => point !== null),
  };
}

function dailyProfitSummary(dashboard: FundDashboard, reportDate: string) {
  const { points } = latestPerformance(dashboard);
  // 当日组合收益必须与总收益曲线使用同一净值日，不能直接相加各基金不同净值日的收益。
  const point = dashboard.performance.points.at(-1) ?? null;
  const latestDate = point?.date ?? null;
  const updatedCount = latestDate ? points.filter((item) => item.date === latestDate).length : 0;
  const partial = latestDate === reportDate
    && points.some((item) => item.date === reportDate && item.dailyProfit === null)
    ? " · 部分基金暂无收益额"
    : "";
  const total = latestDate === reportDate ? point?.dailyProfit ?? null : null;
  const note = point === null
    ? "暂无可用收益记录"
    : latestDate === reportDate
      ? `净值日 ${latestDate} · 已更新 ${updatedCount}/${dashboard.funds.length} 只基金${partial}`
      : `今日净值未更新 · 最近净值日 ${latestDate}（${updatedCount}/${dashboard.funds.length} 只基金）${point.dailyProfit === null ? "" : `：${signedMoney(point.dailyProfit)}`}`;
  return { total, note, dates: latestDate ? [latestDate] : [] };
}

type PendingReportRow = {
  fundName: string;
  date: string;
  amount: number;
  shares: number | null;
  nav: number | null;
  state: string;
};

function pendingRows(dashboard: FundDashboard): PendingReportRow[] {
  const rows: PendingReportRow[] = dashboard.pendingOrders.map((order: FundPendingOrder) => ({
    fundName: fundName(dashboard, order.fundCode),
    date: order.scheduledDate,
    amount: order.amount,
    shares: null,
    nav: null,
    state: "净值待公布",
  }));
  for (const plan of dashboard.plans) {
    for (const entry of plan.history) {
      if (entry.status !== "confirming" || entry.transactionId === null) continue;
      rows.push({
        fundName: fundName(dashboard, plan.fundCode),
        date: entry.date ?? entry.scheduledDate,
        amount: entry.amount,
        shares: entry.shares,
        nav: entry.nav,
        state: "已成交待确认",
      });
    }
  }
  return rows.sort((left, right) => right.date.localeCompare(left.date));
}

export type DailyReportInput = {
  reportDate: string;
  generatedAt: Date;
  dashboard: FundDashboard;
  cash: CashAccount;
  quotes: MarketQuotes | null;
};

export type DailyReportEmail = {
  subject: string;
  html: string;
  text: string;
  summary: {
    totalAssets: number;
    totalDailyProfit: number | null;
    totalPendingAmount: number;
    totalPendingCount: number;
  };
};

export function buildDailyReportEmail(input: DailyReportInput): DailyReportEmail {
  const { dashboard, cash, quotes, reportDate, generatedAt } = input;
  const pendingOrderAmount = dashboard.pendingOrders.reduce((sum, order) => sum + order.amount, 0);
  const confirmingAmount = dashboard.confirmingAmount;
  const totalPendingAmount = pendingOrderAmount + confirmingAmount;
  const totalPendingCount = dashboard.pendingOrders.length + dashboard.confirmingCount;
  const totalAssets = dashboard.total.marketValue + totalPendingAmount + cash.balance;
  const cumulativeInvested = dashboard.total.totalBuyCost + totalPendingAmount;
  const daily = dailyProfitSummary(dashboard, reportDate);
  const performanceByCode = latestPerformance(dashboard).byCode;
  const heldPositions = [...dashboard.positions]
    .filter((position: FundPosition) => position.shares > 0)
    .sort((left, right) => right.marketValue - left.marketValue);
  const pending = pendingRows(dashboard);
  const plans = [...dashboard.plans].sort((left, right) => Number(right.enabled) - Number(left.enabled) || left.id - right.id);
  const totalDailyProfitText = daily.total === null ? "—" : signedMoney(daily.total);
  const title = "多资产定投监控台 · 每日报告";
  const subject = `${title} · ${reportDate}`;

  const pendingRowsHtml = pending.length > 0
    ? pending.map((row) => `
        <tr>
          <td style="padding:9px 10px;border-bottom:1px solid #eaecf0;">${escapeHtml(row.fundName)}</td>
          <td style="padding:9px 10px;border-bottom:1px solid #eaecf0;white-space:nowrap;">${escapeHtml(row.date)}</td>
          <td style="padding:9px 10px;border-bottom:1px solid #eaecf0;">${escapeHtml(row.state)}</td>
          <td style="padding:9px 10px;border-bottom:1px solid #eaecf0;text-align:right;">${money(row.amount)}</td>
          <td style="padding:9px 10px;border-bottom:1px solid #eaecf0;text-align:right;">${row.shares === null ? "—" : fixed(row.shares, 4)}</td>
          <td style="padding:9px 10px;border-bottom:1px solid #eaecf0;text-align:right;">${row.nav === null ? "—" : fixed(row.nav, 4)}</td>
        </tr>`).join("")
    : `<tr><td colspan="6" style="padding:16px 10px;color:#667085;">暂无份额待确认的期次</td></tr>`;

  const positionsHtml = heldPositions.length > 0
    ? heldPositions.map((position) => {
      const point = performanceByCode.get(position.code);
      const dailyProfit = point?.date === reportDate ? point.dailyProfit ?? null : null;
      return `
        <tr>
          <td style="padding:9px 10px;border-bottom:1px solid #eaecf0;">
            <div style="font-weight:600;color:#101828;">${escapeHtml(position.name)}</div>
            <div style="font-size:12px;color:#667085;">${escapeHtml(position.code)} · ${escapeHtml(position.navDate || "—")}</div>
          </td>
          <td style="padding:9px 10px;border-bottom:1px solid #eaecf0;text-align:right;">${fixed(position.shares, 4)}</td>
          <td style="padding:9px 10px;border-bottom:1px solid #eaecf0;text-align:right;">${fixed(position.latestNav, 4)}</td>
          <td style="padding:9px 10px;border-bottom:1px solid #eaecf0;text-align:right;">${money(position.marketValue)}</td>
          <td style="padding:9px 10px;border-bottom:1px solid #eaecf0;text-align:right;color:${dailyProfit === null ? "#475467" : tone(dailyProfit)};">${dailyProfit === null ? "—" : signedMoney(dailyProfit)}</td>
          <td style="padding:9px 10px;border-bottom:1px solid #eaecf0;text-align:right;color:${tone(position.totalPnl)};">${signedMoney(position.totalPnl)}</td>
          <td style="padding:9px 10px;border-bottom:1px solid #eaecf0;text-align:right;color:${tone(position.totalReturn)};">${signedPercent(position.totalReturn)}</td>
        </tr>`;
    }).join("")
    : `<tr><td colspan="7" style="padding:16px 10px;color:#667085;">暂无已确认持仓</td></tr>`;

  const plansHtml = plans.length > 0
    ? plans.map((plan) => `
        <tr>
          <td style="padding:9px 10px;border-bottom:1px solid #eaecf0;">
            <div style="font-weight:600;color:#101828;">${escapeHtml(plan.fundName)}</div>
            <div style="font-size:12px;color:#667085;">${escapeHtml(plan.fundCode)} · ${plan.enabled ? "启用" : "停用"}</div>
          </td>
          <td style="padding:9px 10px;border-bottom:1px solid #eaecf0;">${escapeHtml(planSchedule(plan))} · ${money(plan.amount)}</td>
          <td style="padding:9px 10px;border-bottom:1px solid #eaecf0;white-space:nowrap;">${escapeHtml(plan.nextExecutionDate ?? "—")}</td>
          <td style="padding:9px 10px;border-bottom:1px solid #eaecf0;text-align:right;">${plan.historySummary.confirmingCount} 期<br><span style="font-size:12px;color:#667085;">${money(plan.historySummary.confirmingAmount)}</span></td>
        </tr>`).join("")
    : `<tr><td colspan="4" style="padding:16px 10px;color:#667085;">暂无定投计划</td></tr>`;

  const quoteRows = orderedQuotes(quotes);
  const quoteRowsHtml = quoteRows.length > 0
    ? quoteRows.map((quote) => `
        <tr>
          <td style="padding:8px 10px;border-bottom:1px solid #eaecf0;">${escapeHtml(quote.label)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #eaecf0;text-align:right;">${fixed(quote.price, 2)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #eaecf0;text-align:right;color:${tone(quote.changePercent)};">${signedPoints(quote.changePercent)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid #eaecf0;font-size:12px;color:#667085;">${escapeHtml(quote.quoteTime)}</td>
        </tr>`).join("")
    : `<tr><td colspan="4" style="padding:16px 10px;color:#667085;">市场快照暂时不可用</td></tr>`;

  const metricCell = (label: string, value: string, note = "") => `
    <td style="width:25%;padding:8px;vertical-align:top;">
      <div style="border:1px solid #eaecf0;border-radius:10px;padding:14px;background:#ffffff;">
        <div style="font-size:12px;color:#667085;">${escapeHtml(label)}</div>
        <div style="font-size:18px;font-weight:700;margin-top:6px;color:#101828;">${escapeHtml(value)}</div>
        ${note ? `<div style="font-size:12px;color:#667085;margin-top:6px;">${escapeHtml(note)}</div>` : ""}
      </div>
    </td>`;

  const html = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f2f4f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',Arial,sans-serif;color:#101828;">
  <div style="max-width:820px;margin:0 auto;padding:24px 14px;">
    <div style="background:#101828;border-radius:14px 14px 0 0;padding:22px 24px;color:#ffffff;">
      <div style="font-size:12px;letter-spacing:2px;color:#98a2b3;">DAILY REPORT</div>
      <div style="font-size:24px;font-weight:700;margin-top:6px;">多资产定投监控台 · 每日报告</div>
      <div style="font-size:13px;color:#d0d5dd;margin-top:8px;">报告日期 ${escapeHtml(reportDate)} · 生成时间 ${escapeHtml(formatShanghaiDateTime(generatedAt))}</div>
    </div>
    <div style="background:#ffffff;border-radius:0 0 14px 14px;padding:20px 20px 24px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:separate;border-spacing:0;">
        <tr>
          ${metricCell("总资产", money(totalAssets), `基金 ${money(dashboard.total.marketValue)} · 现金 ${money(cash.balance)}`)}
          ${metricCell("当日总收益", totalDailyProfitText, daily.note)}
          ${metricCell("累计收益", signedMoney(dashboard.total.totalPnl), signedPercent(dashboard.total.totalReturn))}
          ${metricCell("累计投入", money(cumulativeInvested), `待确认 ${money(totalPendingAmount)}`)}
        </tr>
      </table>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:separate;border-spacing:0;margin-top:8px;">
        <tr>
          ${metricCell("基金市值", money(dashboard.total.marketValue), `成本 ${money(dashboard.total.costBasis)}`)}
          ${metricCell("现金", money(cash.balance), "定投扣款账户")}
          ${metricCell("待确认", money(totalPendingAmount), `${totalPendingCount} 期`)}
          ${metricCell("定投累计投入", money(dashboard.dcaInvestedAmount), "含待确认金额")}
        </tr>
      </table>

      <h2 style="font-size:16px;margin:26px 0 10px;">持仓基金</h2>
      <div style="overflow-x:auto;">
        <table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-size:13px;">
          <thead><tr style="background:#f9fafb;color:#475467;">
            <th style="padding:9px 10px;text-align:left;border-bottom:1px solid #eaecf0;">基金</th>
            <th style="padding:9px 10px;text-align:right;border-bottom:1px solid #eaecf0;">份额</th>
            <th style="padding:9px 10px;text-align:right;border-bottom:1px solid #eaecf0;">净值</th>
            <th style="padding:9px 10px;text-align:right;border-bottom:1px solid #eaecf0;">市值</th>
            <th style="padding:9px 10px;text-align:right;border-bottom:1px solid #eaecf0;">今日收益</th>
            <th style="padding:9px 10px;text-align:right;border-bottom:1px solid #eaecf0;">累计收益</th>
            <th style="padding:9px 10px;text-align:right;border-bottom:1px solid #eaecf0;">收益率</th>
          </tr></thead>
          <tbody>${positionsHtml}</tbody>
        </table>
      </div>

      <h2 style="font-size:16px;margin:26px 0 4px;">定投计划</h2>
      <div style="font-size:12px;color:#667085;margin-bottom:8px;">包含启用和停用的计划。</div>
      <div style="overflow-x:auto;">
        <table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-size:13px;">
          <thead><tr style="background:#f9fafb;color:#475467;">
            <th style="padding:9px 10px;text-align:left;border-bottom:1px solid #eaecf0;">基金</th>
            <th style="padding:9px 10px;text-align:left;border-bottom:1px solid #eaecf0;">计划</th>
            <th style="padding:9px 10px;text-align:left;border-bottom:1px solid #eaecf0;">下一期</th>
            <th style="padding:9px 10px;text-align:right;border-bottom:1px solid #eaecf0;">份额待确认</th>
          </tr></thead>
          <tbody>${plansHtml}</tbody>
        </table>
      </div>

      <h2 style="font-size:16px;margin:26px 0 4px;">份额待确认</h2>
      <div style="font-size:12px;color:#667085;margin-bottom:8px;">共 ${totalPendingCount} 期，${money(totalPendingAmount)}。</div>
      <div style="overflow-x:auto;">
        <table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-size:13px;">
          <thead><tr style="background:#f9fafb;color:#475467;">
            <th style="padding:9px 10px;text-align:left;border-bottom:1px solid #eaecf0;">基金</th>
            <th style="padding:9px 10px;text-align:left;border-bottom:1px solid #eaecf0;">日期</th>
            <th style="padding:9px 10px;text-align:left;border-bottom:1px solid #eaecf0;">状态</th>
            <th style="padding:9px 10px;text-align:right;border-bottom:1px solid #eaecf0;">金额</th>
            <th style="padding:9px 10px;text-align:right;border-bottom:1px solid #eaecf0;">份额</th>
            <th style="padding:9px 10px;text-align:right;border-bottom:1px solid #eaecf0;">净值</th>
          </tr></thead>
          <tbody>${pendingRowsHtml}</tbody>
        </table>
      </div>

      <h2 style="font-size:16px;margin:26px 0 4px;">市场快照</h2>
      <div style="font-size:12px;color:#667085;margin-bottom:8px;">${quotes ? `行情时间 ${escapeHtml(formatShanghaiDateTime(quotes.fetchedAt))}` : "公开行情暂时不可用"}</div>
      <div style="overflow-x:auto;">
        <table width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-size:13px;">
          <thead><tr style="background:#f9fafb;color:#475467;">
            <th style="padding:9px 10px;text-align:left;border-bottom:1px solid #eaecf0;">品种</th>
            <th style="padding:9px 10px;text-align:right;border-bottom:1px solid #eaecf0;">最新</th>
            <th style="padding:9px 10px;text-align:right;border-bottom:1px solid #eaecf0;">涨跌</th>
            <th style="padding:9px 10px;text-align:left;border-bottom:1px solid #eaecf0;">行情时间</th>
          </tr></thead>
          <tbody>${quoteRowsHtml}</tbody>
        </table>
      </div>

      <div style="margin-top:24px;padding-top:16px;border-top:1px solid #eaecf0;font-size:12px;color:#667085;line-height:1.8;">
        <div>净值数据更新时间：${escapeHtml(formatShanghaiDateTime(dashboard.navUpdatedAt))}</div>
        <div>本报告由账本数据自动生成，不构成交易建议。自动定投是账本记录，不会替你向基金平台下单。</div>
        <div><a href="https://fdx.flyingfry.cn/" style="color:#175cd3;">打开多资产定投监控台</a></div>
      </div>
    </div>
  </div>
</body>
</html>`;

  const textLines: string[] = [
    `${title} · ${reportDate}`,
    `生成时间：${formatShanghaiDateTime(generatedAt)}`,
    "",
    `总资产：${money(totalAssets)}（基金 ${money(dashboard.total.marketValue)}，现金 ${money(cash.balance)}，待确认 ${money(totalPendingAmount)}）`,
    `当日总收益：${totalDailyProfitText}（${daily.note}）`,
    `累计收益：${signedMoney(dashboard.total.totalPnl)}（${signedPercent(dashboard.total.totalReturn)}）`,
    `累计投入：${money(cumulativeInvested)}（成本 ${money(dashboard.total.totalBuyCost)}，待确认 ${money(totalPendingAmount)}）`,
    "",
    "持仓基金：",
  ];
  if (heldPositions.length === 0) textLines.push("  暂无已确认持仓");
  for (const position of heldPositions) {
    const point = performanceByCode.get(position.code);
    const dailyProfit = point?.date === reportDate ? point.dailyProfit ?? null : null;
    textLines.push(`  - ${position.name}（${position.code}） 份额 ${fixed(position.shares, 4)}，净值 ${fixed(position.latestNav, 4)}（${position.navDate}），市值 ${money(position.marketValue)}，今日收益 ${dailyProfit === null ? "—" : signedMoney(dailyProfit)}，累计收益 ${signedMoney(position.totalPnl)}（${signedPercent(position.totalReturn)}）`);
  }
  textLines.push("", "定投计划：");
  if (plans.length === 0) textLines.push("  暂无定投计划");
  for (const plan of plans) {
    textLines.push(`  - ${plan.fundName}（${plan.fundCode}） ${planSchedule(plan)} ${money(plan.amount)}，下一期 ${plan.nextExecutionDate ?? "—"}，${plan.enabled ? "启用" : "停用"}，待确认 ${plan.historySummary.confirmingCount} 期 ${money(plan.historySummary.confirmingAmount)}`);
  }
  textLines.push("", `份额待确认：共 ${totalPendingCount} 期，${money(totalPendingAmount)}`);
  if (pending.length === 0) textLines.push("  暂无份额待确认的期次");
  for (const row of pending) {
    textLines.push(`  - ${row.fundName} ${row.date} ${row.state} 金额 ${money(row.amount)}${row.shares === null ? "" : ` 份额 ${fixed(row.shares, 4)}`}${row.nav === null ? "" : ` 净值 ${fixed(row.nav, 4)}`}`);
  }
  textLines.push("", "市场快照：");
  const quoteValues = orderedQuotes(quotes);
  if (quoteValues.length === 0) textLines.push("  市场快照暂时不可用");
  for (const quote of quoteValues) {
    textLines.push(`  - ${quote.label} ${fixed(quote.price, 2)} ${signedPoints(quote.changePercent)}（${quote.quoteTime}）`);
  }
  textLines.push("", `净值数据更新时间：${formatShanghaiDateTime(dashboard.navUpdatedAt)}`, "打开监控台：https://fdx.flyingfry.cn/", "本报告由账本数据自动生成，不构成交易建议。");

  return {
    subject,
    html,
    text: textLines.join("\n"),
    summary: {
      totalAssets,
      totalDailyProfit: daily.total,
      totalPendingAmount,
      totalPendingCount,
    },
  };
}

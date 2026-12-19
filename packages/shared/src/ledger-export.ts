import type { FundDashboard, FundPlanHistoryStatus, FundTransactionKind } from "./contracts/fund";
import { summarizeProfitMonths } from "./monthly";

export type CsvValue = string | number | boolean | null | undefined;

const SOURCE_LABELS = { manual: "手动补录", plan: "定投", opening: "期初持仓" } as const;
const KIND_LABELS: Record<FundTransactionKind, string> = { buy: "买入", sell: "卖出" };
const FREQUENCY_LABELS = { daily: "每日", weekly: "每周", monthly: "每月" } as const;
const WEEKDAY_LABELS = ["", "周一", "周二", "周三", "周四", "周五"] as const;
const HISTORY_STATUS_LABELS: Record<FundPlanHistoryStatus, string> = {
  executed: "已执行",
  pending: "待执行",
  skipped: "未执行",
  revoked: "已撤销",
  confirming: "份额待确认",
};

function fixed(value: number | null | undefined, digits = 2): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toFixed(digits) : "";
}

function percent(value: number | null | undefined, digits = 2): string {
  return typeof value === "number" && Number.isFinite(value) ? (value * 100).toFixed(digits) : "";
}

function yesNo(value: boolean): string {
  return value ? "是" : "否";
}

export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "是" : "否";
  let text = value;
  // 防止 Excel 把备注、平台等字符串当成公式执行。
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function buildCsv(headers: readonly string[], rows: readonly (readonly CsvValue[])[]): string {
  const lines = [headers, ...rows].map((row) => row.map(csvCell).join(","));
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function buildHoldingsCsv(dashboard: FundDashboard): string {
  const headers = [
    "基金代码", "基金名称", "分类", "资产类别", "持仓份额", "最新净值", "净值日期",
    "当前市值", "持仓成本", "持仓收益", "持仓收益率(%)", "已实现收益", "累计收益",
    "累计收益率(%)", "累计投入成本", "占基金资产(%)",
  ];
  const rows = [...dashboard.positions]
    .sort((left, right) => right.marketValue - left.marketValue || left.code.localeCompare(right.code))
    .map((position) => [
      position.code, position.name, position.category, position.assetClassLabel,
      fixed(position.shares, 4), fixed(position.latestNav, 4), position.navDate,
      fixed(position.marketValue), fixed(position.costBasis), fixed(position.holdingPnl), percent(position.holdingReturn),
      fixed(position.realizedPnl), fixed(position.totalPnl), percent(position.totalReturn),
      fixed(position.totalBuyCost), percent(position.weight),
    ]);
  return buildCsv(headers, rows);
}

type TransactionExportRow = {
  date: string;
  createdAt: string;
  recordId: number;
  cells: CsvValue[];
};

export function buildTransactionsCsv(dashboard: FundDashboard): string {
  const headers = [
    "日期", "记录类型", "来源", "类型", "基金代码", "基金名称", "金额", "份额", "净值",
    "手续费", "计划编号", "计划期次", "平台", "备注", "创建时间",
  ];
  const nameByCode = new Map(dashboard.funds.map((fund) => [fund.code, fund.name]));
  const rows: TransactionExportRow[] = [
    ...dashboard.transactions.map((transaction) => ({
      date: transaction.date,
      createdAt: transaction.createdAt,
      recordId: transaction.id,
      cells: [
        transaction.date, "交易", SOURCE_LABELS[transaction.source], KIND_LABELS[transaction.kind],
        transaction.fundCode, nameByCode.get(transaction.fundCode) ?? transaction.fundCode,
        fixed(transaction.amount), fixed(transaction.shares, 4), fixed(transaction.nav, 4),
        fixed(transaction.fee), transaction.planId ?? "", transaction.scheduledDate ?? "",
        transaction.platform ?? "", transaction.note ?? "", transaction.createdAt,
      ] as CsvValue[],
    })),
    ...dashboard.pendingOrders.map((order) => ({
      date: order.scheduledDate,
      createdAt: order.createdAt,
      recordId: order.id,
      cells: [
        order.scheduledDate, "份额待确认", "定投", "买入",
        order.fundCode, nameByCode.get(order.fundCode) ?? order.fundCode,
        fixed(order.amount), "", "", "",
        order.planId, order.scheduledDate,
        order.platform ?? "", order.note ?? "", order.createdAt,
      ] as CsvValue[],
    })),
  ].sort((left, right) =>
    right.date.localeCompare(left.date)
    || right.createdAt.localeCompare(left.createdAt)
    || right.recordId - left.recordId);
  return buildCsv(headers, rows.map((row) => row.cells));
}

export function buildPlansCsv(dashboard: FundDashboard): string {
  const headers = [
    "计划编号", "基金代码", "基金名称", "每期金额", "频率", "每周几", "每月日", "开始日期", "结束日期",
    "启用", "自动执行", "平台", "备注", "下次执行日", "最近执行日", "已执行期数", "已执行金额",
    "待确认期数", "待确认金额", "累计投入", "待执行期数", "未执行期数", "已撤销期数", "历史总期数",
    "历史是否截断", "创建时间", "更新时间",
  ];
  const rows = [...dashboard.plans]
    .sort((left, right) => left.id - right.id)
    .map((plan) => [
      plan.id, plan.fundCode, plan.fundName, fixed(plan.amount), FREQUENCY_LABELS[plan.frequency],
      plan.weekday ? WEEKDAY_LABELS[plan.weekday] ?? "" : "", plan.dayOfMonth ?? "",
      plan.startDate, plan.endDate ?? "", yesNo(plan.enabled), yesNo(plan.autoExecute),
      plan.platform ?? "", plan.note ?? "", plan.nextExecutionDate ?? "", plan.lastExecutedDate ?? "",
      plan.historySummary.executedCount, fixed(plan.historySummary.executedAmount),
      plan.historySummary.confirmingCount, fixed(plan.historySummary.confirmingAmount),
      fixed(plan.historySummary.investedAmount), plan.historySummary.pendingCount,
      plan.historySummary.skippedCount, plan.historySummary.revokedCount,
      plan.historySummary.total, yesNo(plan.historySummary.truncated), plan.createdAt, plan.updatedAt,
    ]);
  return buildCsv(headers, rows);
}

export function buildPlanHistoryCsv(dashboard: FundDashboard): string {
  const headers = ["计划编号", "基金代码", "基金名称", "计划期次", "状态", "金额", "份额", "净值", "实际记账日", "交易编号"];
  const rows = [...dashboard.plans]
    .sort((left, right) => left.id - right.id)
    .flatMap((plan) => [...plan.history]
      .sort((left, right) => right.scheduledDate.localeCompare(left.scheduledDate))
      .map((entry) => [
        plan.id, plan.fundCode, plan.fundName, entry.scheduledDate, HISTORY_STATUS_LABELS[entry.status],
        fixed(entry.amount), fixed(entry.shares, 4), fixed(entry.nav, 4),
        entry.date ?? "", entry.transactionId ?? "",
      ]));
  return buildCsv(headers, rows);
}

export function buildPerformanceCsv(dashboard: FundDashboard): string {
  const headers = [
    "账户日", "基金总市值", "净流入", "当日收益", "累计收益", "时间加权累计收益率(%)",
    "累计投入成本", "成本收益率(%)", "目标累计收益率(%)",
  ];
  const rows = [...dashboard.performance.points]
    .sort((left, right) => left.date.localeCompare(right.date))
    .map((point) => [
      point.date, fixed(point.totalValue), fixed(point.netFlow), fixed(point.dailyProfit),
      fixed(point.cumulativeProfit), percent(point.cumulativeReturn), fixed(point.cumulativeBuyCost),
      percent(point.costReturn), percent(point.targetCumulativeReturn),
    ]);
  return buildCsv(headers, rows);
}

export function buildMonthlySummaryCsv(dashboard: FundDashboard): string {
  const headers = ["月份", "月收益", "收益日数", "最佳单日", "最佳单日收益", "最差单日", "最差单日收益"];
  const rows = summarizeProfitMonths(dashboard.performance.points).map((month) => [
    month.month, fixed(month.totalProfit), month.dayCount,
    month.bestDay?.date ?? "", fixed(month.bestDay?.profit), month.worstDay?.date ?? "", fixed(month.worstDay?.profit),
  ]);
  return buildCsv(headers, rows);
}

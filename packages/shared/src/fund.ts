import { calculatePerformance, type PerformanceSummary } from "./performance";
import type {
  FundAllocationKey,
  FundAssetClass,
  FundPerformancePoint,
  FundPerformanceSeries,
  FundPerformanceSummary,
  FundPlan,
  FundPlanFrequency,
  FundPosition,
  FundTransactionKind,
} from "./contracts/fund";
import { FUND_ASSET_CLASS_LABELS } from "./contracts/fund";

export type FundNavPoint = { date: string; nav: number };

export type FundTransactionLike = {
  id?: number;
  fundCode: string;
  date: string;
  kind: FundTransactionKind;
  /** 成交金额（份额 × 净值），不含手续费 */
  amount: number;
  shares: number;
  nav: number;
  fee: number;
  createdAt?: string;
  source?: "manual" | "plan" | "opening";
};

export type FundPositionInput = {
  code: string;
  name: string;
  assetClass: FundAssetClass;
  allocationKey?: FundAllocationKey;
  category: string;
  company?: string | null;
};

export type PlanExecution = {
  planId: number;
  /** 计划应执行的日期（周末/节假日顺延前的日期） */
  scheduledDate: string;
  /** 实际成交日：使用该日净值 */
  date: string;
  nav: number;
};

const DAY_MS = 86_400_000;

function parseDate(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}

function formatDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function isoWeekday(date: string): number {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

function minDate(first: string, second: string): string {
  return first < second ? first : second;
}

// NYSE/Nasdaq 全天休市日（不包含仅提前收盘的日期）。用于美股 QDII 的定投执行和份额确认日。
const US_MARKET_HOLIDAYS = new Set([
  // 2024
  "2024-01-01", "2024-01-15", "2024-02-19", "2024-03-29", "2024-05-27",
  "2024-06-19", "2024-07-04", "2024-09-02", "2024-11-28", "2024-12-25",
  // 2025
  "2025-01-01", "2025-01-09", "2025-01-20", "2025-02-17", "2025-04-18",
  "2025-05-26", "2025-06-19", "2025-07-04", "2025-09-01", "2025-11-27",
  "2025-12-25",
  // 2026
  "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25",
  "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
  // 2027
  "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31",
  "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
  // 2028
  "2028-01-17", "2028-02-21", "2028-04-14", "2028-05-29", "2028-06-19",
  "2028-07-04", "2028-09-04", "2028-11-23", "2028-12-25",
]);

const US_MARKET_ASSET_CLASSES: FundAssetClass[] = ["us_equity_broad", "us_equity_sector", "bond_us"];
const QDII_ASSET_CLASSES: FundAssetClass[] = ["hk_equity", "us_equity_broad", "us_equity_sector", "global_equity", "bond_us"];

export function isUsMarketHoliday(date: string): boolean {
  return US_MARKET_HOLIDAYS.has(date);
}

export function isUsMarketAssetClass(assetClass: FundAssetClass): boolean {
  return US_MARKET_ASSET_CLASSES.includes(assetClass);
}

export function isQdiiAssetClass(assetClass: FundAssetClass): boolean {
  return QDII_ASSET_CLASSES.includes(assetClass);
}

/** 份额确认周期按产品判断；QDII 的产品名称或分类会带 QDII/海外标识。 */
export function isQdiiFund(name: string, category: string): boolean {
  return /QDII|海外/i.test(`${name} ${category}`);
}

function addTradingDays(date: string, days: number, isHoliday: (value: string) => boolean): string {
  let ms = parseDate(date);
  let remaining = days;
  while (remaining > 0) {
    ms += DAY_MS;
    const candidate = formatDate(ms);
    if (isoWeekday(candidate) <= 5 && !isHoliday(candidate)) remaining -= 1;
  }
  return formatDate(ms);
}

/** QDII 定投的份额确认日（T+2 个交易日）。调用方需先确认基金是 QDII。 */
export function qdiiPlanBuyConfirmationDate(assetClass: FundAssetClass, date: string): string {
  if (isUsMarketAssetClass(assetClass)) return addTradingDays(date, 2, isUsMarketHoliday);
  return addTradingDays(date, 2, () => false);
}

/** QDII 定投的份额确认日；非 QDII 返回 null（境内基金为 T+1）。 */
export function planBuyConfirmationDate(assetClass: FundAssetClass, date: string): string | null {
  if (!isQdiiAssetClass(assetClass)) return null;
  return qdiiPlanBuyConfirmationDate(assetClass, date);
}

/** 境内基金 T+1：出现交易日期之后的下一个净值日后，份额视为确认。 */
export function planBuyAwaitingNavConfirmation(transactionDate: string, navPoints: FundNavPoint[] | undefined): boolean {
  return !(navPoints ?? []).some((point) => point.date > transactionDate);
}

/** 定投买入是否仍在份额确认中：QDII 按 T+2 日历，境内基金按 T+1 下一净值日。 */
export function planBuyIsConfirming(input: {
  fundName: string;
  fundCategory: string;
  assetClass: FundAssetClass;
  transactionDate: string;
  navPoints: FundNavPoint[] | undefined;
  today: string;
}): boolean {
  if (isQdiiFund(input.fundName, input.fundCategory)) {
    return qdiiPlanBuyConfirmationDate(input.assetClass, input.transactionDate) > input.today;
  }
  return planBuyAwaitingNavConfirmation(input.transactionDate, input.navPoints);
}

/** 按基金名称与天天基金类型粗略归类；用户后续可手动改。 */
export function inferFundAssetClass(name: string, category: string): FundAssetClass {
  const text = `${name} ${category}`;
  if (/货币|现金管理|理财/.test(text)) return "cash";
  if (/黄金|Gold/i.test(text)) return "gold";
  if (/白银|原油|豆粕|商品|有色|能化|农产品/.test(text)) return "commodity";
  if (/美元债|美债|美国国债|全球债券/.test(text)) return "bond_us";
  if (/债券|纯债|短债|中短债|长债|利率债|信用债|可转债|固收/.test(text)) return "bond_cn";
  if (/纳斯达克|纳指|标普500|道琼斯|美国|美股|Vanguard|S&P/i.test(text)) {
    if (/科技|医药|消费|半导体|芯片|新能源|人工智能|信息技术|生物|金融|地产|能源|行业/.test(name)) {
      return "us_equity_sector";
    }
    return "us_equity_broad";
  }
  if (/恒生|港股|香港|H股/.test(text)) return "hk_equity";
  if (/全球|海外|亚太|欧洲|日本|印度|越南|新兴市场|QDII|中概|互联/.test(text)) return "global_equity";
  if (/沪深300|上证50|中证500|中证1000|中证800|中证A500|创业板|科创50|科创100|深证100|北证50|MSCI中国|宽基|全指/.test(text)) {
    return "cn_equity_broad";
  }
  if (/另类|REITs|reits|量化对冲/.test(text)) return "alternative";
  if (/指数型|股票|偏股|混合型|ETF|LOF/.test(text)) return "cn_equity_sector";
  return "other";
}

/** 把基金归入网站现有的资产配置分类（七类目标资产 + 现金）。 */
export function inferFundAllocationKey(name: string, assetClass: FundAssetClass): FundAllocationKey {
  const text = name;
  if (/沪深300|300ETF|300指数/.test(text)) return "csi300";
  if (/标普500|S&P\s*500|SP500|标普指数/i.test(text)) return "sp500";
  if (/纳斯达克|纳指|NASDAQ/i.test(text)) return "nasdaq";
  if (/红利|低波|股息/.test(text)) return "dividend";
  if (/黄金|Gold/i.test(text)) return "gold";
  if (/债券|纯债|短债|中短债|长债|利率债|信用债|可转债|固收/.test(text)) return "bond";
  if (/货币|现金管理|理财/.test(text)) return "cash";
  switch (assetClass) {
    case "bond_cn":
    case "bond_us":
      return "bond";
    case "gold":
    case "commodity":
      return "gold";
    case "cash":
      return "cash";
    case "us_equity_broad":
      return "nasdaq";
    case "hk_equity":
    case "us_equity_sector":
    case "global_equity":
    case "cn_equity_sector":
    case "alternative":
    case "other":
      return "tech";
    case "cn_equity_broad":
      return "tech";
    default:
      return "tech";
  }
}

/** 生成某计划在某段时间内的“应执行日期”（日历日，不含顺延）。 */
export function listPlanScheduledDates(plan: Pick<FundPlan, "frequency" | "weekday" | "dayOfMonth" | "startDate" | "endDate">, throughDate: string): string[] {
  if (plan.endDate && throughDate > plan.endDate) throughDate = plan.endDate;
  if (throughDate < plan.startDate) return [];
  if (plan.frequency === "daily") return [];

  const startMs = parseDate(plan.startDate);
  const limitMs = parseDate(throughDate);
  const dates: string[] = [];

  if (plan.frequency === "weekly") {
    const weekday = plan.weekday ?? 1;
    const offset = (weekday - isoWeekday(plan.startDate) + 7) % 7;
    for (let ms = startMs + offset * DAY_MS; ms <= limitMs; ms += 7 * DAY_MS) {
      dates.push(formatDate(ms));
    }
    return dates;
  }

  if (plan.frequency === "monthly") {
    const dayOfMonth = plan.dayOfMonth ?? 1;
    const start = new Date(startMs);
    let year = start.getUTCFullYear();
    let month = start.getUTCMonth();
    while (true) {
      const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      const candidate = formatDate(Date.UTC(year, month, Math.min(dayOfMonth, daysInMonth)));
      if (parseDate(candidate) > limitMs) break;
      if (candidate >= plan.startDate) dates.push(candidate);
      month += 1;
      if (month > 11) {
        month = 0;
        year += 1;
      }
    }
  }
  return dates;
}

/** 计算从 today 起的下一个计划日期（仅用于展示，不判断净值是否已公布）。 */
export function nextPlanDate(plan: Pick<FundPlan, "frequency" | "weekday" | "dayOfMonth" | "startDate" | "endDate">, today: string): string | null {
  if (plan.endDate && today > plan.endDate) return null;
  const from = today < plan.startDate ? plan.startDate : today;
  if (plan.frequency === "daily") {
    let ms = parseDate(from);
    for (let i = 0; i < 8; i += 1) {
      const weekday = isoWeekday(formatDate(ms));
      if (weekday <= 5) return formatDate(ms);
      ms += DAY_MS;
    }
    return null;
  }
  if (plan.frequency === "weekly") {
    const weekday = plan.weekday ?? 1;
    const offset = (weekday - isoWeekday(from) + 7) % 7;
    const candidate = formatDate(parseDate(from) + offset * DAY_MS);
    return plan.endDate && candidate > plan.endDate ? null : candidate;
  }
  const dayOfMonth = plan.dayOfMonth ?? 1;
  const fromDate = new Date(`${from}T00:00:00Z`);
  let year = fromDate.getUTCFullYear();
  let month = fromDate.getUTCMonth();
  for (let i = 0; i < 24; i += 1) {
    const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const candidate = formatDate(Date.UTC(year, month, Math.min(dayOfMonth, daysInMonth)));
    if (candidate >= from && (!plan.endDate || candidate <= plan.endDate)) return candidate;
    month += 1;
    if (month > 11) {
      month = 0;
      year += 1;
    }
  }
  return null;
}

/** 根据已公布的净值日期，解析出计划应执行的买入及实际成交净值。 */
export function resolvePlanExecutions(
  plan: Pick<FundPlan, "id" | "frequency" | "weekday" | "dayOfMonth" | "startDate" | "endDate">,
  navByDate: Record<string, number>,
  today: string,
): PlanExecution[] {
  const navDates = Object.keys(navByDate)
    .filter((date) => Number.isFinite(navByDate[date]) && navByDate[date] > 0)
    .sort();
  if (!navDates.length) return [];

  const upper = plan.endDate ? minDate(plan.endDate, today) : today;
  if (upper < plan.startDate) return [];

  if (plan.frequency === "daily") {
    return navDates
      .filter((date) => date >= plan.startDate && date <= upper)
      .map((date) => ({ planId: plan.id, scheduledDate: date, date, nav: navByDate[date] }));
  }

  const executions: PlanExecution[] = [];
  for (const scheduledDate of listPlanScheduledDates(plan, upper)) {
    if (scheduledDate < plan.startDate || scheduledDate > upper) continue;
    const effective = navDates.find((date) => date >= scheduledDate);
    if (!effective) continue;
    if (effective > today) continue;
    if (plan.endDate && effective > plan.endDate) continue;
    executions.push({ planId: plan.id, scheduledDate, date: effective, nav: navByDate[effective] });
  }
  return executions;
}

function listWeekdayDates(startDate: string, throughDate: string): string[] {
  if (throughDate < startDate) return [];
  const dates: string[] = [];
  const limit = parseDate(throughDate);
  for (let ms = parseDate(startDate); ms <= limit; ms += DAY_MS) {
    const date = formatDate(ms);
    if (isoWeekday(date) <= 5) dates.push(date);
  }
  return dates;
}

/**
 * 解析已到期、但尚无可用净值来确认份额的定投期次。
 * 这些期次应按已提交订单处理：先从现金账户扣款，等净值公布后再确认份额。
 * 每日计划按工作日产生期次；每周/每月计划按日历规则产生期次。
 */
export function resolvePendingPlanDates(
  plan: Pick<FundPlan, "frequency" | "weekday" | "dayOfMonth" | "startDate" | "endDate">,
  navByDate: Record<string, number>,
  today: string,
): string[] {
  const navDates = Object.keys(navByDate)
    .filter((date) => Number.isFinite(navByDate[date]) && navByDate[date] > 0)
    .sort();
  const upper = plan.endDate ? minDate(plan.endDate, today) : today;
  if (upper < plan.startDate) return [];
  const scheduledDates = plan.frequency === "daily"
    ? listWeekdayDates(plan.startDate, upper)
    : listPlanScheduledDates(plan, upper);
  return scheduledDates.filter((scheduledDate) => !navDates.some((navDate) => navDate >= scheduledDate && navDate <= today));
}

/** 按移动加权平均成本计算每只基金的持仓与累计收益。 */
export function computeFundPositions(
  transactions: FundTransactionLike[],
  funds: FundPositionInput[],
  navByFund: Record<string, FundNavPoint[]>,
): FundPosition[] {
  const fundMap = new Map(funds.map((fund) => [fund.code, fund]));
  const sorted = [...transactions].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if ((a.createdAt ?? "") !== (b.createdAt ?? "")) return (a.createdAt ?? "").localeCompare(b.createdAt ?? "");
    return (a.id ?? 0) - (b.id ?? 0);
  });

  type Accumulator = {
    shares: number;
    costBasis: number;
    realizedPnl: number;
    totalBuyCost: number;
    sellProceeds: number;
  };
  const acc = new Map<string, Accumulator>();
  const ensure = (code: string): Accumulator => {
    let item = acc.get(code);
    if (!item) {
      item = { shares: 0, costBasis: 0, realizedPnl: 0, totalBuyCost: 0, sellProceeds: 0 };
      acc.set(code, item);
    }
    return item;
  };

  for (const t of sorted) {
    const item = ensure(t.fundCode);
    if (t.kind === "buy") {
      item.shares += t.shares;
      item.costBasis += t.amount + t.fee;
      item.totalBuyCost += t.amount + t.fee;
    } else {
      const avgCost = item.shares > 0 ? item.costBasis / item.shares : 0;
      const soldShares = Math.min(item.shares, t.shares);
      const soldCost = soldShares * avgCost;
      const proceeds = t.amount - t.fee;
      item.shares = Math.max(0, item.shares - t.shares);
      item.costBasis = Math.max(0, item.costBasis - soldCost);
      item.realizedPnl += proceeds - soldCost;
      item.sellProceeds += proceeds;
    }
  }

  const rows: FundPosition[] = [];
  for (const [code, item] of acc) {
    const fund = fundMap.get(code);
    const navPoints = (navByFund[code] ?? []).filter((point) => Number.isFinite(point.nav) && point.nav > 0)
      .sort((a, b) => a.date.localeCompare(b.date));
    const latest = navPoints.at(-1);
    const latestNav = latest?.nav ?? 0;
    const navDate = latest?.date ?? "";
    const assetClass = fund?.assetClass ?? "other";
    const allocationKey = fund?.allocationKey ?? inferFundAllocationKey(fund?.name ?? code, assetClass);
    const marketValue = item.shares * latestNav;
    const holdingPnl = marketValue - item.costBasis;
    const totalPnl = marketValue + item.sellProceeds - item.totalBuyCost;
    rows.push({
      code,
      name: fund?.name ?? code,
      assetClass,
      assetClassLabel: FUND_ASSET_CLASS_LABELS[assetClass],
      allocationKey,
      category: fund?.category ?? "",
      company: fund?.company ?? null,
      shares: item.shares,
      costBasis: item.costBasis,
      avgCost: item.shares > 0 ? item.costBasis / item.shares : 0,
      latestNav,
      navDate,
      marketValue,
      holdingPnl,
      holdingReturn: item.costBasis > 0 ? holdingPnl / item.costBasis : 0,
      realizedPnl: item.realizedPnl,
      totalPnl,
      totalReturn: item.totalBuyCost > 0 ? totalPnl / item.totalBuyCost : 0,
      totalBuyCost: item.totalBuyCost,
      weight: 0,
    });
  }

  const totalValue = rows.reduce((sum, row) => sum + row.marketValue, 0);
  for (const row of rows) row.weight = totalValue > 0 ? row.marketValue / totalValue : 0;
  return rows.sort((a, b) => b.marketValue - a.marketValue);
}

/** 生成基金账本的逐日总市值与净流入，供 TWR 计算使用。 */
export function generateFundDailyRecords(
  transactions: FundTransactionLike[],
  navByFund: Record<string, FundNavPoint[]>,
): { date: string; totalValue: number; netFlow: number; cumulativeBuyCost: number; openingGain: number }[] {
  if (!transactions.length) return [];
  const sortedTransactions = [...transactions].sort((a, b) => a.date.localeCompare(b.date));
  const firstDate = sortedTransactions[0].date;

  const cleanNav: Record<string, FundNavPoint[]> = {};
  for (const [code, points] of Object.entries(navByFund)) {
    cleanNav[code] = [...points]
      .filter((point) => Number.isFinite(point.nav) && point.nav > 0)
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  const navDates = new Set<string>();
  for (const points of Object.values(cleanNav)) {
    for (const point of points) {
      if (point.date >= firstDate) navDates.add(point.date);
    }
  }
  for (const t of sortedTransactions) navDates.add(t.date);
  const dates = [...navDates].sort();

  const pointers = new Map<string, number>();
  const latestNav = new Map<string, number>();
  const shares = new Map<string, number>();
  // 建仓前补一个零市值基准点，让首笔买入的手续费/成本差进入累计收益，避免 TWR 与持仓收益差一笔费用。
  const records: { date: string; totalValue: number; netFlow: number; cumulativeBuyCost: number; openingGain: number }[] = [{
    date: formatDate(parseDate(firstDate) - DAY_MS),
    totalValue: 0,
    netFlow: 0,
    cumulativeBuyCost: 0,
    openingGain: 0,
  }];
  let transactionIndex = 0;
  let cumulativeBuyCost = 0;

  for (const date of dates) {
    while (transactionIndex < sortedTransactions.length && sortedTransactions[transactionIndex].date <= date) {
      const t = sortedTransactions[transactionIndex];
      const current = shares.get(t.fundCode) ?? 0;
      shares.set(t.fundCode, t.kind === "buy" ? current + t.shares : Math.max(0, current - t.shares));
      transactionIndex += 1;
    }

    for (const [code, points] of Object.entries(cleanNav)) {
      let index = pointers.get(code) ?? 0;
      while (index < points.length && points[index].date <= date) {
        latestNav.set(code, points[index].nav);
        index += 1;
      }
      pointers.set(code, index);
    }

    let totalValue = 0;
    for (const [code, quantity] of shares) {
      if (quantity <= 0) continue;
      totalValue += quantity * (latestNav.get(code) ?? 0);
    }
  let netFlow = 0;
  let openingGain = 0;
  for (const t of sortedTransactions) {
    if (t.date !== date) continue;
    if (t.kind === "buy") {
      cumulativeBuyCost += t.amount + t.fee;
      if (t.source === "opening") {
        // 期初持仓的成本可能远高于当前净值。TWR 只把期初市值作为新的本金，
        // 成本与期初市值之间的差额仍计入累计收益，但不当作某一天的净值涨跌。
        const marketValue = t.shares * t.nav;
        netFlow += marketValue;
        openingGain += marketValue - (t.amount + t.fee);
      } else {
        netFlow += t.amount + t.fee;
      }
    } else {
      netFlow += -(t.amount - t.fee);
    }
  }
  records.push({ date, totalValue, netFlow, cumulativeBuyCost, openingGain });
  }
  return records;
}

export function calculateFundPerformance(
  transactions: FundTransactionLike[],
  navByFund: Record<string, FundNavPoint[]>,
  annualTarget = 0.1,
): { points: FundPerformancePoint[]; summary: FundPerformanceSummary } {
  const records = generateFundDailyRecords(transactions, navByFund);
  const performance: PerformanceSummary = calculatePerformance(records, annualTarget);
  const costByDate = new Map(records.map((record) => [record.date, record.cumulativeBuyCost]));
  // 期初持仓是“今天之前就持有的份额”，记账日当天的净值涨跌要计入今日收益。
  // TWR 仍把期初市值视为新本金，不把期初成本差当成单日涨跌。
  const openingDailyProfit = new Map<string, number>();
  for (const transaction of transactions) {
    if (transaction.source !== "opening" || transaction.kind !== "buy") continue;
    const previous = (navByFund[transaction.fundCode] ?? [])
      .filter((point) => point.date < transaction.date && Number.isFinite(point.nav) && point.nav > 0)
      .sort((a, b) => a.date.localeCompare(b.date))
      .at(-1);
    if (!previous) continue;
    const change = transaction.shares * (transaction.nav - previous.nav);
    openingDailyProfit.set(transaction.date, (openingDailyProfit.get(transaction.date) ?? 0) + change);
  }
  const points: FundPerformancePoint[] = performance.points.map((point) => {
    const cumulativeBuyCost = costByDate.get(point.date) ?? 0;
    return {
      date: point.date,
      totalValue: point.totalValue,
      netFlow: point.netFlow,
      cumulativeProfit: point.cumulativeProfit,
      cumulativeReturn: point.cumulativeReturn,
      dailyProfit: point.profit === null ? null : point.profit + (openingDailyProfit.get(point.date) ?? 0),
      dailyReturn: point.dailyReturn,
      cumulativeBuyCost,
      costReturn: cumulativeBuyCost > 0 ? point.cumulativeProfit / cumulativeBuyCost : null,
      targetCumulativeReturn: point.targetCumulativeReturn,
    };
  });
  return {
    points,
    summary: {
      elapsedDays: performance.elapsedDays,
      cumulativeProfit: performance.cumulativeProfit,
      cumulativeReturn: performance.cumulativeReturn,
      annualizedReturn: performance.annualizedReturn,
      targetStatus: performance.targetStatus,
      latestDailyReturn: performance.latestDailyReturn,
    },
  };
}

/**
 * 按“账户日”重新归属收益：
 * - 境内基金的净值日就是账户日；
 * - QDII 的净值顺延到下一个交易日（例如 QDII 周五净值归下周一）。
 * 只调整收益/曲线的日期归属，不改变净值数据、持仓数量和累计收益。
 */
export function calculateAccountDayPerformance(
  transactions: FundTransactionLike[],
  funds: { code: string; name: string; category: string }[],
  navByFund: Record<string, FundNavPoint[]>,
  today: string,
): { performance: FundPerformanceSeries; fundPerformance: Record<string, FundPerformanceSeries> } {
  const rawPerformance = calculateFundPerformance(transactions, navByFund);
  const tradingDates = [...new Set(Object.values(navByFund).flatMap((points) => points.map((point) => point.date)))].sort();
  const nextTradingDateAfter = (date: string): string | null => {
    let low = 0;
    let high = tradingDates.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (tradingDates[middle] <= date) low = middle + 1;
      else high = middle;
    }
    return tradingDates[low] ?? null;
  };
  const accountPointsByFund = new Map<string, FundPerformancePoint[]>();
  const fundPerformance: Record<string, FundPerformanceSeries> = {};

  for (const fund of funds) {
    const rawSeries = calculateFundPerformance(
      transactions.filter((transaction) => transaction.fundCode === fund.code),
      { [fund.code]: navByFund[fund.code] ?? [] },
    );
    const isQdii = isQdiiFund(fund.name, fund.category);
    const pointsByDate = new Map<string, FundPerformancePoint>();
    for (const point of rawSeries.points) {
      const accountDate = isQdii ? nextTradingDateAfter(point.date) : point.date;
      if (!accountDate || accountDate > today) continue;
      const existing = pointsByDate.get(accountDate);
      if (!existing) {
        pointsByDate.set(accountDate, { ...point, date: accountDate });
      } else {
        pointsByDate.set(accountDate, {
          ...point,
          date: accountDate,
          dailyProfit: existing.dailyProfit === null && point.dailyProfit === null
            ? null
            : (existing.dailyProfit ?? 0) + (point.dailyProfit ?? 0),
          netFlow: existing.netFlow + point.netFlow,
        });
      }
    }
    const accountPoints = [...pointsByDate.values()].sort((left, right) => left.date.localeCompare(right.date));
    accountPointsByFund.set(fund.code, accountPoints);
    fundPerformance[fund.code] = { points: accountPoints, summary: rawSeries.summary };
  }

  const dateSet = new Set<string>();
  for (const points of accountPointsByFund.values()) {
    for (const point of points) dateSet.add(point.date);
  }
  const rawBaseline = rawPerformance.points[0];
  if (rawBaseline && rawBaseline.date <= today) dateSet.add(rawBaseline.date);
  const dates = [...dateSet].sort();
  const rawPoints = rawPerformance.points;
  const accountPointers = new Map<string, number>();
  const latestPoints = new Map<string, FundPerformancePoint>();
  let rawPointIndex = 0;
  let rawPoint: FundPerformancePoint | null = null;
  const points: FundPerformancePoint[] = dates.map((date) => {
    let dailyProfit: number | null = null;
    let netFlow = 0;
    for (const fund of funds) {
      const series = accountPointsByFund.get(fund.code) ?? [];
      let index = accountPointers.get(fund.code) ?? 0;
      while (index < series.length && series[index].date <= date) {
        const point = series[index];
        latestPoints.set(fund.code, point);
        if (point.date === date) {
          netFlow += point.netFlow;
          if (point.dailyProfit !== null) dailyProfit = (dailyProfit ?? 0) + point.dailyProfit;
        }
        index += 1;
      }
      accountPointers.set(fund.code, index);
    }
    while (rawPointIndex < rawPoints.length && rawPoints[rawPointIndex].date <= date) {
      rawPoint = rawPoints[rawPointIndex];
      rawPointIndex += 1;
    }
    let totalValue = 0;
    let cumulativeProfit = 0;
    let cumulativeBuyCost = 0;
    for (const point of latestPoints.values()) {
      totalValue += point.totalValue;
      cumulativeProfit += point.cumulativeProfit;
      cumulativeBuyCost += point.cumulativeBuyCost;
    }
    return {
      date,
      totalValue,
      netFlow,
      cumulativeProfit,
      cumulativeReturn: rawPoint?.cumulativeReturn ?? 0,
      dailyProfit,
      dailyReturn: rawPoint?.dailyReturn ?? null,
      cumulativeBuyCost,
      costReturn: cumulativeBuyCost > 0 ? cumulativeProfit / cumulativeBuyCost : null,
      targetCumulativeReturn: rawPoint?.targetCumulativeReturn ?? 0,
    };
  });

  // TWR/年化沿用原始净值日现金流的 summary；这里只重排每日收益和累计收益曲线的归属日。
  return {
    performance: { points, summary: rawPerformance.summary },
    fundPerformance,
  };
}

/** 供测试/工具使用：把数组转换成按日期索引的净值表。 */
export function indexNav(points: FundNavPoint[]): Record<string, number> {
  return Object.fromEntries(points.filter((point) => Number.isFinite(point.nav) && point.nav > 0).map((point) => [point.date, point.nav]));
}

export function describePlanFrequency(plan: Pick<FundPlan, "frequency" | "weekday" | "dayOfMonth">): string {
  const weekdayNames = ["", "周一", "周二", "周三", "周四", "周五"];
  const frequencies: Record<FundPlanFrequency, string> = {
    daily: "每个交易日",
    weekly: `每周${weekdayNames[plan.weekday ?? 1] ?? "一"}`,
    monthly: `每月 ${plan.dayOfMonth ?? 1} 日`,
  };
  return frequencies[plan.frequency];
}

export { FUND_ASSET_CLASS_LABELS };

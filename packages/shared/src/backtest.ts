import type {
  FundBacktestInput,
  FundBacktestNavBasis,
  FundBacktestPoint,
  FundBacktestResult,
} from "./contracts/backtest";
import { resolvePlanExecutions } from "./fund";

const DAY_MS = 86_400_000;

export type FundBacktestNavPoint = {
  date: string;
  unitNav: number;
  cumulativeNav?: number | null;
};

function dateMs(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}

function isoWeekday(date: string): number {
  const weekday = new Date(dateMs(date)).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

function npv(flows: { date: string; amount: number }[], rate: number): number {
  const first = dateMs(flows[0].date);
  return flows.reduce((sum, flow) => {
    const years = (dateMs(flow.date) - first) / DAY_MS / 365;
    return sum + flow.amount / Math.pow(1 + rate, years);
  }, 0);
}

/** 年化金额加权收益率（XIRR），无法求解时返回 null。 */
export function calculateXirr(flows: { date: string; amount: number }[]): number | null {
  const valid = flows
    .filter((flow) => Number.isFinite(flow.amount) && flow.amount !== 0 && Number.isFinite(dateMs(flow.date)))
    .sort((left, right) => left.date.localeCompare(right.date));
  if (valid.length < 2) return null;
  if (!valid.some((flow) => flow.amount < 0) || !valid.some((flow) => flow.amount > 0)) return null;
  if (dateMs(valid.at(-1)!.date) <= dateMs(valid[0].date)) return null;

  let low = -0.9999;
  let high = 0.1;
  let lowValue = npv(valid, low);
  let highValue = npv(valid, high);
  for (let i = 0; i < 60 && Number.isFinite(lowValue) && Number.isFinite(highValue) && Math.sign(lowValue) === Math.sign(highValue); i += 1) {
    high = high * 10 + 1;
    highValue = npv(valid, high);
  }
  if (!Number.isFinite(lowValue) || !Number.isFinite(highValue) || Math.sign(lowValue) === Math.sign(highValue)) return null;
  for (let i = 0; i < 100; i += 1) {
    const middle = (low + high) / 2;
    const value = npv(valid, middle);
    if (Math.abs(value) < 1e-9) return middle;
    if (Math.sign(value) === Math.sign(lowValue)) {
      low = middle;
      lowValue = value;
    } else {
      high = middle;
      highValue = value;
    }
  }
  return (low + high) / 2;
}

function calculateMaxDrawdown(points: { date: string; nav: number }[]): {
  drawdown: number;
  peakDate: string | null;
  troughDate: string | null;
} {
  if (points.length < 2) return { drawdown: 0, peakDate: null, troughDate: null };
  let peak = points[0].nav;
  let peakDate = points[0].date;
  let drawdown = 0;
  let drawdownPeakDate: string | null = null;
  let troughDate: string | null = null;
  for (const point of points.slice(1)) {
    if (point.nav > peak) {
      peak = point.nav;
      peakDate = point.date;
      continue;
    }
    const current = peak > 0 ? (peak - point.nav) / peak : 0;
    if (current > drawdown) {
      drawdown = current;
      drawdownPeakDate = peakDate;
      troughDate = point.date;
    }
  }
  return {
    drawdown,
    peakDate: drawdown > 0 ? drawdownPeakDate : null,
    troughDate: drawdown > 0 ? troughDate : null,
  };
}

export function calculateFundDcaBacktest(input: FundBacktestInput, history: FundBacktestNavPoint[]): FundBacktestResult {
  if (input.endDate < input.startDate) throw new Error("结束日期不能早于开始日期");
  if (!Number.isFinite(input.amount) || input.amount <= 0) throw new Error("每期金额必须大于 0");
  const points = history
    .filter((point) => Number.isFinite(dateMs(point.date)) && Number.isFinite(point.unitNav) && point.unitNav > 0)
    .sort((left, right) => left.date.localeCompare(right.date));
  const rangePoints = points.filter((point) => point.date >= input.startDate && point.date <= input.endDate);
  if (!rangePoints.length) throw new Error("所选区间没有可用净值");

  const useCumulative = rangePoints.every((point) => (
    point.cumulativeNav !== null
    && point.cumulativeNav !== undefined
    && Number.isFinite(point.cumulativeNav)
    && point.cumulativeNav > 0
  ));
  const navBasis: FundBacktestNavBasis = useCumulative ? "cumulative" : "unit";
  const pricePoints = rangePoints.map((point) => ({
    date: point.date,
    nav: useCumulative ? point.cumulativeNav as number : point.unitNav,
  }));
  const navByDate = Object.fromEntries(pricePoints.map((point) => [point.date, point.nav]));
  const weekday = input.frequency === "weekly" ? input.weekday ?? isoWeekday(input.startDate) : null;
  const dayOfMonth = input.frequency === "monthly" ? input.dayOfMonth ?? Number(input.startDate.slice(8, 10)) : null;
  const executions = resolvePlanExecutions({
    id: 0,
    frequency: input.frequency,
    weekday,
    dayOfMonth,
    startDate: input.startDate,
    endDate: input.endDate,
  }, navByDate, input.endDate).sort((left, right) => left.date.localeCompare(right.date));
  if (!executions.length) throw new Error("所选区间没有可执行的定投期次");

  const purchasesByDate = new Map<string, number>();
  for (const execution of executions) {
    purchasesByDate.set(execution.date, (purchasesByDate.get(execution.date) ?? 0) + input.amount);
  }
  const firstPurchaseDate = executions[0].date;
  const lastPurchaseDate = executions.at(-1)!.date;

  let shares = 0;
  let invested = 0;
  const curve: FundBacktestPoint[] = [];
  for (const point of pricePoints) {
    if (point.date < firstPurchaseDate) continue;
    const purchase = purchasesByDate.get(point.date) ?? 0;
    if (purchase > 0) {
      invested += purchase;
      shares += purchase / point.nav;
    }
    const marketValue = shares * point.nav;
    curve.push({
      date: point.date,
      shares,
      nav: point.nav,
      invested,
      marketValue,
      profit: marketValue - invested,
    });
  }
  if (!curve.length) throw new Error("回测没有生成净值曲线");

  const ending = curve.at(-1)!;
  const totalInvested = invested;
  const profit = ending.marketValue - totalInvested;
  const returnRate = totalInvested > 0 ? profit / totalInvested : 0;
  const cashFlows = [
    ...[...purchasesByDate.entries()].map(([date, amount]) => ({ date, amount: -amount })),
    { date: ending.date, amount: ending.marketValue },
  ];
  const annualizedReturn = calculateXirr(cashFlows);
  const priceRange = pricePoints.filter((point) => point.date >= firstPurchaseDate && point.date <= ending.date);
  const drawdown = calculateMaxDrawdown(priceRange);

  return {
    fundCode: input.fundCode,
    fundName: "",
    navBasis,
    startDate: input.startDate,
    endDate: input.endDate,
    frequency: input.frequency,
    weekday,
    dayOfMonth,
    amount: input.amount,
    executionCount: executions.length,
    firstPurchaseDate,
    lastPurchaseDate,
    endingNavDate: ending.date,
    endingNav: ending.nav,
    totalInvested,
    endingShares: ending.shares,
    endingValue: ending.marketValue,
    profit,
    returnRate,
    annualizedReturn,
    maxDrawdown: drawdown.drawdown,
    maxDrawdownPeakDate: drawdown.peakDate,
    maxDrawdownTroughDate: drawdown.troughDate,
    curve,
  };
}

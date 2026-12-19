import type { FundPerformancePoint } from "./contracts/fund";

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
type ProfitPoint = Pick<FundPerformancePoint, "date" | "dailyProfit">;

export type MonthProfitSummary = {
  month: string;
  totalProfit: number;
  dayCount: number;
  bestDay: { date: string; profit: number } | null;
  worstDay: { date: string; profit: number } | null;
};

export type MonthCalendarCell = {
  date: string;
  day: number;
  dailyProfit: number | null;
  hasData: boolean;
};

export type FundMonthContribution = {
  code: string;
  name: string;
  profit: number;
  dayCount: number;
};

function isProfit(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** 按账户日把正式日收益汇总成月份；没有收益额的日期不参与合计。 */
export function summarizeProfitMonths(points: readonly ProfitPoint[]): MonthProfitSummary[] {
  const buckets = new Map<string, {
    month: string;
    totalProfit: number;
    dayCount: number;
    bestDay: { date: string; profit: number } | null;
    worstDay: { date: string; profit: number } | null;
  }>();
  const sorted = [...points].sort((left, right) => left.date.localeCompare(right.date));
  for (const point of sorted) {
    const month = point.date.slice(0, 7);
    if (!MONTH_PATTERN.test(month)) continue;
    let bucket = buckets.get(month);
    if (!bucket) {
      bucket = { month, totalProfit: 0, dayCount: 0, bestDay: null, worstDay: null };
      buckets.set(month, bucket);
    }
    if (!isProfit(point.dailyProfit)) continue;
    bucket.totalProfit += point.dailyProfit;
    bucket.dayCount += 1;
    if (!bucket.bestDay || point.dailyProfit > bucket.bestDay.profit) {
      bucket.bestDay = { date: point.date, profit: point.dailyProfit };
    }
    if (!bucket.worstDay || point.dailyProfit < bucket.worstDay.profit) {
      bucket.worstDay = { date: point.date, profit: point.dailyProfit };
    }
  }
  return [...buckets.values()].sort((left, right) => left.month.localeCompare(right.month));
}

/** 生成周一到周日对齐的月历；前后补齐空单元格。 */
export function buildMonthCalendar(
  month: string,
  points: readonly ProfitPoint[],
): (MonthCalendarCell | null)[] {
  if (!MONTH_PATTERN.test(month)) return [];
  const [yearText, monthText] = month.split("-");
  const year = Number(yearText);
  const monthIndex = Number(monthText) - 1;
  const profitByDate = new Map(points.map((point) => [point.date, point.dailyProfit]));
  const firstWeekday = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  const leadingBlanks = (firstWeekday + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const cells: (MonthCalendarCell | null)[] = Array.from({ length: leadingBlanks }, () => null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = `${month}-${String(day).padStart(2, "0")}`;
    const hasData = profitByDate.has(date);
    cells.push({ date, day, hasData, dailyProfit: hasData ? profitByDate.get(date) ?? null : null });
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

/** 按基金拆分某个月的正式收益额，顺序为贡献从高到低。 */
export function buildFundMonthContributions(
  seriesByCode: Readonly<Record<string, { points: readonly ProfitPoint[] }>>,
  funds: readonly { code: string; name: string }[],
  month: string,
): FundMonthContribution[] {
  if (!MONTH_PATTERN.test(month)) return [];
  const nameByCode = new Map(funds.map((fund) => [fund.code, fund.name]));
  const contributions: FundMonthContribution[] = [];
  for (const [code, series] of Object.entries(seriesByCode)) {
    let profit = 0;
    let dayCount = 0;
    for (const point of series.points) {
      if (point.date.slice(0, 7) !== month || !isProfit(point.dailyProfit)) continue;
      profit += point.dailyProfit;
      dayCount += 1;
    }
    if (dayCount === 0) continue;
    contributions.push({ code, name: nameByCode.get(code) ?? code, profit, dayCount });
  }
  return contributions.sort((left, right) => right.profit - left.profit || left.name.localeCompare(right.name, "zh-CN"));
}

export type PerformanceAssetKey = "csi300" | "nasdaq" | "nasdaqOtc" | "sp500" | "dividend" | "cash" | "tech" | "bond" | "gold";
export type AssetPerformanceBreakdown = Record<PerformanceAssetKey, number>;

export type RegistrationPlatformEntry = {
  id: string;
  platform: string;
  netFlow: number;
  earnings: number;
};

export type RegistrationPlatformBreakdown = Partial<Record<PerformanceAssetKey, RegistrationPlatformEntry[]>>;

export type DailyPerformanceRecord = {
  date: string;
  totalValue: number;
  netFlow: number;
  /** 期初持仓在成本与期初市值之间的差额；计入累计收益，但不进入 TWR 日收益 */
  openingGain?: number;
  assetFlows?: AssetPerformanceBreakdown;
  assetEarnings?: AssetPerformanceBreakdown;
  platformBreakdown?: RegistrationPlatformBreakdown;
  note?: string;
};

export type PerformancePoint = DailyPerformanceRecord & {
  profit: number | null;
  dailyReturn: number | null;
  cumulativeProfit: number;
  cumulativeReturn: number;
  targetCumulativeReturn: number;
};

export type PerformanceSummary = {
  points: PerformancePoint[];
  elapsedDays: number;
  latestProfit: number | null;
  latestDailyReturn: number | null;
  cumulativeProfit: number;
  cumulativeReturn: number;
  targetCumulativeReturn: number;
  annualizedReturn: number | null;
  targetStatus: "empty" | "baseline" | "insufficient" | "on-track" | "behind";
};

const DAY_MS = 86_400_000;
const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;

export function calculatePerformance(
  records: DailyPerformanceRecord[],
  annualTarget = 0.1,
): PerformanceSummary {
  const sorted = [...records].sort((a, b) => a.date.localeCompare(b.date));
  if (!sorted.length) {
    return {
      points: [], elapsedDays: 0, latestProfit: null, latestDailyReturn: null,
      cumulativeProfit: 0, cumulativeReturn: 0, targetCumulativeReturn: 0,
      annualizedReturn: null, targetStatus: "empty",
    };
  }

  let factor = 1;
  let flowsAfterBaseline = 0;
  let openingGainsAfterBaseline = 0;
  const first = sorted[0];
  const firstItemizedProfit = first.assetEarnings
    ? Object.values(first.assetEarnings).reduce((sum, value) => sum + value, 0)
    : null;
  const points: PerformancePoint[] = sorted.map((record, index) => {
    const elapsedDays = Math.max(0, dayNumber(record.date) - dayNumber(first.date));
    const targetCumulativeReturn = Math.pow(1 + annualTarget, elapsedDays / 365) - 1;
    if (index === 0) {
      if (firstItemizedProfit === null) {
        return { ...record, profit: null, dailyReturn: null, cumulativeProfit: 0, cumulativeReturn: 0, targetCumulativeReturn };
      }
      const inferredPreviousTotal = record.totalValue - record.netFlow - firstItemizedProfit;
      // 从零持仓开始时没有收益率基准；容差同时避免货币浮点误差产生异常大的比率。
      const dailyReturn = inferredPreviousTotal > 0.000001 ? firstItemizedProfit / inferredPreviousTotal : null;
      if (dailyReturn !== null) factor = Math.max(0, factor * (1 + dailyReturn));
      return {
        ...record,
        profit: firstItemizedProfit,
        dailyReturn,
        cumulativeProfit: firstItemizedProfit,
        cumulativeReturn: factor - 1,
        targetCumulativeReturn,
      };
    }

    const previous = sorted[index - 1];
    flowsAfterBaseline += record.netFlow;
    openingGainsAfterBaseline += record.openingGain ?? 0;
    const profit = record.totalValue - previous.totalValue - record.netFlow;
    const dailyReturn = previous.totalValue > 0 ? profit / previous.totalValue : null;
    if (dailyReturn !== null) factor = Math.max(0, factor * (1 + dailyReturn));
    const cumulativeProfit = (firstItemizedProfit ?? 0) + record.totalValue - first.totalValue - flowsAfterBaseline + openingGainsAfterBaseline;
    return {
      ...record,
      profit,
      dailyReturn,
      cumulativeProfit,
      cumulativeReturn: factor - 1,
      targetCumulativeReturn,
    };
  });

  const latest = points.at(-1)!;
  const elapsedDays = Math.max(0, dayNumber(latest.date) - dayNumber(first.date));
  const annualizedReturn = elapsedDays >= 30
    ? Math.pow(factor, 365 / elapsedDays) - 1
    : null;
  const targetStatus = points.length === 1 && points[0].profit === null
    ? "baseline"
    : annualizedReturn === null
      ? "insufficient"
      : annualizedReturn >= annualTarget
        ? "on-track"
        : "behind";

  return {
    points,
    elapsedDays,
    latestProfit: latest.profit,
    latestDailyReturn: latest.dailyReturn,
    cumulativeProfit: latest.cumulativeProfit,
    cumulativeReturn: latest.cumulativeReturn,
    targetCumulativeReturn: latest.targetCumulativeReturn,
    annualizedReturn,
    targetStatus,
  };
}


export type AssetPerformancePoint = {
  date: string;
  profit: number;
  cumulativeProfit: number;
  netFlow: number;
};

/**
 * 单资产收益只使用明确登记的分项数据。旧的纯汇总快照不参与推算，
 * 避免把其他资产或账户整体的波动归到当前资产。
 */
export function calculateAssetPerformance(
  records: DailyPerformanceRecord[],
  asset: PerformanceAssetKey,
): AssetPerformancePoint[] {
  let cumulativeProfit = 0;
  return [...records]
    .filter((record) => {
      if (!record.assetEarnings || !Number.isFinite(record.assetEarnings[asset])) return false;
      const flow = record.assetFlows?.[asset];
      // 表单会为未触及的资产写入0；没有收益也没有净出入的日期不构成该资产的登记点。
      return record.assetEarnings[asset] !== 0 || (Number.isFinite(flow) && flow !== 0);
    })
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((record) => {
      const profit = record.assetEarnings![asset];
      cumulativeProfit += profit;
      return {
        date: record.date,
        profit,
        cumulativeProfit,
        netFlow: Number.isFinite(record.assetFlows?.[asset]) ? record.assetFlows![asset] : 0,
      };
    });
}

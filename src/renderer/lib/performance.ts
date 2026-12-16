// 与线上网站 src/lib/performance.ts 保持一致的计算口径
import type { DailyPerformanceRecord, AssetKey } from './types'

export type PerformancePoint = DailyPerformanceRecord & {
  profit: number | null
  dailyReturn: number | null
  cumulativeProfit: number
  cumulativeReturn: number
  targetCumulativeReturn: number
}

export type PerformanceSummary = {
  points: PerformancePoint[]
  elapsedDays: number
  latestProfit: number | null
  latestDailyReturn: number | null
  cumulativeProfit: number
  cumulativeReturn: number
  targetCumulativeReturn: number
  annualizedReturn: number | null
  targetStatus: 'empty' | 'baseline' | 'insufficient' | 'on-track' | 'behind'
}

const DAY_MS = 86_400_000
const dayNumber = (date: string): number => Date.parse(`${date}T00:00:00Z`) / DAY_MS

export function calculatePerformance(records: DailyPerformanceRecord[], annualTarget = 0.1): PerformanceSummary {
  const sorted = [...records].sort((a, b) => a.date.localeCompare(b.date))
  if (!sorted.length) {
    return {
      points: [], elapsedDays: 0, latestProfit: null, latestDailyReturn: null,
      cumulativeProfit: 0, cumulativeReturn: 0, targetCumulativeReturn: 0,
      annualizedReturn: null, targetStatus: 'empty'
    }
  }

  let factor = 1
  let flowsAfterBaseline = 0
  const first = sorted[0]
  const firstItemizedProfit = first.assetEarnings
    ? Object.values(first.assetEarnings).reduce((sum, value) => sum + value, 0)
    : null

  const points: PerformancePoint[] = sorted.map((record, index) => {
    const elapsedDays = Math.max(0, dayNumber(record.date) - dayNumber(first.date))
    const targetCumulativeReturn = Math.pow(1 + annualTarget, elapsedDays / 365) - 1
    if (index === 0) {
      if (firstItemizedProfit === null) {
        return { ...record, profit: null, dailyReturn: null, cumulativeProfit: 0, cumulativeReturn: 0, targetCumulativeReturn }
      }
      const inferredPreviousTotal = record.totalValue - record.netFlow - firstItemizedProfit
      const dailyReturn = inferredPreviousTotal > 0.000001 ? firstItemizedProfit / inferredPreviousTotal : null
      if (dailyReturn !== null) factor = Math.max(0, factor * (1 + dailyReturn))
      return {
        ...record,
        profit: firstItemizedProfit,
        dailyReturn,
        cumulativeProfit: firstItemizedProfit,
        cumulativeReturn: factor - 1,
        targetCumulativeReturn
      }
    }

    const previous = sorted[index - 1]
    flowsAfterBaseline += record.netFlow
    const profit = record.totalValue - previous.totalValue - record.netFlow
    const dailyReturn = previous.totalValue > 0 ? profit / previous.totalValue : null
    if (dailyReturn !== null) factor = Math.max(0, factor * (1 + dailyReturn))
    const cumulativeProfit = (firstItemizedProfit ?? 0) + record.totalValue - first.totalValue - flowsAfterBaseline
    return {
      ...record,
      profit,
      dailyReturn,
      cumulativeProfit,
      cumulativeReturn: factor - 1,
      targetCumulativeReturn
    }
  })

  const latest = points.at(-1)!
  const elapsedDays = Math.max(0, dayNumber(latest.date) - dayNumber(first.date))
  const annualizedReturn = elapsedDays >= 30 ? Math.pow(factor, 365 / elapsedDays) - 1 : null
  const targetStatus = points.length === 1 && points[0].profit === null
    ? 'baseline'
    : annualizedReturn === null
      ? 'insufficient'
      : annualizedReturn >= annualTarget
        ? 'on-track'
        : 'behind'

  return {
    points,
    elapsedDays,
    latestProfit: latest.profit,
    latestDailyReturn: latest.dailyReturn,
    cumulativeProfit: latest.cumulativeProfit,
    cumulativeReturn: latest.cumulativeReturn,
    targetCumulativeReturn: latest.targetCumulativeReturn,
    annualizedReturn,
    targetStatus
  }
}

export function assetLabel(key: AssetKey): string {
  const labels: Record<AssetKey, string> = {
    csi300: '沪深300', nasdaq: '纳指100场内', nasdaqOtc: '纳指100场外', sp500: '标普500',
    dividend: '标普红利低波50', cash: '现金', tech: '其他科技', bond: '债券基金', gold: '黄金'
  }
  return labels[key]
}

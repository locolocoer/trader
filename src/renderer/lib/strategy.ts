// 与线上网站 src/lib/strategy.ts 保持一致的计算口径
import type { ExecutionAssetKey } from './types'

export type ExecutionValues = Record<ExecutionAssetKey, number>
export type ExecutionAsset = { key: ExecutionAssetKey; target: number }

const EXECUTION_KEYS: ExecutionAssetKey[] = ['csi300', 'nasdaq', 'sp500', 'dividend', 'tech', 'bond', 'gold']

export function calculateMonthlyBaseContributions(
  assets: readonly ExecutionAsset[],
  currentHoldings: ExecutionValues,
  monthNetFlows: ExecutionValues,
  surplus: number,
  overweightPauses: Record<ExecutionAssetKey, boolean>
): ExecutionValues {
  const result: ExecutionValues = { csi300: 0, nasdaq: 0, sp500: 0, dividend: 0, tech: 0, bond: 0, gold: 0 }
  const budget = Math.round(Math.max(0, surplus) / 100) * 100
  if (budget <= 0) return result
  const eligible = assets.filter((asset) => !overweightPauses[asset.key])
  if (!eligible.length) return result

  const monthStartHoldings = Object.fromEntries(EXECUTION_KEYS.map((key) => [
    key,
    currentHoldings[key] - monthNetFlows[key]
  ])) as ExecutionValues
  const monthStartTotal = Object.values(monthStartHoldings).reduce((sum, value) => sum + value, 0)
  const postTotal = monthStartTotal + budget
  const gaps = Object.fromEntries(eligible.map((asset) => [
    asset.key,
    Math.max(0, postTotal * asset.target / 100 - monthStartHoldings[asset.key])
  ])) as ExecutionValues
  const gapTotal = eligible.reduce((sum, asset) => sum + gaps[asset.key], 0)
  const eligibleTarget = eligible.reduce((sum, asset) => sum + asset.target, 0)
  const raw = Object.fromEntries(eligible.map((asset) => {
    const value = gapTotal > budget
      ? budget * gaps[asset.key] / gapTotal
      : gaps[asset.key] + (budget - gapTotal) * asset.target / eligibleTarget
    return [asset.key, Math.max(0, value)]
  })) as ExecutionValues
  const units = Object.fromEntries(eligible.map((asset) => [
    asset.key,
    Math.floor(raw[asset.key] / 100)
  ])) as ExecutionValues
  let remainingUnits = budget / 100 - eligible.reduce((sum, asset) => sum + units[asset.key], 0)
  const roundingOrder = [...eligible].sort((a, b) => (raw[b.key] / 100 % 1) - (raw[a.key] / 100 % 1))
  let index = 0
  while (remainingUnits > 0 && roundingOrder.length) {
    units[roundingOrder[index % roundingOrder.length].key] += 1
    remainingUnits -= 1
    index += 1
  }
  eligible.forEach((asset) => { result[asset.key] = units[asset.key] * 100 })
  return result
}

export function subtractMonthlyNetFlows(
  baseContributions: ExecutionValues,
  monthNetFlows: ExecutionValues,
  multipliers: ExecutionValues = { csi300: 1, nasdaq: 1, sp500: 1, dividend: 1, tech: 1, bond: 1, gold: 1 },
  riskPauses?: Record<ExecutionAssetKey, boolean>
): ExecutionValues {
  const roundCents = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100
  return Object.fromEntries(EXECUTION_KEYS.map((key) => {
    const adjustedMonthlyAmount = riskPauses?.[key]
      ? 0
      : Math.round(baseContributions[key] * multipliers[key] / 100) * 100
    return [key, roundCents(Math.max(0, adjustedMonthlyAmount - monthNetFlows[key]))]
  })) as ExecutionValues
}

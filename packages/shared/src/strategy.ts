export type ValuationInput = { pe: number; percentile: number; date: string; sampleSize: number; lookback: string; earningsYield?: number; bondYield?: number | null; equityRiskPremium?: number | null; source: string; proxy?: string };
export type ValuationAdjustment = { multiplier: number; level: string; reason: string };

export function valuationMultiplier(asset: "csi300" | "tech", valuation?: ValuationInput): ValuationAdjustment {
  if (!valuation) return { multiplier: 1, level: "估值暂缺", reason: "估值不可用时维持基础金额，不自动加仓" };
  const percentile = valuation.percentile;
  let multiplier = percentile <= 10 ? (asset === "csi300" ? 1.5 : 1.25)
    : percentile <= 20 ? (asset === "csi300" ? 1.25 : 1.1)
      : percentile >= 90 ? (asset === "csi300" ? 0.25 : 0.5)
        : percentile >= 75 ? (asset === "csi300" ? 0.5 : 0.75) : 1;
  let reason = `PE-TTM ${valuation.pe.toFixed(2)}倍，${valuation.lookback}分位${percentile.toFixed(1)}%`;
  if (asset === "csi300" && valuation.equityRiskPremium !== null && valuation.equityRiskPremium !== undefined) {
    const erp = valuation.equityRiskPremium;
    if (erp >= 7 && percentile <= 20) multiplier = Math.max(multiplier, 1.5);
    else if (erp >= 6 && percentile <= 40) multiplier = Math.max(multiplier, 1.25);
    if (erp < 4) multiplier = Math.min(multiplier, 0.5);
    if (erp < 3) multiplier = Math.min(multiplier, 0.25);
    reason += `；股债收益差${erp.toFixed(2)}%`;
  }
  const level = multiplier > 1 ? (percentile <= 20 ? "低估增投" : "性价比增投") : multiplier < 1 ? (multiplier <= 0.5 ? "高位少投" : "偏高减投") : "正常定投";
  return { multiplier, level, reason };
}

export type ExecutionAssetKey = "csi300" | "nasdaq" | "sp500" | "dividend" | "tech" | "bond" | "gold";
export type ExecutionValues = Record<ExecutionAssetKey, number>;
export type ExecutionAsset = { key: ExecutionAssetKey; target: number };

const EXECUTION_KEYS: ExecutionAssetKey[] = ["csi300", "nasdaq", "sp500", "dividend", "tech", "bond", "gold"];
const UNIT_MULTIPLIERS: ExecutionValues = { csi300: 1, nasdaq: 1, sp500: 1, dividend: 1, tech: 1, bond: 1, gold: 1 };
const roundCents = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * Build the original monthly allocation from month-start holdings. Subtracting
 * month net flows from the current holdings keeps this baseline unchanged when
 * a new registration arrives, so the flow is deducted exactly once below.
 */
export function calculateMonthlyBaseContributions(
  assets: readonly ExecutionAsset[],
  currentHoldings: ExecutionValues,
  monthNetFlows: ExecutionValues,
  surplus: number,
  overweightPauses: Record<ExecutionAssetKey, boolean>,
): ExecutionValues {
  const result: ExecutionValues = { csi300: 0, nasdaq: 0, sp500: 0, dividend: 0, tech: 0, bond: 0, gold: 0 };
  const budget = Math.round(Math.max(0, surplus) / 100) * 100;
  if (budget <= 0) return result;
  const eligible = assets.filter((asset) => !overweightPauses[asset.key]);
  if (!eligible.length) return result;

  const monthStartHoldings = Object.fromEntries(EXECUTION_KEYS.map((key) => [
    key,
    currentHoldings[key] - monthNetFlows[key],
  ])) as ExecutionValues;
  const monthStartTotal = Object.values(monthStartHoldings).reduce((sum, value) => sum + value, 0);
  const postTotal = monthStartTotal + budget;
  const gaps = Object.fromEntries(eligible.map((asset) => [
    asset.key,
    Math.max(0, postTotal * asset.target / 100 - monthStartHoldings[asset.key]),
  ])) as ExecutionValues;
  const gapTotal = eligible.reduce((sum, asset) => sum + gaps[asset.key], 0);
  const eligibleTarget = eligible.reduce((sum, asset) => sum + asset.target, 0);
  const raw = Object.fromEntries(eligible.map((asset) => {
    const value = gapTotal > budget
      ? budget * gaps[asset.key] / gapTotal
      : gaps[asset.key] + (budget - gapTotal) * asset.target / eligibleTarget;
    return [asset.key, Math.max(0, value)];
  })) as ExecutionValues;
  const units = Object.fromEntries(eligible.map((asset) => [
    asset.key,
    Math.floor(raw[asset.key] / 100),
  ])) as ExecutionValues;
  let remainingUnits = budget / 100 - eligible.reduce((sum, asset) => sum + units[asset.key], 0);
  const roundingOrder = [...eligible].sort((a, b) => (raw[b.key] / 100 % 1) - (raw[a.key] / 100 % 1));
  let index = 0;
  while (remainingUnits > 0 && roundingOrder.length) {
    units[roundingOrder[index % roundingOrder.length].key] += 1;
    remainingUnits -= 1;
    index += 1;
  }
  eligible.forEach((asset) => { result[asset.key] = units[asset.key] * 100; });
  return result;
}

/** Deduct each asset's registered net flow after its monthly adjustment. */
export function subtractMonthlyNetFlows(
  baseContributions: ExecutionValues,
  monthNetFlows: ExecutionValues,
  multipliers: ExecutionValues = UNIT_MULTIPLIERS,
  riskPauses?: Record<ExecutionAssetKey, boolean>,
): ExecutionValues {
  return Object.fromEntries(EXECUTION_KEYS.map((key) => {
    const adjustedMonthlyAmount = riskPauses?.[key]
      ? 0
      : Math.round(baseContributions[key] * multipliers[key] / 100) * 100;
    return [key, roundCents(Math.max(0, adjustedMonthlyAmount - monthNetFlows[key]))];
  })) as ExecutionValues;
}

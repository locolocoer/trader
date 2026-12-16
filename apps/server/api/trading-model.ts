export const ASSISTANT_ASSET_KEYS = ["csi300", "nasdaq", "tech", "bond", "gold"] as const;
export type AssistantAssetKey = typeof ASSISTANT_ASSET_KEYS[number];
export type PricePoint = { date: string; value: number };
export type QuantAction = "add" | "hold" | "reduce";

export type QuantForecast = {
  key: AssistantAssetKey;
  name: string;
  proxy: string;
  source: string;
  asOf: string;
  horizonDays: 20;
  sampleSize: number;
  probabilityUp: number;
  medianReturn: number;
  lowerReturn: number;
  upperReturn: number;
  annualizedVolatility: number;
  momentum20: number;
  momentum60: number;
  drawdown: number;
  hitRate: number | null;
  hitRateSamples: number;
  action: QuantAction;
};

type Features = {
  momentum20: number;
  momentum60: number;
  volatility20: number;
  ma20Deviation: number;
  ma60Deviation: number;
};

const FEATURE_KEYS: (keyof Features)[] = ["momentum20", "momentum60", "volatility20", "ma20Deviation", "ma60Deviation"];
const HORIZON = 20;
const MIN_INDEX = 60;

function cleanHistory(history: PricePoint[]) {
  const points = new Map<string, PricePoint>();
  history.forEach((point) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(point.date) || !Number.isFinite(point.value) || point.value <= 0) return;
    points.set(point.date, { date: point.date, value: point.value });
  });
  return [...points.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-1800);
}

function mean(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function featureAt(values: number[], index: number): Features {
  const price = values[index];
  const returns = values.slice(index - 20, index + 1).slice(1).map((value, offset) => Math.log(value / values[index - 20 + offset]));
  const averageReturn = mean(returns);
  const volatility20 = Math.sqrt(mean(returns.map((value) => (value - averageReturn) ** 2)) * 252);
  const ma20 = mean(values.slice(index - 19, index + 1));
  const ma60 = mean(values.slice(index - 59, index + 1));
  return {
    momentum20: price / values[index - 20] - 1,
    momentum60: price / values[index - 60] - 1,
    volatility20,
    ma20Deviation: price / ma20 - 1,
    ma60Deviation: price / ma60 - 1,
  };
}

function weightedQuantile(entries: { value: number; weight: number }[], quantile: number) {
  const sorted = [...entries].sort((a, b) => a.value - b.value);
  const totalWeight = sorted.reduce((sum, entry) => sum + entry.weight, 0);
  const target = totalWeight * quantile;
  let cumulative = 0;
  for (const entry of sorted) {
    cumulative += entry.weight;
    if (cumulative >= target) return entry.value;
  }
  return sorted.at(-1)?.value ?? 0;
}

function nearestSamples(
  values: number[],
  features: (Features | null)[],
  targetIndex: number,
  candidateEnd: number,
) {
  const target = features[targetIndex];
  if (!target) return [];
  const candidates: { index: number; feature: Features; forwardReturn: number }[] = [];
  for (let index = MIN_INDEX; index <= candidateEnd; index += 1) {
    const feature = features[index];
    if (!feature) continue;
    candidates.push({ index, feature, forwardReturn: values[index + HORIZON] / values[index] - 1 });
  }
  if (candidates.length < 60) return [];
  const scales = Object.fromEntries(FEATURE_KEYS.map((key) => {
    const average = mean(candidates.map((candidate) => candidate.feature[key]));
    const deviation = Math.sqrt(mean(candidates.map((candidate) => (candidate.feature[key] - average) ** 2)));
    return [key, Math.max(deviation, 0.0001)];
  })) as Record<keyof Features, number>;
  const count = Math.min(24, Math.max(10, Math.round(Math.sqrt(candidates.length))));
  return candidates.map((candidate) => {
    const distance = Math.sqrt(FEATURE_KEYS.reduce((sum, key) => {
      const difference = (target[key] - candidate.feature[key]) / scales[key];
      return sum + difference * difference;
    }, 0) / FEATURE_KEYS.length);
    return { ...candidate, distance, weight: 1 / (distance + 0.2) };
  }).sort((a, b) => a.distance - b.distance).slice(0, count);
}

export function buildQuantForecast(
  key: AssistantAssetKey,
  name: string,
  proxy: string,
  source: string,
  inputHistory: PricePoint[],
): QuantForecast {
  const history = cleanHistory(inputHistory);
  if (history.length < 180) throw new Error(`${name}有效历史不足180个交易日`);
  const values = history.map((point) => point.value);
  const features = values.map((_, index) => index >= MIN_INDEX ? featureAt(values, index) : null);
  const latestIndex = values.length - 1;
  const currentNeighbors = nearestSamples(values, features, latestIndex, latestIndex - HORIZON);
  if (!currentNeighbors.length) throw new Error(`${name}相似历史样本不足`);

  const weightedReturns = currentNeighbors.map((sample) => ({ value: sample.forwardReturn, weight: sample.weight }));
  const totalWeight = currentNeighbors.reduce((sum, sample) => sum + sample.weight, 0);
  const probabilityUp = currentNeighbors.filter((sample) => sample.forwardReturn > 0).reduce((sum, sample) => sum + sample.weight, 0) / totalWeight;
  const medianReturn = weightedQuantile(weightedReturns, 0.5);
  const lowerReturn = weightedQuantile(weightedReturns, 0.2);
  const upperReturn = weightedQuantile(weightedReturns, 0.8);

  let hits = 0;
  let hitRateSamples = 0;
  const evaluationStart = Math.max(220, latestIndex - 140);
  for (let index = evaluationStart; index <= latestIndex - HORIZON; index += 2) {
    const neighbors = nearestSamples(values, features, index, index - HORIZON);
    if (!neighbors.length) continue;
    const weight = neighbors.reduce((sum, sample) => sum + sample.weight, 0);
    const upProbability = neighbors.filter((sample) => sample.forwardReturn > 0).reduce((sum, sample) => sum + sample.weight, 0) / weight;
    const actualReturn = values[index + HORIZON] / values[index] - 1;
    if ((upProbability >= 0.5 && actualReturn > 0) || (upProbability < 0.5 && actualReturn <= 0)) hits += 1;
    hitRateSamples += 1;
  }
  const hitRate = hitRateSamples >= 10 ? hits / hitRateSamples : null;
  const latestFeatures = features[latestIndex]!;
  const yearHigh = Math.max(...values.slice(-252));
  const action: QuantAction = hitRate !== null && hitRate < 0.45
    ? "hold"
    : probabilityUp >= 0.58 && medianReturn > 0.005
      ? "add"
      : probabilityUp <= 0.45 && medianReturn < 0 ? "reduce" : "hold";

  return {
    key,
    name,
    proxy,
    source,
    asOf: history.at(-1)!.date,
    horizonDays: HORIZON,
    sampleSize: currentNeighbors.length,
    probabilityUp,
    medianReturn,
    lowerReturn,
    upperReturn,
    annualizedVolatility: latestFeatures.volatility20,
    momentum20: latestFeatures.momentum20,
    momentum60: latestFeatures.momentum60,
    drawdown: 1 - values.at(-1)! / yearHigh,
    hitRate,
    hitRateSamples,
    action,
  };
}

export type PricePoint = { date: string; value: number };

export type IndicatorPoint = PricePoint & {
  ma20: number | null;
  ma50: number | null;
  ma200: number | null;
  rsi14: number | null;
  dif: number | null;
  dea: number | null;
  macd: number | null;
};

function ema(values: number[], period: number): number[] {
  const alpha = 2 / (period + 1);
  const result: number[] = [];
  values.forEach((value, index) => result.push(index === 0 ? value : alpha * value + (1 - alpha) * result[index - 1]));
  return result;
}

export function calculateIndicators(history: PricePoint[]): IndicatorPoint[] {
  const values = history.map((point) => point.value);
  const ema12 = ema(values, 12);
  const ema26 = ema(values, 26);
  const dif = values.map((_, index) => ema12[index] - ema26[index]);
  const dea = ema(dif, 9);
  let averageGain = 0;
  let averageLoss = 0;
  return history.map((point, index) => {
    const sma = (period: number): number | null => (index + 1 >= period
      ? values.slice(index + 1 - period, index + 1).reduce((sum, value) => sum + value, 0) / period
      : null);
    let rsi14: number | null = null;
    if (index > 0 && index <= 14) {
      const change = values[index] - values[index - 1];
      averageGain += Math.max(0, change) / 14;
      averageLoss += Math.max(0, -change) / 14;
      if (index === 14) rsi14 = averageLoss === 0 ? 100 : 100 - 100 / (1 + averageGain / averageLoss);
    } else if (index > 14) {
      const change = values[index] - values[index - 1];
      averageGain = (averageGain * 13 + Math.max(0, change)) / 14;
      averageLoss = (averageLoss * 13 + Math.max(0, -change)) / 14;
      rsi14 = averageLoss === 0 ? 100 : 100 - 100 / (1 + averageGain / averageLoss);
    }
    return {
      ...point,
      ma20: sma(20),
      ma50: sma(50),
      ma200: sma(200),
      rsi14,
      dif: dif[index],
      dea: dea[index],
      macd: 2 * (dif[index] - dea[index]),
    };
  });
}

export function explainIndicators(points: IndicatorPoint[]): { trend: string; rsi: string; momentum: string } {
  const latest = points.at(-1);
  if (!latest) return { trend: "数据不足", rsi: "数据不足", momentum: "数据不足" };
  const trend = latest.ma20 !== null && latest.ma50 !== null
    ? latest.value > latest.ma20 && latest.ma20 > latest.ma50
      ? "短期偏强"
      : latest.value < latest.ma20 && latest.ma20 < latest.ma50
        ? "短期偏弱"
        : "短期震荡"
    : "均线数据不足";
  const rsi = latest.rsi14 === null
    ? "RSI 数据不足"
    : latest.rsi14 >= 70
      ? "偏热，留意回撤"
      : latest.rsi14 <= 30
        ? "偏冷，可能超跌"
        : "RSI 处于中性区";
  const momentum = latest.dif === null || latest.dea === null
    ? "MACD 数据不足"
    : latest.dif > latest.dea
      ? "短期动能偏强"
      : "短期动能偏弱";
  return { trend, rsi, momentum };
}

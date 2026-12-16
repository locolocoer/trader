import {
  QUANT_ASSETS,
  type LegacyQuantPaperState,
  type QuantAssetCode,
  type QuantHistory,
  type QuantNavPoint,
  type QuantPaperState,
  type QuantTrackId,
  type QuantValues,
} from "@trader/shared/contracts/quant-paper";

export const QUANT_INIT_CASH = 500_000 as const;
export const QUANT_VOL_LOOKBACK = 40;
export const QUANT_TARGET_VOL = 0.10;
export const QUANT_DAILY_AMOUNT = 476 as const;
export const QUANT_FEE = 0.0003;
export const QUANT_SLIPPAGE = 0.0005;

const CODES = QUANT_ASSETS.map((asset) => asset.code);
const TRACKS = [
  { id: "aShare" as const, model: "m11_valuation" as const, codes: ["510300", "510050", "510500", "159915"] as QuantAssetCode[] },
  { id: "us" as const, model: "m02b_donchian_chandelier" as const, codes: ["513100", "513500"] as QuantAssetCode[] },
];
const zeroValues = (): QuantValues => Object.fromEntries(CODES.map((code) => [code, 0])) as QuantValues;

function shanghaiParts(now: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  return Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, Number(part.value)]));
}

export function shanghaiDay(now = new Date()) {
  const part = shanghaiParts(now);
  return `${part.year}-${String(part.month).padStart(2, "0")}-${String(part.day).padStart(2, "0")}`;
}

export function isCompletedQuantDay(date: string, now = new Date()) {
  const today = shanghaiDay(now);
  if (date < today) return true;
  if (date > today) return false;
  const part = shanghaiParts(now);
  return part.hour * 60 + part.minute >= 15 * 60 + 15;
}

function addCalendarDays(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function addThreeMonths(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month + 2, day)).toISOString().slice(0, 10);
}

/** 旧版账户构造器仅用于归档记录与旧模型回归测试。 */
export function createQuantPaperState(now = new Date()): LegacyQuantPaperState {
  const initDate = shanghaiDay(now);
  const timestamp = now.toISOString();
  return {
    schemaVersion: 1,
    strategyId: "m08_risk_parity",
    initCash: QUANT_INIT_CASH,
    initDate,
    endDate: addCalendarDays(addThreeMonths(initDate), -1),
    cash: QUANT_INIT_CASH,
    positions: zeroValues(),
    costBasis: zeroValues(),
    lastDate: null,
    lastRebalance: null,
    nav: QUANT_INIT_CASH,
    nDays: 0,
    navHistory: [],
    trades: [],
    status: "active",
    createdAt: timestamp,
    updatedAt: timestamp,
    dataSource: "",
  };
}

export function createDualQuantPaperState(now = new Date(), legacyArchive?: LegacyQuantPaperState): QuantPaperState {
  const initDate = shanghaiDay(now);
  const timestamp = now.toISOString();
  const tracks = Object.fromEntries(TRACKS.map((track) => [track.id, {
    id: track.id,
    model: track.model,
    cash: 0,
    invested: 0,
    nav: 0,
    dailyPnl: 0,
    positions: zeroValues(),
    costBasis: zeroValues(),
  }])) as QuantPaperState["tracks"];
  return {
    schemaVersion: 2,
    strategyId: "dual_daily",
    initDate,
    endDate: addThreeMonths(initDate),
    dailyAmount: QUANT_DAILY_AMOUNT,
    totalInjected: 0,
    cash: 0,
    positions: zeroValues(),
    costBasis: zeroValues(),
    tracks,
    lastDate: null,
    lastRebalance: null,
    nav: 0,
    nDays: 0,
    navHistory: [],
    trades: [],
    status: "active",
    createdAt: timestamp,
    updatedAt: timestamp,
    dataSource: "",
    ...(legacyArchive ? { legacyArchive } : {}),
  };
}

function sampleMean(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function sampleStd(values: number[]) {
  if (values.length < 2) return Number.NaN;
  const mean = sampleMean(values);
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1));
}

function sampleCov(left: number[], right: number[]) {
  const leftMean = sampleMean(left);
  const rightMean = sampleMean(right);
  return left.reduce((sum, value, index) => sum + (value - leftMean) * (right[index] - rightMean), 0) / (left.length - 1);
}

/** 旧版 m08_risk_parity 的忠实移植，保留用于归档与回归校验。 */
export function buildRiskParityWeights(
  history: Pick<QuantHistory, "dates" | "close">,
  volLb = QUANT_VOL_LOOKBACK,
  targetVol = QUANT_TARGET_VOL,
): QuantValues[] {
  const { dates, close } = history;
  const n = dates.length;
  // 夹具是 6 只、线上是 7 只：以历史里真正有价格的资产为准，整列缺失的排除
  const declaredCodes = Object.keys(close[0] ?? {}) as QuantAssetCode[];
  const presentCodes = declaredCodes.filter((code) => close.every((row) => Number.isFinite(row[code])));
  const codes = presentCodes.length ? presentCodes : declaredCodes;
  const width = codes.length;
  const returns: number[][] = Array.from({ length: n }, () => Array(width).fill(Number.NaN));
  for (let t = 1; t < n; t += 1) {
    for (let a = 0; a < width; a += 1) returns[t][a] = close[t][codes[a]] / close[t - 1][codes[a]] - 1;
  }
  const raw = Array.from({ length: n }, () => Array(width).fill(0));
  const portVol = Array(n).fill(Number.NaN);
  for (let t = 0; t < n; t += 1) {
    if (t < volLb) continue;
    const window = returns.slice(t - volLb + 1, t + 1);
    const columns = codes.map((_, a) => window.map((row) => row[a]));
    if (columns.some((column) => column.some((value) => !Number.isFinite(value)))) continue;
    const vols = columns.map((column) => sampleStd(column) * Math.sqrt(252));
    const inv = vols.map((vol) => vol > 0 && Number.isFinite(vol) ? 1 / vol : 0);
    const invSum = inv.reduce((sum, value) => sum + value, 0);
    if (invSum <= 0) continue;
    for (let a = 0; a < width; a += 1) raw[t][a] = inv[a] / invSum;
    let variance = 0;
    for (let i = 0; i < width; i += 1) {
      for (let j = 0; j < width; j += 1) variance += raw[t][i] * raw[t][j] * sampleCov(columns[i], columns[j]);
    }
    portVol[t] = Math.sqrt(Math.max(variance, 0)) * Math.sqrt(252);
  }
  const scaled = Array.from({ length: n }, () => Array(width).fill(0));
  let lastPortVol = Number.NaN;
  for (let t = 0; t < n; t += 1) {
    if (Number.isFinite(portVol[t])) lastPortVol = portVol[t];
    const leverage = Number.isFinite(lastPortVol) && lastPortVol > 0 ? Math.min(1, targetVol / lastPortVol) : 1;
    for (let a = 0; a < width; a += 1) scaled[t][a] = raw[t][a] * leverage;
  }
  const output = Array.from({ length: n }, () => zeroValues());
  let latestMonthTarget = Array(width).fill(0);
  for (let t = 0; t < n; t += 1) {
    if (t > 0) for (let a = 0; a < width; a += 1) output[t][codes[a]] = latestMonthTarget[a];
    const isMonthMarker = t === n - 1 || dates[t].slice(0, 7) !== dates[t + 1].slice(0, 7);
    if (isMonthMarker) latestMonthTarget = scaled[t];
  }
  return output;
}

export function isLastWeekdayOfMonth(date: string) {
  let cursor = addCalendarDays(date, 1);
  while (cursor.slice(0, 7) === date.slice(0, 7)) {
    const weekday = new Date(`${cursor}T00:00:00Z`).getUTCDay();
    if (weekday >= 1 && weekday <= 5) return false;
    cursor = addCalendarDays(cursor, 1);
  }
  return true;
}

export function isQuantRebalanceDay(dates: string[], index: number) {
  const date = dates[index];
  for (let later = index + 1; later < dates.length; later += 1) {
    if (dates[later].slice(0, 7) === date.slice(0, 7)) return false;
    return true;
  }
  return isLastWeekdayOfMonth(date);
}

function cloneState<T>(state: T): T {
  return JSON.parse(JSON.stringify(state)) as T;
}

/** 旧版月末账户推进器，不再用于新账户，仅保证历史归档可验证。 */
export function advanceQuantPaper(
  original: LegacyQuantPaperState,
  history: Pick<QuantHistory, "dates" | "close" | "source">,
  now = new Date(),
): { state: LegacyQuantPaperState; processed: number } {
  const state = cloneState(original);
  state.status = shanghaiDay(now) > state.endDate ? "completed" : "active";
  state.dataSource = history.source;
  const eligible = history.dates
    .map((date, index) => ({ date, index }))
    .filter(({ date }) => date <= state.endDate && isCompletedQuantDay(date, now));
  let pending: number[];
  if (state.lastDate) {
    pending = eligible.filter(({ date }) => date > state.lastDate!).map(({ index }) => index);
  } else {
    const baseline = eligible.filter(({ date }) => date <= state.initDate).at(-1);
    pending = baseline ? [baseline.index] : [];
  }
  if (!pending.length) return { state, processed: 0 };
  const weights = buildRiskParityWeights(history);
  let peak = state.navHistory.reduce<number>((max, point) => Math.max(max, point.nav), QUANT_INIT_CASH);
  for (const index of pending) {
    const date = history.dates[index];
    const prices = history.close[index];
    const previousNav = state.nav;
    const oldPositions = { ...state.positions };
    // 缺失价格的资产按 0 计值、按 1 折算份额，避免 NaN 污染整条净值
    const priceOf = (code: QuantAssetCode) => { const value = prices[code]; return Number.isFinite(value) && value > 0 ? value : 0; };
    const quantityPrice = (code: QuantAssetCode) => priceOf(code) || 1;
    const oldValues = Object.fromEntries(CODES.map((code) => [code, oldPositions[code] * priceOf(code)])) as QuantValues;
    let totalEquity = state.cash + CODES.reduce((sum, code) => sum + oldValues[code], 0);
    let marketValues = oldValues;
    let costTotal = 0;
    const rebalanced = isQuantRebalanceDay(history.dates, index);
    if (rebalanced) {
      const target = weights[index];
      const preCostTargets = Object.fromEntries(CODES.map((code) => [code, target[code] * totalEquity])) as QuantValues;
      const modelTurnover = CODES.reduce((sum, code) => sum + Math.abs(preCostTargets[code] - oldValues[code]), 0);
      costTotal = modelTurnover * (QUANT_FEE + QUANT_SLIPPAGE);
      const afterCost = totalEquity - costTotal;
      const newValues = Object.fromEntries(CODES.map((code) => [code, target[code] * afterCost])) as QuantValues;
      const actualTurnover = CODES.reduce((sum, code) => sum + Math.abs(newValues[code] - oldValues[code]), 0);
      for (const code of CODES) {
        const oldQuantity = oldPositions[code];
        const newQuantity = newValues[code] / quantityPrice(code);
        const deltaQuantity = newQuantity - oldQuantity;
        if (Math.abs(deltaQuantity) < 1e-10) continue;
        const amount = Math.abs(newValues[code] - oldValues[code]);
        const allocatedCost = actualTurnover > 0 ? costTotal * amount / actualTurnover : 0;
        if (deltaQuantity > 0) state.costBasis[code] += amount + allocatedCost;
        else state.costBasis[code] = newQuantity > 0 && oldQuantity > 0 ? state.costBasis[code] * newQuantity / oldQuantity : 0;
        state.trades.push({
          id: `${date}-${code}-${state.trades.length + 1}`,
          date,
          code,
          side: deltaQuantity > 0 ? "buy" : "sell",
          quantity: Math.abs(deltaQuantity),
          price: quantityPrice(code),
          amount,
          cost: allocatedCost,
          targetWeight: target[code],
        });
      }
      state.positions = Object.fromEntries(CODES.map((code) => [code, newValues[code] / quantityPrice(code)])) as QuantValues;
      state.cash = afterCost - CODES.reduce((sum, code) => sum + newValues[code], 0);
      marketValues = newValues;
      totalEquity = afterCost;
      state.lastRebalance = date;
    }
    peak = Math.max(peak, totalEquity);
    const marketValue = CODES.reduce((sum, code) => sum + marketValues[code], 0);
    state.navHistory.push({
      date,
      nav: totalEquity,
      cash: state.cash,
      marketValue,
      dailyPnl: totalEquity - previousNav,
      dailyReturn: previousNav > 0 ? totalEquity / previousNav - 1 : 0,
      drawdown: peak > 0 ? totalEquity / peak - 1 : 0,
      rebalanced,
      cost: costTotal,
      positions: marketValues,
    });
    state.lastDate = date;
    state.nav = totalEquity;
    state.nDays += 1;
  }
  state.updatedAt = now.toISOString();
  return { state, processed: pending.length };
}

/** m11：756日价格分位，30%以下买入、70%以上卖出，中间延续状态，整体滞后一日。 */
export function buildValuationWeights(
  history: Pick<QuantHistory, "dates" | "close">,
  codes: QuantAssetCode[] = TRACKS[0].codes,
  window = 756,
  buyPct = 0.30,
  sellPct = 0.70,
): QuantValues[] {
  if (buyPct >= sellPct) throw new Error("buyPct 必须小于 sellPct");
  const output = Array.from({ length: history.dates.length }, () => zeroValues());
  const holding = Object.fromEntries(codes.map((code) => [code, false])) as Record<QuantAssetCode, boolean>;
  let previous = zeroValues();
  const minPeriods = Math.floor(window / 2);
  for (let t = 0; t < history.dates.length; t += 1) {
    if (t > 0) output[t] = previous;
    const selected: QuantAssetCode[] = [];
    for (const code of codes) {
      let percentile = Number.NaN;
      if (t >= minPeriods - 1) {
        const start = Math.max(0, t - window + 1);
        const current = history.close[t][code];
        let less = 0;
        let equal = 0;
        for (let i = start; i <= t; i += 1) {
          const value = history.close[i][code];
          if (value < current) less += 1;
          else if (value === current) equal += 1;
        }
        percentile = (less + (equal + 1) / 2) / (t - start + 1);
      }
      if (!Number.isFinite(percentile)) {
        if (holding[code]) selected.push(code);
      } else if (holding[code]) {
        if (percentile > sellPct) holding[code] = false;
        else selected.push(code);
      } else if (percentile < buyPct) {
        holding[code] = true;
        selected.push(code);
      }
    }
    previous = zeroValues();
    if (selected.length) for (const code of selected) previous[code] = 1 / selected.length;
  }
  return output;
}

/** m02b：80日突破、30日下轨、14日ATR、3倍吊灯止损与5日冷却，整体滞后一日。 */
export function buildDonchianChandelierWeights(
  history: Pick<QuantHistory, "dates" | "close" | "high" | "low">,
  codes: QuantAssetCode[] = TRACKS[1].codes,
  entry = 80,
  exit = 30,
  atrN = 14,
  risk = 0.01,
  atrStop = 2,
  chandelier = 3,
  cooldown = 5,
): QuantValues[] {
  const n = history.dates.length;
  const raw = Array.from({ length: n }, () => zeroValues());
  const holding = Object.fromEntries(codes.map((code) => [code, false])) as Record<QuantAssetCode, boolean>;
  const peak = Object.fromEntries(codes.map((code) => [code, Number.NaN])) as QuantValues;
  const cool = Object.fromEntries(codes.map((code) => [code, 0])) as QuantValues;
  const previousUnit = zeroValues();
  for (let t = 1; t < n; t += 1) {
    let rowTotal = 0;
    for (const code of codes) {
      if (cool[code] > 0) cool[code] -= 1;
      const price = history.close[t][code];
      let atr = Number.NaN;
      // TR首行因缺少前收盘而为NaN；与pandas rolling(14)一致，首个有效ATR在t=14。
      if (t >= atrN) {
        const trueRanges: number[] = [];
        for (let i = t - atrN + 1; i <= t; i += 1) {
          const previousClose = history.close[i - 1][code];
          trueRanges.push(Math.max(
            history.high[i][code] - history.low[i][code],
            Math.abs(history.high[i][code] - previousClose),
            Math.abs(history.low[i][code] - previousClose),
          ));
        }
        atr = sampleMean(trueRanges);
      }
      if (!Number.isFinite(price) || !Number.isFinite(atr) || atr <= 0) {
        raw[t][code] = holding[code] ? previousUnit[code] : 0;
        rowTotal += raw[t][code];
        continue;
      }
      if (holding[code]) {
        peak[code] = Number.isFinite(peak[code]) ? Math.max(peak[code], history.high[t][code]) : history.high[t][code];
        const chandelierLine = peak[code] - chandelier * atr;
        let lower = Number.NaN;
        if (t >= exit) {
          lower = Math.min(...history.low.slice(t - exit, t).map((row) => row[code]));
        }
        const hitChannel = Number.isFinite(lower) && price < lower;
        const hitStop = price < chandelierLine;
        if (hitChannel || hitStop) {
          holding[code] = false;
          peak[code] = Number.NaN;
          cool[code] = cooldown;
          previousUnit[code] = 0;
          raw[t][code] = 0;
        } else {
          previousUnit[code] = Math.min(risk * price / (atr * atrStop), 1);
          raw[t][code] = previousUnit[code];
        }
      } else {
        let upper = Number.NaN;
        if (t >= entry) upper = Math.max(...history.high.slice(t - entry, t).map((row) => row[code]));
        if (cool[code] === 0 && Number.isFinite(upper) && price > upper) {
          holding[code] = true;
          peak[code] = history.high[t][code];
          previousUnit[code] = Math.min(risk * price / (atr * atrStop), 1);
          raw[t][code] = previousUnit[code];
        } else {
          previousUnit[code] = 0;
          raw[t][code] = 0;
        }
      }
      rowTotal += raw[t][code];
    }
    if (rowTotal > 1) for (const code of codes) raw[t][code] /= rowTotal;
  }
  return raw.map((_, index) => index > 0 ? raw[index - 1] : zeroValues());
}

export function buildDualQuantWeights(history: QuantHistory): Record<QuantTrackId, QuantValues[]> {
  return {
    aShare: buildValuationWeights(history),
    us: buildDonchianChandelierWeights(history),
  };
}

function syncDualAggregates(state: QuantPaperState) {
  state.cash = TRACKS.reduce((sum, track) => sum + state.tracks[track.id].cash, 0);
  for (const code of CODES) {
    state.positions[code] = TRACKS.reduce((sum, track) => sum + state.tracks[track.id].positions[code], 0);
    state.costBasis[code] = TRACKS.reduce((sum, track) => sum + state.tracks[track.id].costBasis[code], 0);
  }
}

/** 新版双轨日度定投账户：每交易日分别注入238元，轨内偏离超过1%才调仓。 */
export function advanceDualQuantPaper(
  original: QuantPaperState,
  history: QuantHistory,
  now = new Date(),
): { state: QuantPaperState; processed: number } {
  const state = cloneState(original);
  state.status = shanghaiDay(now) > state.endDate ? "completed" : "active";
  state.dataSource = history.source;
  const eligible = history.dates
    .map((date, index) => ({ date, index }))
    .filter(({ date }) => date <= state.endDate && isCompletedQuantDay(date, now));
  let pending: number[];
  if (state.lastDate) {
    pending = eligible.filter(({ date }) => date > state.lastDate!).map(({ index }) => index);
  } else {
    const baseline = eligible.filter(({ date }) => date <= state.initDate).at(-1);
    pending = baseline ? [baseline.index] : [];
  }
  if (!pending.length) return { state, processed: 0 };

  const weights = buildDualQuantWeights(history);
  let peakUnit = state.navHistory.reduce<number>((max, point) => Math.max(max, point.unitNav), 1);
  for (const index of pending) {
    const date = history.dates[index];
    const prices = history.close[index];
    const previousNav = state.nav;
    const previousUnit = state.navHistory.at(-1)?.unitNav ?? 1;
    const marketValues = zeroValues();
    const trackNav = { aShare: 0, us: 0 };
    let dayCost = 0;
    let dayRebalanced = false;

    for (const track of TRACKS) {
      const tr = state.tracks[track.id];
      const previousTrackNav = tr.nav;
      const injection = state.dailyAmount / 2;
      const oldPositions = { ...tr.positions };
      const oldValues = zeroValues();
      for (const code of track.codes) oldValues[code] = oldPositions[code] * prices[code];
      tr.cash += injection;
      tr.invested += injection;
      state.totalInjected += injection;
      let total = tr.cash + track.codes.reduce((sum, code) => sum + oldValues[code], 0);
      const target = weights[track.id][index];
      const maxDeviation = Math.max(...track.codes.map((code) => Math.abs(target[code] - (total > 0 ? oldValues[code] / total : 0))));

      if (maxDeviation > 0.01 && total > 0) {
        const preCostTargets = zeroValues();
        for (const code of track.codes) preCostTargets[code] = target[code] * total;
        const modelTurnover = track.codes.reduce((sum, code) => sum + Math.abs(preCostTargets[code] - oldValues[code]), 0);
        const costTotal = modelTurnover * (QUANT_FEE + QUANT_SLIPPAGE);
        const afterCost = total - costTotal;
        const newValues = zeroValues();
        for (const code of track.codes) newValues[code] = target[code] * afterCost;
        const actualTurnover = track.codes.reduce((sum, code) => sum + Math.abs(newValues[code] - oldValues[code]), 0);
        for (const code of track.codes) {
          const oldQuantity = oldPositions[code];
          const newQuantity = newValues[code] / prices[code];
          const deltaQuantity = newQuantity - oldQuantity;
          if (Math.abs(deltaQuantity) < 1e-10) continue;
          const amount = Math.abs(newValues[code] - oldValues[code]);
          const allocatedCost = actualTurnover > 0 ? costTotal * amount / actualTurnover : 0;
          if (deltaQuantity > 0) tr.costBasis[code] += amount + allocatedCost;
          else tr.costBasis[code] = newQuantity > 0 && oldQuantity > 0 ? tr.costBasis[code] * newQuantity / oldQuantity : 0;
          state.trades.push({
            id: `${date}-${track.id}-${code}-${state.trades.length + 1}`,
            date,
            track: track.id,
            code,
            side: deltaQuantity > 0 ? "buy" : "sell",
            quantity: Math.abs(deltaQuantity),
            price: prices[code],
            amount,
            cost: allocatedCost,
            targetWeight: target[code],
          });
        }
        for (const code of track.codes) tr.positions[code] = newValues[code] / prices[code];
        tr.cash = afterCost - track.codes.reduce((sum, code) => sum + newValues[code], 0);
        for (const code of track.codes) oldValues[code] = newValues[code];
        total = afterCost;
        dayCost += costTotal;
        dayRebalanced = true;
      }
      tr.nav = total;
      tr.dailyPnl = total - previousTrackNav - injection;
      trackNav[track.id] = total;
      for (const code of track.codes) marketValues[code] += oldValues[code];
    }

    state.cash = TRACKS.reduce((sum, track) => sum + state.tracks[track.id].cash, 0);
    state.nav = TRACKS.reduce((sum, track) => sum + trackNav[track.id], 0);
    const dailyPnl = state.nav - previousNav - state.dailyAmount;
    const capitalBase = previousNav + state.dailyAmount;
    const dailyReturn = capitalBase > 0 ? dailyPnl / capitalBase : 0;
    const unitNav = previousUnit * (1 + dailyReturn);
    peakUnit = Math.max(peakUnit, unitNav);
    const marketValue = CODES.reduce((sum, code) => sum + marketValues[code], 0);
    const point: QuantNavPoint = {
      date,
      nav: state.nav,
      invested: state.totalInjected,
      injected: state.dailyAmount,
      cash: state.cash,
      marketValue,
      dailyPnl,
      dailyReturn,
      unitNav,
      drawdown: peakUnit > 0 ? unitNav / peakUnit - 1 : 0,
      rebalanced: dayRebalanced,
      cost: dayCost,
      positions: marketValues,
      trackNav,
    };
    state.navHistory.push(point);
    state.lastDate = date;
    if (dayRebalanced) state.lastRebalance = date;
    state.nDays += 1;
    syncDualAggregates(state);
  }
  state.updatedAt = now.toISOString();
  return { state, processed: pending.length };
}

export function latestQuantPrices(history: QuantHistory, now = new Date()) {
  const completed = history.dates
    .map((date, index) => ({ date, index }))
    .filter(({ date }) => isCompletedQuantDay(date, now));
  const latest = completed.at(-1);
  if (!latest) return null;
  const weights = buildDualQuantWeights(history);
  const targets = zeroValues();
  for (const track of TRACKS) {
    for (const code of track.codes) targets[code] = weights[track.id][latest.index][code];
  }
  return {
    date: latest.date,
    prices: history.close[latest.index],
    previous: completed.length > 1 ? history.close[completed.at(-2)!.index] : null,
    targets,
  };
}

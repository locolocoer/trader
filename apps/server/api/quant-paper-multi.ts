/**
 * 多模型模拟盘（schemaVersion 3）：quant-lab 的 14 个模型各开一个独立虚拟账户，
 * 同一资金节奏、同一行情，按收益率排名。旧的「双轨 v2」账户在迁移时归档，不拼接净值。
 */
import {
  QUANT_ASSETS,
  type QuantAssetCode,
  type QuantHistory,
  type QuantPaperState,
  type QuantTrade,
  type QuantValues,
} from "@trader/shared/contracts/quant-paper";
import { QUANT_MODELS, historyToModelInput, type WeightMatrix } from "./quant-model-weights";
import { isCompletedQuantDay, QUANT_FEE, QUANT_SLIPPAGE, shanghaiDay } from "./quant-paper-engine";

export const SCHEMA_V3 = 3 as const;

/** 每个模型每日最多投入的虚拟本金（不是总额分摊） */
export const DAILY_PER_MODEL = 475;

export interface ModelTrackState {
  cash: number;
  invested: number;
  nav: number;
  nTrades: number;
  positions: QuantValues;
  costBasis: QuantValues;
}

export interface NavPointV3 {
  date: string;
  nav: number;
  invested: number;
  injected: number;
  cash: number;
  marketValue: number;
  dailyPnl: number;
  dailyReturn: number;
  unitNav: number;
  drawdown: number;
  rebalanced: boolean;
  cost: number;
  positions: QuantValues;
  trackNav: Record<string, number>;
}

export interface MultiPaperState {
  schemaVersion: 3;
  strategyId: "multi_model";
  initDate: string;
  endDate: string;
  dailyAmount: number;
  totalInjected: number;
  cash: number;
  positions: QuantValues;
  models: Record<string, ModelTrackState>;
  lastDate: string | null;
  nav: number;
  nDays: number;
  navHistory: NavPointV3[];
  trades: (QuantTrade & { model: string })[];
  status: "active" | "completed";
  createdAt: string;
  updatedAt: string;
  dataSource: string;
  legacyArchive?: unknown;
  dualArchive?: { strategyId: string; nDays: number; nav: number; initDate: string; lastDate: string | null };
}

const CODES = QUANT_ASSETS.map((asset) => asset.code);
const zeroValues = (): QuantValues => Object.fromEntries(CODES.map((code) => [code, 0])) as QuantValues;

function addMonths(date: string, months: number) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + months, d)).toISOString().slice(0, 10);
}

export function createMultiState(now = new Date(), carry?: { legacyArchive?: unknown; dualArchive?: MultiPaperState["dualArchive"] }): MultiPaperState {
  const initDate = shanghaiDay(now);
  const ts = now.toISOString();
  const models = Object.fromEntries(QUANT_MODELS.map((m) => [m.id, {
    cash: 0, invested: 0, nav: 0, nTrades: 0, positions: zeroValues(), costBasis: zeroValues(),
  }])) as Record<string, ModelTrackState>;
  return {
    schemaVersion: 3,
    strategyId: "multi_model",
    initDate,
    endDate: addMonths(initDate, 3),
    dailyAmount: DAILY_PER_MODEL,
    totalInjected: 0,
    cash: 0,
    positions: zeroValues(),
    models,
    lastDate: null,
    nav: 0,
    nDays: 0,
    navHistory: [],
    trades: [],
    status: "active",
    createdAt: ts,
    updatedAt: ts,
    dataSource: "",
    ...(carry?.legacyArchive ? { legacyArchive: carry.legacyArchive } : {}),
    ...(carry?.dualArchive ? { dualArchive: carry.dualArchive } : {}),
  };
}

/* -------- 目标权重缓存：key = 交易日数量，避免每次请求重算 m10 的训练 -------- */
let cachedKey = -1;
let cachedWeights: Record<string, WeightMatrix> | null = null;
let cachedPromise: Promise<Record<string, WeightMatrix>> | null = null;

export function modelWeights(history: QuantHistory): Promise<Record<string, WeightMatrix>> {
  const key = history.dates.length;
  if (cachedWeights && cachedKey === key) return Promise.resolve(cachedWeights);
  if (cachedPromise && cachedKey === key) return cachedPromise;
  cachedKey = key;
  cachedPromise = (async () => {
    const input = historyToModelInput(history);
    const out: Record<string, WeightMatrix> = {};
    for (const spec of QUANT_MODELS) {
      try {
        out[spec.id] = spec.build(input);
      } catch {
        out[spec.id] = [];
      }
    }
    cachedWeights = out;
    cachedPromise = null;
    return out;
  })();
  return cachedPromise;
}

export function weightsWarm(history: QuantHistory) {
  void modelWeights(history);
}

/** 把目标权重规整为纯多头、行和≤1。 */
function longOnly(row: number[]): number[] {
  const clipped = row.map((v) => Number.isFinite(v) && v > 0 ? v : 0);
  const sum = clipped.reduce((s, v) => s + v, 0);
  return sum > 1 ? clipped.map((v) => v / sum) : clipped;
}

export function advanceMulti(state: MultiPaperState, history: QuantHistory, weights: Record<string, WeightMatrix>) {
  const total = QUANT_MODELS.length;
  const perModelDaily = DAILY_PER_MODEL;
  const rate = QUANT_FEE + QUANT_SLIPPAGE;
  // 已完成收盘的最后一个交易日
  let lastCompleted = -1;
  for (let i = 0; i < history.dates.length; i += 1) {
    if (isCompletedQuantDay(history.dates[i])) lastCompleted = i;
  }
  let startIndex: number;
  if (state.lastDate) {
    startIndex = history.dates.findIndex((d) => d > state.lastDate!);
  } else {
    // 新账户从最近一次收盘开始，不回放十多年历史
    startIndex = lastCompleted;
    if (startIndex >= 0) state.initDate = history.dates[startIndex];
  }
  if (startIndex < 0) return state;
  let changed = false;

  for (let i = startIndex; i < history.dates.length; i += 1) {
    const date = history.dates[i];
    const prices = history.close[i];
    const previousNav = state.nav;
    let dayCost = 0;
    let anyRebalance = false;
    const trackNav: Record<string, number> = {};

    for (const spec of QUANT_MODELS) {
      const st = state.models[spec.id];
      if (!st) continue;
      st.cash += perModelDaily;
      st.invested += perModelDaily;
      const values = CODES.map((code) => (st.positions[code] ?? 0) * prices[code]);
      let modelTotal = st.cash + values.reduce((s, v) => s + v, 0);

      const row = weights[spec.id]?.[i] ?? [];
      const target = longOnly(row);
      const current = values.map((v) => (modelTotal > 0 ? v / modelTotal : 0));
      let maxDev = 0;
      for (let j = 0; j < CODES.length; j += 1) maxDev = Math.max(maxDev, Math.abs((target[j] ?? 0) - current[j]));

      if (maxDev > 0.01 && modelTotal > 0) {
        const turnover = target.reduce((s, t, j) => s + Math.abs(t * modelTotal - values[j]), 0);
        const cost = turnover * rate;
        const after = modelTotal - cost;
        dayCost += cost;
        anyRebalance = true;
        st.nTrades += 1;
        CODES.forEach((code, j) => {
          const newValue = target[j] * after;
          const oldValue = values[j];
          if (Math.abs(newValue - oldValue) >= 1) {
            state.trades.push({
              id: `${date}-${spec.id}-${code}-${state.trades.length + 1}`,
              date,
              track: spec.id,
              model: spec.id,
              code: code as QuantAssetCode,
              side: newValue > oldValue ? "buy" : "sell",
              quantity: Math.abs(newValue - oldValue) / (prices[code] || 1),
              price: prices[code],
              amount: Math.abs(newValue - oldValue),
              cost: Math.abs(newValue - oldValue) * rate,
              targetWeight: target[j],
            } as QuantTrade & { model: string });
          }
          st.positions[code] = newValue / (prices[code] || 1);
          st.costBasis[code] = newValue;
        });
        st.cash = after - target.reduce((s, t) => s + t * after, 0);
        modelTotal = after;
      }

      st.nav = modelTotal;
      trackNav[spec.id] = modelTotal;
    }

    state.cash = QUANT_MODELS.reduce((s, m) => s + (state.models[m.id]?.cash ?? 0), 0);
    state.positions = Object.fromEntries(CODES.map((code) => [
      code, QUANT_MODELS.reduce((s, m) => s + (state.models[m.id]?.positions[code] ?? 0), 0),
    ])) as QuantValues;
    const marketValue = CODES.reduce((s, code) => s + state.positions[code] * prices[code], 0);
    state.nav = state.cash + marketValue;
    state.totalInjected += DAILY_PER_MODEL * total;
    state.lastDate = date;
    state.nDays += 1;
    state.updatedAt = new Date().toISOString();

    const injected = DAILY_PER_MODEL * total;
    const dailyPnl = state.nav - (previousNav || 0) - injected;
    const peak = state.navHistory.reduce((m, p) => Math.max(m, p.nav), state.nav);
    state.navHistory.push({
      date,
      nav: state.nav,
      invested: state.totalInjected,
      injected,
      cash: state.cash,
      marketValue,
      dailyPnl: previousNav ? dailyPnl : 0,
      dailyReturn: previousNav ? dailyPnl / previousNav : 0,
      unitNav: state.totalInjected > 0 ? state.nav / state.totalInjected : 1,
      drawdown: peak > 0 ? state.nav / peak - 1 : 0,
      rebalanced: anyRebalance,
      cost: dayCost,
      positions: { ...state.positions },
      trackNav,
    });
    changed = true;
  }

  if (state.trades.length > 800) state.trades = state.trades.slice(-800);
  return changed ? state : state;
}

/** 由 v2 双轨状态迁移：老账户只保留摘要归档。 */
export function migrateFromDual(state: QuantPaperState): MultiPaperState {
  const next = createMultiState(new Date(), {
    legacyArchive: state.legacyArchive,
    dualArchive: {
      strategyId: state.strategyId,
      nDays: state.nDays,
      nav: state.nav,
      initDate: state.initDate,
      lastDate: state.lastDate,
    },
  });
  return next;
}

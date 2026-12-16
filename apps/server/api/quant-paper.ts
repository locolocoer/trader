import { eq } from "drizzle-orm";
import { quantPaperStates } from "../db/schema";
import {
  QUANT_ASSETS,
  type LegacyQuantPaperState,
  type QuantAssetCode,
  type QuantDashboardPosition,
  type QuantHistory,
  type QuantPaperDashboard,
  type QuantPaperState,
  type QuantTrackDashboard,
  type QuantTrackId,
  type QuantValues,
} from "@trader/shared/contracts/quant-paper";
import { getDb } from "./queries/connection";
import { getQuantHistory } from "./quant-paper-data";
import {
  createDualQuantPaperState,
  isCompletedQuantDay,
  latestQuantPrices,
  QUANT_DAILY_AMOUNT,
  QUANT_FEE,
  QUANT_SLIPPAGE,
} from "./quant-paper-engine";
import { log } from "./lib/logger";
import { env } from "./lib/env";
import { advanceMulti, createMultiState, DAILY_PER_MODEL, migrateFromDual, modelWeights, weightsWarm, type MultiPaperState } from "./quant-paper-multi";
import { QUANT_MODELS } from "./quant-model-weights";
import { findUserByUnionId, upsertUser } from "./queries/users";

const userLocks = new Map<number, Promise<unknown>>();

/**
 * 模拟盘的归属账户：登录了就用自己的，没登录就落到配置的固定账户。
 * 模拟盘是虚拟资金账户（不接券商、不触发真实交易），因此未登录也允许查看与推进，
 * 页面上不再出现「登录并初始化」这类阻塞。
 */
export async function resolvePaperUserId(userId?: number): Promise<number> {
  if (userId && Number.isFinite(userId)) return userId;
  const unionId = env.quantPaperUnionId;
  const existing = await findUserByUnionId(unionId);
  if (existing) return existing.id;
  await upsertUser({ unionId, name: env.localAuthName, lastSignInAt: new Date() });
  const created = await findUserByUnionId(unionId);
  if (!created) throw new Error("无法创建模拟盘归属账户");
  return created.id;
}

function parseState(payload: string): QuantPaperState | MultiPaperState {
  const state = JSON.parse(payload) as QuantPaperState | LegacyQuantPaperState | MultiPaperState;
  if ((state as MultiPaperState).schemaVersion === 3 && (state as MultiPaperState).strategyId === "multi_model") return state as MultiPaperState;
  if (state.schemaVersion === 2 && state.strategyId === "dual_daily") return migrateFromDual(state as QuantPaperState);
  if (state.schemaVersion === 1 && state.strategyId === "m08_risk_parity") {
    // 策略切换另起账户，旧50万元月末账户完整归档，绝不拼接两条净值曲线。
    return migrateFromDual(createDualQuantPaperState(new Date(), state));
  }
  throw new Error("模拟账户数据版本不受支持；未改动原记录");
}

async function syncAccount(userId: number, history: QuantHistory): Promise<MultiPaperState> {
  // 先算权重再开事务：m10 的训练要几十秒，不能把行锁攥在手里
  const weights = await modelWeights(history);
  return getDb().transaction(async (tx) => {
    const [existing] = await tx.select().from(quantPaperStates)
      .where(eq(quantPaperStates.userId, userId)).limit(1).for("update");
    const previous = existing
      ? (parseState(existing.payload) as MultiPaperState)
      : createMultiState();
    const state = advanceMulti(previous, history, weights);
    const payload = JSON.stringify(state);
    if (!existing) {
      await tx.insert(quantPaperStates).values({ userId, payload, revision: 1 });
    } else if (existing.payload !== payload) {
      await tx.update(quantPaperStates).set({ payload, revision: existing.revision + 1, updatedAt: new Date() })
        .where(eq(quantPaperStates.userId, userId));
    }
    return state;
  });
}

async function withUserLock<T>(userId: number, task: () => Promise<T>): Promise<T> {
  const previous = userLocks.get(userId) ?? Promise.resolve();
  const current = previous.catch(() => undefined).then(task);
  userLocks.set(userId, current);
  try {
    return await current;
  } finally {
    if (userLocks.get(userId) === current) userLocks.delete(userId);
  }
}

const TRACK_META: Record<QuantTrackId, { name: string; model: string; modelFile: string }> = {
  aShare: { name: "A股轨 · 估值分位", model: "11 估值分位", modelFile: "m11_valuation" },
  us: { name: "美股轨 · 唐奇安", model: "02b 唐奇安＋吊灯止损", modelFile: "m02b_donchian_chandelier" },
};

export function buildDashboard(state: QuantPaperState, history: QuantHistory, raw: Record<QuantAssetCode, { date: string; close: number }[]>): QuantPaperDashboard {
  const now = new Date();
  const firstAfterEnd = history.dates.findIndex((date) => date > state.endDate);
  const endIndex = firstAfterEnd === -1 ? history.dates.length - 1 : firstAfterEnd - 1;
  const accountHistory: QuantHistory = endIndex >= 0 && endIndex < history.dates.length - 1
    ? {
      ...history,
      dates: history.dates.slice(0, endIndex + 1),
      close: history.close.slice(0, endIndex + 1),
      high: history.high.slice(0, endIndex + 1),
      low: history.low.slice(0, endIndex + 1),
    }
    : history;
  const latest = latestQuantPrices(accountHistory, now);
  const marketLatestDate = [...history.dates].reverse().find((date) => isCompletedQuantDay(date, now));
  const lastPoint = state.navHistory.at(-1);
  const previousPoint = state.navHistory.at(-2);
  const positions: QuantDashboardPosition[] = QUANT_ASSETS.map((asset) => {
    const price = latest?.prices[asset.code] ?? 0;
    const previous = latest?.previous?.[asset.code];
    const tr = state.tracks[asset.track];
    const quantity = tr.positions[asset.code];
    const marketValue = quantity * price;
    const costBasis = tr.costBasis[asset.code];
    const unrealizedPnl = marketValue - costBasis;
    return {
      code: asset.code,
      name: asset.name,
      track: asset.track,
      quantity,
      price,
      dayReturn: previous ? price / previous - 1 : null,
      marketValue,
      weight: tr.nav > 0 ? marketValue / tr.nav : 0,
      targetWeight: latest?.targets[asset.code] ?? 0,
      costBasis,
      unrealizedPnl,
      unrealizedReturn: costBasis > 0 ? unrealizedPnl / costBasis : null,
    };
  });
  const marketValue = positions.reduce((sum, position) => sum + position.marketValue, 0);
  const nav = state.lastDate ? state.cash + marketValue : state.nav;
  const tracks = (Object.keys(TRACK_META) as QuantTrackId[]).map((id) => {
    const tr = state.tracks[id];
    const trackMarketValue = positions.filter((position) => position.track === id).reduce((sum, position) => sum + position.marketValue, 0);
    const trackNav = state.lastDate ? tr.cash + trackMarketValue : tr.nav;
    const previousTrackNav = previousPoint?.trackNav[id] ?? 0;
    const capitalBase = previousTrackNav + state.dailyAmount / 2;
    return {
      id,
      ...TRACK_META[id],
      nav: trackNav,
      cash: tr.cash,
      marketValue: trackMarketValue,
      invested: tr.invested,
      totalPnl: trackNav - tr.invested,
      totalReturn: tr.invested > 0 ? trackNav / tr.invested - 1 : 0,
      dailyPnl: lastPoint ? tr.dailyPnl : 0,
      dailyReturn: lastPoint && capitalBase > 0 ? tr.dailyPnl / capitalBase : 0,
      dailyInjection: state.dailyAmount / 2,
    };
  });
  const series = Object.fromEntries(QUANT_ASSETS.map((asset) => [asset.code, raw[asset.code]
    .filter((bar) => isCompletedQuantDay(bar.date, now))
    .slice(-90)
    .map((bar) => ({ date: bar.date, value: bar.close }))])) as QuantPaperDashboard["market"]["series"];
  const legacy = state.legacyArchive;

  return {
    account: {
      initDate: state.initDate,
      endDate: state.endDate,
      status: state.status,
      nav,
      cash: state.cash,
      marketValue,
      dailyAmount: state.dailyAmount,
      totalInjected: state.totalInjected,
      totalPnl: nav - state.totalInjected,
      totalReturn: state.totalInjected > 0 ? nav / state.totalInjected - 1 : 0,
      dailyPnl: lastPoint?.dailyPnl ?? 0,
      dailyReturn: lastPoint?.dailyReturn ?? 0,
      maxDrawdown: state.navHistory.reduce((min, point) => Math.min(min, point.drawdown), 0),
      nDays: state.nDays,
      lastDate: state.lastDate,
      lastRebalance: state.lastRebalance,
      nextRebalance: state.status === "completed" ? "三个月观察期已结束" : "每个交易日 · 收盘后",
      createdAt: state.createdAt,
      updatedAt: state.updatedAt,
    },
    tracks,
    positions,
    targets: latest?.targets ?? Object.fromEntries(QUANT_ASSETS.map((asset) => [asset.code, 0])) as QuantPaperDashboard["targets"],
    navHistory: state.navHistory,
    trades: [...state.trades].reverse(),
    archive: legacy ? {
      strategyName: "08 风险平价＋月末调仓",
      initCash: legacy.initCash,
      nav: legacy.nav,
      totalPnl: legacy.nav - legacy.initCash,
      nDays: legacy.nDays,
      initDate: legacy.initDate,
      lastDate: legacy.lastDate,
      endDate: legacy.endDate,
    } : null,
    market: {
      asOf: marketLatestDate ?? "暂无已完成日线",
      source: history.source,
      fetchedAt: history.fetchedAt,
      series,
    },
    model: {
      name: "双轨制 · A股估值分位＋美股唐奇安",
      file: "paper_dual.py",
      dailyAmount: QUANT_DAILY_AMOUNT,
      rebalance: "每日信号 / 偏离1%",
      fee: QUANT_FEE,
      slippage: QUANT_SLIPPAGE,
      execution: "每交易日两轨各注入238元；按模型滞后一日权重检查，轨内最大权重偏离超过1%时以收盘价模拟调仓",
    },
  };
}

function buildMultiDashboard(state: MultiPaperState, history: QuantHistory, raw: Record<QuantAssetCode, { date: string; close: number }[]>): QuantPaperDashboard {
  const now = new Date();
  const last = history.dates.length - 1;
  const prices = history.close[last] as unknown as Record<QuantAssetCode, number>;
  const prevPrices = history.close[Math.max(0, last - 1)] as unknown as Record<QuantAssetCode, number>;
  const lastPoint = state.navHistory.at(-1);

  // 组合层面：按各模型净值加权其目标权重
  const weights = new Map<string, number>();
  for (const spec of QUANT_MODELS) {
    const st = state.models[spec.id];
    if (!st) continue;
    const w = QUANT_MODELS.length ? 1 : 0;
    void w;
    for (const code of Object.keys(st.positions) as QuantAssetCode[]) {
      const value = st.positions[code] * prices[code];
      weights.set(code, (weights.get(code) ?? 0) + value);
    }
  }

  const positions: QuantDashboardPosition[] = QUANT_ASSETS.map((asset) => {
    const quantity = state.positions[asset.code] ?? 0;
    const price = prices[asset.code] ?? 0;
    const previous = prevPrices[asset.code];
    const marketValue = quantity * price;
    const costBasis = QUANT_MODELS.reduce((s, m) => s + (state.models[m.id]?.costBasis[asset.code] ?? 0), 0);
    const unrealizedPnl = marketValue - costBasis;
    return {
      code: asset.code,
      name: asset.name,
      track: "",
      quantity,
      price,
      dayReturn: Number.isFinite(previous) && previous > 0 ? price / previous - 1 : null,
      marketValue,
      weight: state.nav > 0 ? marketValue / state.nav : 0,
      targetWeight: 0,
      costBasis,
      unrealizedPnl,
      unrealizedReturn: costBasis > 0 ? unrealizedPnl / costBasis : null,
    };
  });
  const marketValue = positions.reduce((s, p) => s + p.marketValue, 0);
  const nav = state.lastDate ? state.cash + marketValue : state.nav;
  const previousPoint = state.navHistory.at(-2);

  const tracks: QuantTrackDashboard[] = QUANT_MODELS.map((spec) => {
    const st = state.models[spec.id] ?? { cash: 0, invested: 0, nav: 0, nTrades: 0, positions: {} as QuantValues, costBasis: {} as QuantValues };
    const trackMarketValue = (Object.keys(st.positions) as QuantAssetCode[])
      .reduce((s, code) => s + (st.positions[code] ?? 0) * (prices[code] ?? 0), 0);
    const trackNav = state.lastDate ? st.cash + trackMarketValue : st.nav;
    const prevTrackNav = previousPoint?.trackNav?.[spec.id] ?? 0;
    const injection = DAILY_PER_MODEL;
    const capitalBase = prevTrackNav + injection;
    return {
      id: spec.id,
      name: spec.name,
      model: spec.cls,
      modelFile: spec.file,
      nav: trackNav,
      cash: st.cash,
      marketValue: trackMarketValue,
      invested: st.invested,
      totalPnl: trackNav - st.invested,
      totalReturn: st.invested > 0 ? trackNav / st.invested - 1 : 0,
      dailyPnl: lastPoint ? trackNav - prevTrackNav - injection : 0,
      dailyReturn: lastPoint && capitalBase > 0 ? (trackNav - prevTrackNav - injection) / capitalBase : 0,
      dailyInjection: injection,
    };
  });

  const series = Object.fromEntries(QUANT_ASSETS.map((asset) => [asset.code, (raw[asset.code] ?? [])
    .filter((bar) => isCompletedQuantDay(bar.date, now))
    .slice(-90)
    .map((bar) => ({ date: bar.date, value: bar.close }))])) as QuantPaperDashboard["market"]["series"];

  const marketLatestDate = [...history.dates].reverse().find((date) => isCompletedQuantDay(date, now));

  return {
    account: {
      initDate: state.initDate,
      endDate: state.endDate,
      status: state.status,
      nav,
      cash: state.cash,
      marketValue,
      dailyAmount: state.dailyAmount,
      totalInjected: state.totalInjected,
      totalPnl: nav - state.totalInjected,
      totalReturn: state.totalInjected > 0 ? nav / state.totalInjected - 1 : 0,
      dailyPnl: lastPoint?.dailyPnl ?? 0,
      dailyReturn: lastPoint?.dailyReturn ?? 0,
      maxDrawdown: state.navHistory.reduce((min, point) => Math.min(min, point.drawdown), 0),
      nDays: state.nDays,
      lastDate: state.lastDate,
      lastRebalance: lastPoint?.rebalanced ? lastPoint.date : null,
      nextRebalance: "每个交易日 · 收盘后",
      createdAt: state.createdAt,
      updatedAt: state.updatedAt,
    },
    tracks,
    positions,
    targets: Object.fromEntries(QUANT_ASSETS.map((asset) => [asset.code, 0])) as QuantPaperDashboard["targets"],
    navHistory: state.navHistory as unknown as QuantPaperDashboard["navHistory"],
    trades: [...state.trades].reverse().slice(0, 200) as unknown as QuantPaperDashboard["trades"],
    archive: state.legacyArchive ? {
      strategyName: "08 风险平价＋月末调仓（旧版 50 万账户）",
      initCash: (state.legacyArchive as { initCash: number }).initCash,
      nav: (state.legacyArchive as { nav: number }).nav,
      totalPnl: (state.legacyArchive as { nav: number; initCash: number }).nav - (state.legacyArchive as { initCash: number }).initCash,
      nDays: (state.legacyArchive as { nDays: number }).nDays,
      initDate: (state.legacyArchive as { initDate: string }).initDate,
      lastDate: (state.legacyArchive as { lastDate: string | null }).lastDate,
      endDate: (state.legacyArchive as { endDate: string }).endDate,
    } : null,
    market: {
      asOf: marketLatestDate ?? "暂无已完成日线",
      source: history.source,
      fetchedAt: history.fetchedAt,
      series,
    },
    model: {
      name: `多模型并行 · ${QUANT_MODELS.length} 套策略各开独立虚拟账户`,
      file: "quant-lab/models/*.py",
      dailyAmount: state.dailyAmount,
      rebalance: "每日信号 / 轨内偏离1%",
      fee: QUANT_FEE,
      slippage: QUANT_SLIPPAGE,
      execution: `每个模型每日最多投入 ${DAILY_PER_MODEL} 元（${QUANT_MODELS.length} 个模型合计 ${DAILY_PER_MODEL * QUANT_MODELS.length} 元/日），各自现金与持仓独立，按自身目标权重调仓`,
    },
  };
}

export async function getQuantPaperDashboard(userId: number, force = false): Promise<QuantPaperDashboard> {
  return withUserLock(userId, async () => {
    const { value: history, raw } = await getQuantHistory(force);
    const state = await syncAccount(userId, history);
    return buildMultiDashboard(state, history, raw);
  });
}

export async function updateAllQuantPaperAccounts() {
  const rows = await getDb().select({ userId: quantPaperStates.userId }).from(quantPaperStates);
  for (const row of rows) {
    try {
      await getQuantPaperDashboard(row.userId);
    } catch (error) {
      log.error("quant paper scheduled update failed", {
        userId: row.userId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

export function startQuantPaperScheduler() {
  // 启动即预热 14 个模型的权重：m10 的训练要二十多秒，不能让第一个访客等
  void getQuantHistory().then((h) => weightsWarm(h.value)).catch(() => undefined);
  const run = () => { void updateAllQuantPaperAccounts().catch((error) => log.error("quant paper scheduler failed", { error: String(error) })); };
  const initial = setTimeout(run, 45_000);
  const interval = setInterval(run, 6 * 60 * 60 * 1000);
  initial.unref();
  interval.unref();
}

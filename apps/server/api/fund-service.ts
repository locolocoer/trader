import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  FUND_ALLOCATION_KEYS,
  FUND_ALLOCATION_META,
  FUND_ASSET_CLASS_LABELS,
  type FundAllocationKey,
  type FundAssetClass,
  type FundCategorySummary,
  type FundDashboard,
  type FundInfo,
  type FundManualTransactionInput,
  type FundPerformancePoint,
  type FundPerformanceSummary,
  type FundPlan,
  type FundPlanInput,
  type FundPlanView,
  type FundPosition,
  type FundTransaction,
  type FundTransactionKind,
} from "@trader/shared/contracts/fund";
import { portfolioPayloadSchema, type PortfolioPayload } from "@trader/shared/contracts/portfolio";
import {
  calculateFundPerformance,
  computeFundPositions,
  inferFundAllocationKey,
  indexNav,
  nextPlanDate,
  resolvePlanExecutions,
  type FundNavPoint,
  type FundPositionInput,
  type FundTransactionLike,
} from "@trader/shared/fund";
import { fundNavHistory, fundPlans, fundTransactions, funds, portfolioStates, type FundPlanRow, type FundRow, type FundTransactionRow } from "../db/schema";
import { getDb } from "./queries/connection";
import { findPortfolioByUser } from "./queries/portfolio";
import { fetchFundProfile, fetchFullNavHistory, fetchRecentNav, type FundProfile, type FundNavSourcePoint } from "./fund-source";
import { log } from "./lib/logger";

export function shanghaiToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function iso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function normalizeAllocationKey(value: string | null | undefined, name: string, assetClass: FundAssetClass): FundAllocationKey {
  if (value && (FUND_ALLOCATION_KEYS as readonly string[]).includes(value)) return value as FundAllocationKey;
  return inferFundAllocationKey(name, assetClass);
}

function fundRowToInfo(row: FundRow): FundInfo {
  const assetClass = row.assetClass as FundAssetClass;
  return {
    code: row.code,
    name: row.name,
    assetClass,
    allocationKey: normalizeAllocationKey(row.allocationKey, row.name, assetClass),
    category: row.category,
    company: row.company,
    latestNav: row.latestNav ?? null,
    navDate: row.navDate ?? null,
    navSource: row.navSource,
  };
}

function planRowToPlan(row: FundPlanRow): FundPlan {
  return {
    id: row.id,
    fundCode: row.fundCode,
    amount: row.amount,
    frequency: row.frequency as FundPlan["frequency"],
    weekday: row.weekday,
    dayOfMonth: row.dayOfMonth,
    startDate: row.startDate,
    endDate: row.endDate,
    enabled: Boolean(row.enabled),
    autoExecute: Boolean(row.autoExecute),
    platform: row.platform,
    note: row.note,
    createdAt: iso(row.createdAt) ?? new Date(0).toISOString(),
    updatedAt: iso(row.updatedAt) ?? new Date(0).toISOString(),
  };
}

function transactionRowToTransaction(row: FundTransactionRow): FundTransaction {
  return {
    id: row.id,
    fundCode: row.fundCode,
    planId: row.planId,
    scheduledDate: row.scheduledDate,
    date: row.date,
    kind: row.kind as FundTransactionKind,
    amount: row.amount,
    shares: row.shares,
    nav: row.nav,
    fee: row.fee,
    platform: row.platform,
    note: row.note,
    source: row.source === "plan" ? "plan" : "manual",
    createdAt: iso(row.createdAt) ?? new Date(0).toISOString(),
  };
}

function navPointsFromRows(rows: { date: string; nav: number }[]): FundNavPoint[] {
  return rows
    .filter((row) => Number.isFinite(row.nav) && row.nav > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
}

async function upsertFundProfile(profile: FundProfile): Promise<FundRow> {
  const db = getDb();
  const [existing] = await db.select().from(funds).where(eq(funds.code, profile.code)).limit(1);
  const inferredAllocation = inferFundAllocationKey(profile.name, profile.assetClass);
  if (existing) {
    await db.update(funds).set({
      name: profile.name,
      category: profile.category,
      company: profile.company,
      allocationKey: normalizeAllocationKey(existing.allocationKey, profile.name, profile.assetClass) ?? inferredAllocation,
      latestNav: profile.latestNav ?? existing.latestNav,
      navDate: profile.navDate ?? existing.navDate,
    }).where(eq(funds.code, profile.code));
  } else {
    await db.insert(funds).values({
      code: profile.code,
      name: profile.name,
      assetClass: profile.assetClass,
      allocationKey: inferredAllocation,
      category: profile.category,
      company: profile.company,
      latestNav: profile.latestNav,
      navDate: profile.navDate,
    });
  }
  const [row] = await db.select().from(funds).where(eq(funds.code, profile.code)).limit(1);
  if (!row) throw new Error("基金信息保存失败");
  return row;
}

export async function ensureFund(code: string, options: { refreshProfile?: boolean } = {}): Promise<FundRow> {
  const db = getDb();
  const [existing] = await db.select().from(funds).where(eq(funds.code, code)).limit(1);
  if (existing && !options.refreshProfile) return existing;
  const profile = await fetchFundProfile(code);
  return upsertFundProfile(profile);
}

async function insertNavPoints(code: string, points: FundNavSourcePoint[], afterDate?: string): Promise<number> {
  const filtered = points
    .filter((point) => point.date && point.date >= "2014-01-01" && (!afterDate || point.date > afterDate))
    .filter((point) => Number.isFinite(point.nav) && point.nav > 0);
  if (!filtered.length) return 0;
  const db = getDb();
  let inserted = 0;
  for (let index = 0; index < filtered.length; index += 400) {
    const chunk = filtered.slice(index, index + 400);
    const result = await db.insert(fundNavHistory).ignore().values(chunk.map((point) => ({
      fundCode: code,
      date: point.date,
      nav: point.nav,
      cumulativeNav: point.cumulativeNav ?? null,
      changePercent: point.changePercent ?? null,
      fetchedAt: new Date(),
    })));
    inserted += (result as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? chunk.length;
  }
  return inserted;
}

/** 同步一只基金净值：首次/有缺口用完整历史，否则只拉最近一页。 */
export async function syncFundNav(code: string, options: { forceFull?: boolean } = {}): Promise<number> {
  const db = getDb();
  const fund = await ensureFund(code);
  const [latestRow] = await db.select({ date: fundNavHistory.date }).from(fundNavHistory)
    .where(eq(fundNavHistory.fundCode, code)).orderBy(desc(fundNavHistory.date)).limit(1);
  const lastKnown = latestRow?.date;
  let points: FundNavSourcePoint[];
  if (!lastKnown || options.forceFull) {
    points = await fetchFullNavHistory(code, fund.assetClass as FundAssetClass);
  } else {
    points = await fetchRecentNav(code, fund.assetClass as FundAssetClass);
    if (points.length && points[0].date > lastKnown) {
      // 最近一页最早日期都比本地最新更晚，说明中间缺了多天的数据，改用完整历史补齐。
      points = await fetchFullNavHistory(code, fund.assetClass as FundAssetClass);
    }
  }
  const inserted = await insertNavPoints(code, points, lastKnown);
  const [latest] = await db.select({ date: fundNavHistory.date, nav: fundNavHistory.nav, fetchedAt: fundNavHistory.fetchedAt })
    .from(fundNavHistory).where(eq(fundNavHistory.fundCode, code)).orderBy(desc(fundNavHistory.date)).limit(1);
  if (latest) {
    await db.update(funds).set({ latestNav: latest.nav, navDate: latest.date }).where(eq(funds.code, code));
  }
  log.info("fund nav synced", { code, inserted, latest: latest?.date ?? null });
  return inserted;
}

export async function resolveFund(code: string): Promise<FundInfo> {
  const row = await ensureFund(code, { refreshProfile: true });
  await syncFundNav(code);
  const [updated] = await getDb().select().from(funds).where(eq(funds.code, code)).limit(1);
  return fundRowToInfo(updated ?? row);
}

async function navByFundForCodes(codes: string[]): Promise<{
  navByFund: Record<string, FundNavPoint[]>;
  updatedAt: string | null;
}> {
  if (!codes.length) return { navByFund: {}, updatedAt: null };
  const rows = await getDb().select({
    fundCode: fundNavHistory.fundCode,
    date: fundNavHistory.date,
    nav: fundNavHistory.nav,
    fetchedAt: fundNavHistory.fetchedAt,
  }).from(fundNavHistory).where(inArray(fundNavHistory.fundCode, codes)).orderBy(fundNavHistory.date);
  const navByFund: Record<string, FundNavPoint[]> = {};
  let latestFetch = 0;
  for (const row of rows) {
    if (!navByFund[row.fundCode]) navByFund[row.fundCode] = [];
    navByFund[row.fundCode].push({ date: row.date, nav: row.nav });
    const fetchTime = row.fetchedAt instanceof Date ? row.fetchedAt.getTime() : new Date(row.fetchedAt).getTime();
    if (Number.isFinite(fetchTime) && fetchTime > latestFetch) latestFetch = fetchTime;
  }
  for (const code of Object.keys(navByFund)) navByFund[code] = navPointsFromRows(navByFund[code]);
  return { navByFund, updatedAt: latestFetch > 0 ? new Date(latestFetch).toISOString() : null };
}

function transactionLikes(rows: FundTransactionRow[]): FundTransactionLike[] {
  return rows.map((row) => ({
    id: row.id,
    fundCode: row.fundCode,
    date: row.date,
    kind: row.kind as FundTransactionKind,
    amount: row.amount,
    shares: row.shares,
    nav: row.nav,
    fee: row.fee,
    createdAt: iso(row.createdAt) ?? undefined,
  }));
}

function zeroFundPosition(fund: FundInfo, navPoint: FundNavPoint | undefined): FundPosition {
  const latestNav = navPoint?.nav ?? fund.latestNav ?? 0;
  const navDate = navPoint?.date ?? fund.navDate ?? "";
  return {
    code: fund.code,
    name: fund.name,
    assetClass: fund.assetClass,
    assetClassLabel: FUND_ASSET_CLASS_LABELS[fund.assetClass],
    allocationKey: fund.allocationKey,
    category: fund.category,
    company: fund.company ?? null,
    shares: 0,
    costBasis: 0,
    avgCost: 0,
    latestNav,
    navDate,
    marketValue: 0,
    holdingPnl: 0,
    holdingReturn: 0,
    realizedPnl: 0,
    totalPnl: 0,
    totalReturn: 0,
    totalBuyCost: 0,
    weight: 0,
  };
}

function legacyValueForCategory(holdings: PortfolioPayload["holdings"], key: FundAllocationKey): number {
  if (key === "nasdaq") return (holdings.nasdaq ?? 0) + (holdings.nasdaqOtc ?? 0);
  return holdings[key] ?? 0;
}

function subtractFromLegacyCategory(holdings: PortfolioPayload["holdings"], key: FundAllocationKey, amount: number): PortfolioPayload["holdings"] {
  const next = { ...holdings };
  let remaining = amount;
  const take = (field: "nasdaq" | "nasdaqOtc" | "csi300" | "sp500" | "dividend" | "tech" | "bond" | "gold" | "cash"): void => {
    const available = next[field] ?? 0;
    const used = Math.min(available, remaining);
    next[field] = Math.max(0, Math.round((available - used) * 100) / 100);
    remaining -= used;
  };
  if (key === "nasdaq") {
    take("nasdaq");
    take("nasdaqOtc");
  } else {
    take(key);
  }
  if (remaining > 0.005) throw new Error("金额超过该分类的旧版未拆分余额");
  return next;
}

async function applyDuePlansForUser(userId: number, today: string): Promise<number> {
  const db = getDb();
  const plans = (await db.select().from(fundPlans).where(eq(fundPlans.userId, userId)))
    .filter((row) => Boolean(row.enabled) && Boolean(row.autoExecute))
    .map(planRowToPlan);
  if (!plans.length) return 0;
  const codes = [...new Set(plans.map((plan) => plan.fundCode))];
  const { navByFund } = await navByFundForCodes(codes);
  const existingRows = await db.select({
    planId: fundTransactions.planId,
    scheduledDate: fundTransactions.scheduledDate,
    kind: fundTransactions.kind,
  }).from(fundTransactions).where(eq(fundTransactions.userId, userId));
  const existingKeys = new Set(existingRows
    .filter((row) => row.planId !== null && row.scheduledDate !== null)
    .map((row) => `${row.planId}|${row.scheduledDate}|${row.kind}`));

  const toInsert: (typeof fundTransactions.$inferInsert)[] = [];
  for (const plan of plans) {
    const navByDate = indexNav(navByFund[plan.fundCode] ?? []);
    for (const execution of resolvePlanExecutions(plan, navByDate, today)) {
      const key = `${plan.id}|${execution.scheduledDate}|buy`;
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);
      const shares = plan.amount / execution.nav;
      toInsert.push({
        userId,
        fundCode: plan.fundCode,
        planId: plan.id,
        scheduledDate: execution.scheduledDate,
        date: execution.date,
        kind: "buy",
        amount: plan.amount,
        shares,
        nav: execution.nav,
        fee: 0,
        platform: plan.platform,
        note: plan.note,
        source: "plan",
        createdAt: new Date(),
      });
    }
  }
  if (!toInsert.length) return 0;
  let inserted = 0;
  for (let index = 0; index < toInsert.length; index += 200) {
    const chunk = toInsert.slice(index, index + 200);
    const result = await db.insert(fundTransactions).ignore().values(chunk);
    inserted += (result as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? chunk.length;
  }
  log.info("fund plans executed", { userId, count: inserted });
  return inserted;
}

async function refreshFundsAndPlans(userId: number | null): Promise<void> {
  const db = getDb();
  let codes: string[];
  if (userId === null) {
    const rows = await db.select({ code: funds.code }).from(funds);
    codes = rows.map((row) => row.code);
  } else {
    const plans = await db.select({ code: fundPlans.fundCode }).from(fundPlans).where(eq(fundPlans.userId, userId));
    const txs = await db.select({ code: fundTransactions.fundCode }).from(fundTransactions).where(eq(fundTransactions.userId, userId));
    codes = [...new Set([...plans, ...txs].map((row) => row.code))];
  }
  for (const code of codes) {
    try {
      await syncFundNav(code);
    } catch (error) {
      log.warn("fund nav refresh failed", { code, error: error instanceof Error ? error.message : String(error) });
    }
  }
  const today = shanghaiToday();
  if (userId === null) {
    const users = await db.selectDistinct({ userId: fundPlans.userId }).from(fundPlans);
    for (const row of users) {
      try {
        await applyDuePlansForUser(row.userId, today);
      } catch (error) {
        log.warn("fund plan apply failed", { userId: row.userId, error: error instanceof Error ? error.message : String(error) });
      }
    }
  } else {
    await applyDuePlansForUser(userId, today);
  }
}

export async function refreshFundData(userId: number): Promise<void> {
  await refreshFundsAndPlans(userId);
}

export async function getFundDashboard(userId: number): Promise<FundDashboard> {
  const db = getDb();
  const today = shanghaiToday();
  const [planRows, transactionRows] = await Promise.all([
    db.select().from(fundPlans).where(eq(fundPlans.userId, userId)).orderBy(fundPlans.id),
    db.select().from(fundTransactions).where(eq(fundTransactions.userId, userId)).orderBy(desc(fundTransactions.date), desc(fundTransactions.id)),
  ]);
  const codes = [...new Set([...planRows.map((row) => row.fundCode), ...transactionRows.map((row) => row.fundCode)])];
  const fundRows = codes.length
    ? await db.select().from(funds).where(inArray(funds.code, codes))
    : [];
  const { navByFund, updatedAt } = await navByFundForCodes(codes);
  const fundInfos = fundRows.map(fundRowToInfo);
  const fundInputs: FundPositionInput[] = fundRows.map((row) => ({
    code: row.code,
    name: row.name,
    assetClass: row.assetClass as FundAssetClass,
    allocationKey: normalizeAllocationKey(row.allocationKey, row.name, row.assetClass as FundAssetClass),
    category: row.category,
    company: row.company,
  }));
  const txLikes = transactionLikes(transactionRows);
  const computedPositions = computeFundPositions(txLikes, fundInputs, navByFund);
  const computedCodes = new Set(computedPositions.map((position) => position.code));
  const positions = [
    ...computedPositions,
    ...fundInfos
      .filter((fund) => !computedCodes.has(fund.code))
      .map((fund) => zeroFundPosition(fund, navByFund[fund.code]?.at(-1))),
  ];
  const totalMarketValue = positions.reduce((sum, row) => sum + row.marketValue, 0);
  const totalCostBasis = positions.reduce((sum, row) => sum + row.costBasis, 0);
  const totalHoldingPnl = positions.reduce((sum, row) => sum + row.holdingPnl, 0);
  const totalRealized = positions.reduce((sum, row) => sum + row.realizedPnl, 0);
  const totalPnl = positions.reduce((sum, row) => sum + row.totalPnl, 0);
  const totalBuyCost = positions.reduce((sum, row) => sum + row.totalBuyCost, 0);

  const classMap = new Map<FundAssetClass, { marketValue: number; profit: number; fundCount: number }>();
  for (const position of positions) {
    if (position.shares <= 0) continue;
    const item = classMap.get(position.assetClass) ?? { marketValue: 0, profit: 0, fundCount: 0 };
    item.marketValue += position.marketValue;
    item.profit += position.holdingPnl + position.realizedPnl;
    item.fundCount += 1;
    classMap.set(position.assetClass, item);
  }
  const assetClasses = [...classMap.entries()]
    .map(([assetClass, item]) => ({
      assetClass,
      label: FUND_ASSET_CLASS_LABELS[assetClass],
      marketValue: item.marketValue,
      profit: item.profit,
      fundCount: item.fundCount,
      weight: totalMarketValue > 0 ? item.marketValue / totalMarketValue : 0,
    }))
    .sort((a, b) => b.marketValue - a.marketValue);

  const portfolioSnapshot = await findPortfolioByUser(userId);
  const legacyHoldings = portfolioSnapshot?.payload.holdings ?? {
    csi300: 0, nasdaq: 0, nasdaqOtc: 0, sp500: 0, dividend: 0, cash: 0, tech: 0, bond: 0, gold: 0,
  };
  const categoriesWithoutWeight: FundCategorySummary[] = FUND_ALLOCATION_KEYS.map((key) => {
    const categoryFunds = positions.filter((position) => position.allocationKey === key);
    const fundMarketValue = categoryFunds.reduce((sum, position) => sum + position.marketValue, 0);
    const legacyValue = legacyValueForCategory(legacyHoldings, key);
    return {
      key,
      label: FUND_ALLOCATION_META[key].label,
      target: FUND_ALLOCATION_META[key].target,
      color: FUND_ALLOCATION_META[key].color,
      legacyValue,
      fundMarketValue,
      totalValue: legacyValue + fundMarketValue,
      weight: 0,
      fundCount: categoryFunds.length,
      profit: categoryFunds.reduce((sum, position) => sum + position.totalPnl, 0),
      funds: categoryFunds,
    };
  });
  const combinedValue = categoriesWithoutWeight.reduce((sum, category) => sum + category.totalValue, 0);
  const categories = categoriesWithoutWeight.map((category) => ({
    ...category,
    weight: combinedValue > 0 ? category.totalValue / combinedValue : 0,
  }));

  const performance = calculateFundPerformance(txLikes, navByFund);
  const fundInfoMap = new Map(fundInfos.map((fund) => [fund.code, fund]));
  const existingKeys = new Set(transactionRows
    .filter((row) => row.planId !== null && row.scheduledDate !== null)
    .map((row) => `${row.planId}|${row.scheduledDate}|${row.kind}`));
  const plans: FundPlanView[] = planRows.map((row) => {
    const plan = planRowToPlan(row);
    const fundInfo = fundInfoMap.get(plan.fundCode);
    const navByDate = indexNav(navByFund[plan.fundCode] ?? []);
    const executions = resolvePlanExecutions(plan, navByDate, today);
    const pending = executions.filter((execution) => !existingKeys.has(`${plan.id}|${execution.scheduledDate}|buy`));
    const lastExecuted = transactionRows
      .filter((tx) => tx.planId === plan.id)
      .map((tx) => tx.date)
      .sort()
      .at(-1) ?? null;
    return {
      ...plan,
      fundName: fundInfo?.name ?? plan.fundCode,
      assetClass: fundInfo?.assetClass ?? "other",
      pendingCount: pending.length,
      lastExecutedDate: lastExecuted,
      nextExecutionDate: nextPlanDate(plan, today),
    };
  });

  const performancePoints: FundPerformancePoint[] = performance.points;
  const summary: FundPerformanceSummary = performance.summary;
  return {
    asOf: today,
    funds: fundInfos,
    positions,
    plans,
    transactions: transactionRows.slice(0, 500).map(transactionRowToTransaction),
    total: {
      marketValue: totalMarketValue,
      costBasis: totalCostBasis,
      holdingPnl: totalHoldingPnl,
      holdingReturn: totalCostBasis > 0 ? totalHoldingPnl / totalCostBasis : 0,
      realizedPnl: totalRealized,
      totalPnl,
      totalReturn: totalBuyCost > 0 ? totalPnl / totalBuyCost : 0,
      totalBuyCost,
    },
    assetClasses,
    categories,
    combinedValue,
    performance: { points: performancePoints, summary },
    navUpdatedAt: updatedAt,
  };
}

export async function createFundPlan(userId: number, input: FundPlanInput): Promise<FundPlanView> {
  const db = getDb();
  const fund = await ensureFund(input.fundCode);
  const result = await db.insert(fundPlans).values({
    userId,
    fundCode: input.fundCode,
    amount: input.amount,
    frequency: input.frequency,
    weekday: input.frequency === "weekly" ? (input.weekday ?? null) : null,
    dayOfMonth: input.frequency === "monthly" ? (input.dayOfMonth ?? null) : null,
    startDate: input.startDate,
    endDate: input.endDate ?? null,
    enabled: input.enabled,
    autoExecute: input.autoExecute,
    platform: input.platform ?? null,
    note: input.note ?? null,
  });
  const insertId = Number((result as unknown as [{ insertId?: number }])[0]?.insertId ?? 0);
  try {
    await syncFundNav(input.fundCode);
  } catch (error) {
    log.warn("fund nav sync after plan create failed", { code: input.fundCode, error: error instanceof Error ? error.message : String(error) });
  }
  await applyDuePlansForUser(userId, shanghaiToday());
  const [row] = insertId
    ? await db.select().from(fundPlans).where(eq(fundPlans.id, insertId)).limit(1)
    : [];
  if (!row) throw new Error("定投计划保存失败");
  const plan = planRowToPlan(row);
  return {
    ...plan,
    fundName: fund.name,
    assetClass: fund.assetClass as FundAssetClass,
    pendingCount: 0,
    lastExecutedDate: null,
    nextExecutionDate: nextPlanDate(plan, shanghaiToday()),
  };
}

export async function updateFundPlan(userId: number, id: number, input: FundPlanInput): Promise<void> {
  const db = getDb();
  await ensureFund(input.fundCode);
  const [existing] = await db.select().from(fundPlans)
    .where(and(eq(fundPlans.id, id), eq(fundPlans.userId, userId))).limit(1);
  if (!existing) throw new Error("定投计划不存在");
  await db.update(fundPlans).set({
    fundCode: input.fundCode,
    amount: input.amount,
    frequency: input.frequency,
    weekday: input.frequency === "weekly" ? (input.weekday ?? null) : null,
    dayOfMonth: input.frequency === "monthly" ? (input.dayOfMonth ?? null) : null,
    startDate: input.startDate,
    endDate: input.endDate ?? null,
    enabled: input.enabled,
    autoExecute: input.autoExecute,
    platform: input.platform ?? null,
    note: input.note ?? null,
  }).where(and(eq(fundPlans.id, id), eq(fundPlans.userId, userId)));
}

export async function deleteFundPlan(userId: number, id: number): Promise<void> {
  await getDb().delete(fundPlans).where(and(eq(fundPlans.id, id), eq(fundPlans.userId, userId)));
}

export async function addManualFundTransaction(userId: number, input: FundManualTransactionInput): Promise<FundTransaction> {
  const db = getDb();
  const fund = await ensureFund(input.fundCode);
  await syncFundNav(input.fundCode);
  const today = shanghaiToday();
  if (input.date > today) throw new Error("交易日期不能晚于今天");
  const [navRow] = await db.select({ date: fundNavHistory.date, nav: fundNavHistory.nav }).from(fundNavHistory)
    .where(and(eq(fundNavHistory.fundCode, input.fundCode), sql`${fundNavHistory.date} >= ${input.date}`))
    .orderBy(fundNavHistory.date).limit(1);
  if (!navRow) throw new Error("所选日期之后没有已公布的净值");
  const nav = navRow.nav;
  let kind: FundTransactionKind;
  let amount: number;
  let shares: number;
  let fee = input.fee;
  if (input.kind === "buy") {
    if (fee >= input.amount) throw new Error("手续费不能大于等于买入金额");
    const net = input.amount - fee;
    kind = "buy";
    amount = net;
    shares = net / nav;
  } else {
    // 卖出时 amount 表示卖出份额
    shares = input.amount;
    kind = "sell";
    const currentRows = await db.select().from(fundTransactions).where(and(eq(fundTransactions.userId, userId), eq(fundTransactions.fundCode, input.fundCode)));
    const { navByFund } = await navByFundForCodes([input.fundCode]);
    const positions = computeFundPositions(transactionLikes(currentRows), [{
      code: fund.code, name: fund.name, assetClass: fund.assetClass as FundAssetClass, category: fund.category, company: fund.company,
    }], navByFund);
    const held = positions[0]?.shares ?? 0;
    if (shares > held + 1e-9) throw new Error("卖出份额超过当前持有份额");
    amount = shares * nav;
  }
  const result = await db.insert(fundTransactions).values({
    userId,
    fundCode: input.fundCode,
    planId: null,
    scheduledDate: null,
    date: navRow.date,
    kind,
    amount,
    shares,
    nav,
    fee,
    platform: input.platform ?? null,
    note: input.note ?? null,
    source: "manual",
  });
  const insertId = Number((result as unknown as [{ insertId?: number }])[0]?.insertId ?? 0);
  const [row] = await db.select().from(fundTransactions).where(eq(fundTransactions.id, insertId)).limit(1);
  if (!row) throw new Error("交易保存失败");
  return transactionRowToTransaction(row);
}

export async function deleteManualFundTransaction(userId: number, id: number): Promise<void> {
  const db = getDb();
  const [row] = await db.select().from(fundTransactions)
    .where(and(eq(fundTransactions.id, id), eq(fundTransactions.userId, userId))).limit(1);
  if (!row) throw new Error("交易记录不存在");
  if (row.source === "plan") throw new Error("定投计划自动生成的记录不能单独删除，可停用计划");
  await db.delete(fundTransactions).where(eq(fundTransactions.id, id));
}

export async function setFundAllocation(code: string, allocationKey: FundAllocationKey): Promise<void> {
  await ensureFund(code);
  await getDb().update(funds).set({ allocationKey }).where(eq(funds.code, code));
}

/**
 * 把旧版某个分类下尚未拆分到基金的金额转入一只基金账本。
 * 同时减少旧版分类桶里的余额，并增加基金买入记录，分类合计保持不变。
 */
export async function importLegacyCategory(
  userId: number,
  categoryKey: FundAllocationKey,
  code: string,
  amountInput: number,
): Promise<{ ok: true; date: string; nav: number; shares: number; revision: number }> {
  await ensureFund(code);
  await syncFundNav(code);
  const [latestNavRow] = await getDb().select({ date: fundNavHistory.date, nav: fundNavHistory.nav })
    .from(fundNavHistory).where(eq(fundNavHistory.fundCode, code))
    .orderBy(desc(fundNavHistory.date)).limit(1);
  if (!latestNavRow) throw new Error("该基金没有可用净值，暂时无法转入");
  const amount = Math.round(amountInput * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("转入金额必须大于 0");

  const db = getDb();
  const now = new Date();
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(portfolioStates)
      .where(eq(portfolioStates.userId, userId)).limit(1).for("update");
    if (!row) throw new Error("没有找到旧版登记记录，无法转入");
    const payload = portfolioPayloadSchema.parse(JSON.parse(row.payload));
    const available = legacyValueForCategory(payload.holdings, categoryKey);
    if (amount > available + 0.005) {
      throw new Error(`${FUND_ALLOCATION_META[categoryKey].label}旧版未拆分金额不足（剩余 ${available.toFixed(2)}）`);
    }
    const holdings = subtractFromLegacyCategory(payload.holdings, categoryKey, amount);
    const nextPayload = { ...payload, holdings };
    const revision = row.revision + 1;
    const updated = await tx.update(portfolioStates).set({
      payload: JSON.stringify(nextPayload),
      revision,
      updatedAt: now,
    }).where(and(eq(portfolioStates.userId, userId), eq(portfolioStates.revision, row.revision)));
    if ((updated as unknown as [{ affectedRows?: number }])[0]?.affectedRows !== 1) {
      throw new Error("云端版本已变化，请刷新后重试");
    }
    await tx.update(funds).set({ allocationKey: categoryKey }).where(eq(funds.code, code));
    const shares = amount / latestNavRow.nav;
    await tx.insert(fundTransactions).values({
      userId,
      fundCode: code,
      planId: null,
      scheduledDate: null,
      date: latestNavRow.date,
      kind: "buy",
      amount,
      shares,
      nav: latestNavRow.nav,
      fee: 0,
      platform: null,
      note: `旧版${FUND_ALLOCATION_META[categoryKey].label}汇总转入`,
      source: "manual",
      createdAt: now,
    });
    return { ok: true as const, date: latestNavRow.date, nav: latestNavRow.nav, shares, revision };
  });
}

export async function refreshAllFundData(): Promise<void> {
  await refreshFundsAndPlans(null);
}

let fundSchedulerStarted = false;

export function startFundScheduler(): void {
  if (fundSchedulerStarted) return;
  fundSchedulerStarted = true;
  const run = (): void => {
    void refreshAllFundData().catch((error) => log.error("fund scheduler failed", { error: error instanceof Error ? error.message : String(error) }));
  };
  const initial = setTimeout(run, 20_000);
  const interval = setInterval(run, 30 * 60 * 1000);
  initial.unref();
  interval.unref();
}

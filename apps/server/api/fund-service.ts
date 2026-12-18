import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  FUND_ALLOCATION_KEYS,
  FUND_ALLOCATION_META,
  FUND_ASSET_CLASS_LABELS,
  type FundAllocationKey,
  type FundAuditReport,
  type FundAssetClass,
  type FundCategorySummary,
  type FundDashboard,
  type FundInfo,
  type FundManualTransactionInput,
  type FundOpeningPositionInput,
  type FundOpeningPositionsInput,
  type FundPerformancePoint,
  type FundPerformanceSummary,
  type FundPendingOrder,
  type FundPlan,
  type FundPlanHistoryEntry,
  type FundPlanHistorySummary,
  type FundPlanInput,
  type FundPlanView,
  type FundPosition,
  type FundTransaction,
  type FundTransactionKind,
} from "@trader/shared/contracts/fund";
import {
  calculateFundPerformance,
  computeFundPositions,
  inferFundAllocationKey,
  indexNav,
  isUsMarketAssetClass,
  isUsMarketHoliday,
  nextPlanDate,
  planBuyIsConfirming,
  resolvePlanExecutions,
  resolvePendingPlanDates,
  type FundNavPoint,
  type PlanExecution,
  type FundPositionInput,
  type FundTransactionLike,
} from "@trader/shared/fund";
import {
  fundNavHistory,
  fundPlanPendingOrders,
  fundPlanSkips,
  fundPlans,
  fundTransactions,
  funds,
  type FundPlanPendingOrderRow,
  type FundPlanRow,
  type FundRow,
  type FundTransactionRow,
} from "../db/schema";
import { getDb } from "./queries/connection";
import { fetchFundProfile, fetchFullNavHistory, fetchRecentNav, type FundProfile, type FundNavSourcePoint } from "./fund-source";
import { log } from "./lib/logger";
import { applyCashDelta } from "./cash-service";

const PLAN_HISTORY_LIMIT = 120;

function buildPlanHistory(
  plan: FundPlan,
  executions: PlanExecution[],
  transactions: FundTransactionRow[],
  revokedDates: Set<string>,
  pendingOrders: FundPlanPendingOrderRow[],
  unconfirmedTransactionIds: Set<number>,
): { history: FundPlanHistoryEntry[]; historySummary: FundPlanHistorySummary } {
  const executedByScheduled = new Map<string, FundTransactionRow>();
  for (const tx of transactions) {
    if (!tx.scheduledDate) continue;
    const previous = executedByScheduled.get(tx.scheduledDate);
    if (!previous || tx.id > previous.id) executedByScheduled.set(tx.scheduledDate, tx);
  }
  const entries: FundPlanHistoryEntry[] = [];
  const seen = new Set<string>();
  for (const order of pendingOrders) {
    if (executedByScheduled.has(order.scheduledDate)) continue;
    seen.add(order.scheduledDate);
    entries.push({
      scheduledDate: order.scheduledDate,
      status: "confirming",
      amount: order.amount,
      shares: null,
      nav: null,
      date: null,
      transactionId: null,
    });
  }
  const dueStatus = plan.enabled && plan.autoExecute ? "pending" : "skipped";
  for (const execution of executions) {
    if (seen.has(execution.scheduledDate)) continue;
    seen.add(execution.scheduledDate);
    const tx = executedByScheduled.get(execution.scheduledDate);
    entries.push(tx
      ? {
        scheduledDate: execution.scheduledDate,
        status: unconfirmedTransactionIds.has(tx.id) ? "confirming" : "executed",
        amount: tx.amount,
        shares: tx.shares,
        nav: tx.nav,
        date: tx.date,
        transactionId: tx.id,
      }
      : {
        scheduledDate: execution.scheduledDate,
        status: revokedDates.has(execution.scheduledDate) ? "revoked" : dueStatus,
        amount: plan.amount,
        shares: null,
        nav: null,
        date: null,
        transactionId: null,
      });
  }
  for (const [scheduledDate, tx] of executedByScheduled) {
    if (seen.has(scheduledDate)) continue;
    seen.add(scheduledDate);
    entries.push({
      scheduledDate,
      status: unconfirmedTransactionIds.has(tx.id) ? "confirming" : "executed",
      amount: tx.amount,
      shares: tx.shares,
      nav: tx.nav,
      date: tx.date,
      transactionId: tx.id,
    });
  }
  entries.sort((a, b) => b.scheduledDate.localeCompare(a.scheduledDate));
  const executed = entries.filter((entry) => entry.status === "executed");
  const confirming = entries.filter((entry) => entry.status === "confirming");
  const executedAmount = executed.reduce((sum, entry) => sum + entry.amount, 0);
  const confirmingAmount = confirming.reduce((sum, entry) => sum + entry.amount, 0);
  const historySummary: FundPlanHistorySummary = {
    total: entries.length,
    executedCount: executed.length,
    executedAmount,
    confirmingCount: confirming.length,
    confirmingAmount,
    investedAmount: executedAmount + confirmingAmount,
    pendingCount: entries.filter((entry) => entry.status === "pending").length,
    skippedCount: entries.filter((entry) => entry.status === "skipped").length,
    revokedCount: entries.filter((entry) => entry.status === "revoked").length,
    truncated: entries.length > PLAN_HISTORY_LIMIT,
  };
  return { history: entries.slice(0, PLAN_HISTORY_LIMIT), historySummary };
}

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
    source: row.source === "plan" ? "plan" : row.source === "opening" ? "opening" : "manual",
    createdAt: iso(row.createdAt) ?? new Date(0).toISOString(),
  };
}

function pendingOrderRowToPendingOrder(row: FundPlanPendingOrderRow): FundPendingOrder {
  return {
    id: row.id,
    planId: row.planId,
    fundCode: row.fundCode,
    scheduledDate: row.scheduledDate,
    amount: row.amount,
    platform: row.platform,
    note: row.note,
    createdAt: iso(row.createdAt) ?? new Date(0).toISOString(),
  };
}

function dateAfter(date: string, days = 1): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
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

async function insertNavPoints(code: string, points: FundNavSourcePoint[], afterDate?: string, options: { updateExisting?: boolean } = {}): Promise<number> {
  const filtered = points
    .filter((point) => point.date && point.date >= "2014-01-01" && (!afterDate || point.date > afterDate))
    .filter((point) => Number.isFinite(point.nav) && point.nav > 0);
  if (!filtered.length) return 0;
  const db = getDb();
  let inserted = 0;
  for (let index = 0; index < filtered.length; index += 400) {
    const chunk = filtered.slice(index, index + 400);
    const values = chunk.map((point) => ({
      fundCode: code,
      date: point.date,
      nav: point.nav,
      cumulativeNav: point.cumulativeNav ?? null,
      changePercent: point.changePercent ?? null,
      fetchedAt: new Date(),
    }));
    const result = options.updateExisting
      ? await db.insert(fundNavHistory).values(values).onDuplicateKeyUpdate({
        set: {
          cumulativeNav: sql`COALESCE(${fundNavHistory.cumulativeNav}, VALUES(cumulative_nav))`,
          changePercent: sql`COALESCE(${fundNavHistory.changePercent}, VALUES(change_percent))`,
        },
      })
      : await db.insert(fundNavHistory).ignore().values(values);
    inserted += (result as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? chunk.length;
  }
  return inserted;
}

const cumulativeBackfillInflight = new Map<string, Promise<void>>();

/** 为已有净历史补齐累计净值；新基金首次同步会直接带上累计净值。 */
export async function ensureCumulativeNavHistory(code: string): Promise<void> {
  const existing = cumulativeBackfillInflight.get(code);
  if (existing) return existing;
  const promise = (async () => {
    const db = getDb();
    const [counts] = await db.select({
      total: sql<number>`count(*)`,
      missing: sql<number>`sum(case when ${fundNavHistory.cumulativeNav} is null or ${fundNavHistory.cumulativeNav} <= 0 then 1 else 0 end)`,
    }).from(fundNavHistory).where(eq(fundNavHistory.fundCode, code));
    const total = Number(counts?.total ?? 0);
    const missing = Number(counts?.missing ?? 0);
    if (total > 0 && missing === 0) return;
    const fund = await ensureFund(code);
    const points = await fetchFullNavHistory(code, fund.assetClass as FundAssetClass);
    if (!points.length) return;
    await insertNavPoints(code, points, undefined, { updateExisting: true });
    log.info("fund cumulative nav synced", { code, total, missing, fetched: points.length });
  })();
  cumulativeBackfillInflight.set(code, promise);
  try {
    await promise;
  } finally {
    cumulativeBackfillInflight.delete(code);
  }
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
    source: row.source as FundTransaction["source"],
  }));
}

/** 美股 QDII 的定投执行排除 NYSE/Nasdaq 全天休市日；其他基金保持原净值日历。 */
function planNavByDate(points: FundNavPoint[] | undefined, assetClass: FundAssetClass | undefined): Record<string, number> {
  const navByDate = indexNav(points ?? []);
  if (!assetClass || !isUsMarketAssetClass(assetClass)) return navByDate;
  return Object.fromEntries(Object.entries(navByDate).filter(([date]) => !isUsMarketHoliday(date)));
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

async function applyDuePlansForUser(userId: number, today: string): Promise<number> {
  const db = getDb();
  const planRows = await db.select().from(fundPlans).where(eq(fundPlans.userId, userId));
  const plans = planRows
    .filter((row) => Boolean(row.enabled) && Boolean(row.autoExecute))
    .map(planRowToPlan);
  const pendingRows = await db.select().from(fundPlanPendingOrders).where(eq(fundPlanPendingOrders.userId, userId));
  const codes = [...new Set([...planRows.map((row) => row.fundCode), ...pendingRows.map((row) => row.fundCode)])];
  if (!codes.length) return 0;
  const { navByFund } = await navByFundForCodes(codes);
  const fundRows = await db.select({ code: funds.code, assetClass: funds.assetClass }).from(funds)
    .where(inArray(funds.code, codes));
  const fundClassByCode = new Map(fundRows.map((row) => [row.code, row.assetClass as FundAssetClass]));
  const existingRows = await db.select({
    planId: fundTransactions.planId,
    scheduledDate: fundTransactions.scheduledDate,
    kind: fundTransactions.kind,
  }).from(fundTransactions).where(eq(fundTransactions.userId, userId));
  const existingKeys = new Set(existingRows
    .filter((row) => row.planId !== null && row.scheduledDate !== null)
    .map((row) => `${row.planId}|${row.scheduledDate}|${row.kind}`));
  const skipRows = await db.select({
    planId: fundPlanSkips.planId,
    scheduledDate: fundPlanSkips.scheduledDate,
  }).from(fundPlanSkips).where(eq(fundPlanSkips.userId, userId));
  for (const row of skipRows) existingKeys.add(`${row.planId}|${row.scheduledDate}|buy`);

  const pendingToConfirm: { order: FundPlanPendingOrderRow; date: string; nav: number }[] = [];
  const pendingToCleanup: FundPlanPendingOrderRow[] = [];
  for (const order of pendingRows) {
    const key = `${order.planId}|${order.scheduledDate}|buy`;
    const navByDate = planNavByDate(navByFund[order.fundCode], fundClassByCode.get(order.fundCode));
    const navDates = Object.keys(navByDate)
      .filter((date) => Number.isFinite(navByDate[date]) && navByDate[date] > 0)
      .sort();
    const effective = navDates.find((date) => date >= order.scheduledDate && date <= today);
    if (existingKeys.has(key)) {
      pendingToCleanup.push(order);
      existingKeys.add(key);
      continue;
    }
    existingKeys.add(key);
    if (effective) pendingToConfirm.push({ order, date: effective, nav: navByDate[effective] });
  }

  const toInsert: (typeof fundTransactions.$inferInsert)[] = [];
  const toCreatePending: (typeof fundPlanPendingOrders.$inferInsert)[] = [];
  for (const plan of plans) {
    const assetClass = fundClassByCode.get(plan.fundCode);
    const navByDate = planNavByDate(navByFund[plan.fundCode], assetClass);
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
    for (const scheduledDate of resolvePendingPlanDates(plan, navByDate, today)) {
      if (assetClass && isUsMarketAssetClass(assetClass) && isUsMarketHoliday(scheduledDate)) continue;
      const key = `${plan.id}|${scheduledDate}|buy`;
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);
      toCreatePending.push({
        userId,
        planId: plan.id,
        fundCode: plan.fundCode,
        scheduledDate,
        amount: plan.amount,
        platform: plan.platform,
        note: plan.note,
        createdAt: new Date(),
      });
    }
  }
  if (!toInsert.length && !toCreatePending.length && !pendingToConfirm.length && !pendingToCleanup.length) return 0;
  let inserted = 0;
  let confirmed = 0;
  let pendingCreated = 0;
  // 定投确认、交易入账、待确认订单和现金扣款放在同一事务里，避免重复扣款。
  await db.transaction(async (tx) => {
    for (const { order, date, nav } of pendingToConfirm) {
      const deleted = await tx.delete(fundPlanPendingOrders).where(eq(fundPlanPendingOrders.id, order.id));
      const deletedRows = Number((deleted as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? 0);
      if (deletedRows === 0) continue;
      const result = await tx.insert(fundTransactions).ignore().values({
        userId,
        fundCode: order.fundCode,
        planId: order.planId,
        scheduledDate: order.scheduledDate,
        date,
        kind: "buy",
        amount: order.amount,
        shares: order.amount / nav,
        nav,
        fee: 0,
        platform: order.platform,
        note: order.note,
        source: "plan",
        cashApplied: true,
        createdAt: new Date(),
      });
      const affected = Number((result as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? 0);
      if (affected > 0) {
        inserted += 1;
        confirmed += 1;
      } else {
        // 已有同一期交易时，待确认订单的扣款需要退回，避免重复扣款。
        await applyCashDelta(tx, userId, order.amount);
      }
    }
    for (const order of pendingToCleanup) {
      const deleted = await tx.delete(fundPlanPendingOrders).where(eq(fundPlanPendingOrders.id, order.id));
      const deletedRows = Number((deleted as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? 0);
      if (deletedRows > 0) await applyCashDelta(tx, userId, order.amount);
    }
    for (const row of toInsert) {
      const result = await tx.insert(fundTransactions).ignore().values({
        ...row,
        cashApplied: true,
      });
      const affected = Number((result as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? 0);
      if (affected === 0) continue;
      inserted += 1;
      await applyCashDelta(tx, userId, -(row.amount + (row.fee ?? 0)));
    }
    for (const row of toCreatePending) {
      const result = await tx.insert(fundPlanPendingOrders).ignore().values(row);
      const affected = Number((result as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? 0);
      if (affected === 0) continue;
      pendingCreated += 1;
      await applyCashDelta(tx, userId, -row.amount);
    }
  });
  log.info("fund plans executed", { userId, count: inserted, confirmed, pendingCreated });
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
    const pending = await db.select({ code: fundPlanPendingOrders.fundCode }).from(fundPlanPendingOrders).where(eq(fundPlanPendingOrders.userId, userId));
    codes = [...new Set([...plans, ...txs, ...pending].map((row) => row.code))];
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
    const planUsers = await db.selectDistinct({ userId: fundPlans.userId }).from(fundPlans);
    const pendingUsers = await db.selectDistinct({ userId: fundPlanPendingOrders.userId }).from(fundPlanPendingOrders);
    const users = [...new Map([...planUsers, ...pendingUsers].map((row) => [row.userId, row])).values()];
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
  const [planRows, transactionRows, skipRows, pendingRows] = await Promise.all([
    db.select().from(fundPlans).where(eq(fundPlans.userId, userId)).orderBy(fundPlans.id),
    db.select().from(fundTransactions).where(eq(fundTransactions.userId, userId)).orderBy(desc(fundTransactions.date), desc(fundTransactions.id)),
    db.select().from(fundPlanSkips).where(eq(fundPlanSkips.userId, userId)),
    db.select().from(fundPlanPendingOrders).where(eq(fundPlanPendingOrders.userId, userId)).orderBy(desc(fundPlanPendingOrders.scheduledDate), desc(fundPlanPendingOrders.id)),
  ]);
  const codes = [...new Set([...planRows.map((row) => row.fundCode), ...transactionRows.map((row) => row.fundCode), ...pendingRows.map((row) => row.fundCode)])];
  const fundRows = codes.length
    ? await db.select().from(funds).where(inArray(funds.code, codes))
    : [];
  const { navByFund, updatedAt } = await navByFundForCodes(codes);
  const fundInfos = fundRows.map(fundRowToInfo);
  const fundClassByCode = new Map(fundRows.map((row) => [row.code, row.assetClass as FundAssetClass]));
  const fundByCode = new Map(fundRows.map((row) => [row.code, row]));
  const fundInputs: FundPositionInput[] = fundRows.map((row) => ({
    code: row.code,
    name: row.name,
    assetClass: row.assetClass as FundAssetClass,
    allocationKey: normalizeAllocationKey(row.allocationKey, row.name, row.assetClass as FundAssetClass),
    category: row.category,
    company: row.company,
  }));
  const txLikes = transactionLikes(transactionRows);
  const unconfirmedPlanTransactionIds = new Set<number>();
  let confirmingAmount = 0;
  for (const row of transactionRows) {
    if (row.source !== "plan" || row.kind !== "buy") continue;
    const fund = fundByCode.get(row.fundCode);
    if (!fund) continue;
    const confirming = planBuyIsConfirming({
      fundName: fund.name,
      fundCategory: fund.category,
      assetClass: fund.assetClass as FundAssetClass,
      transactionDate: row.date,
      navPoints: navByFund[row.fundCode],
      today,
    });
    if (confirming) {
      unconfirmedPlanTransactionIds.add(row.id);
      confirmingAmount += row.amount + row.fee;
    }
  }
  const confirmingCount = unconfirmedPlanTransactionIds.size;
  const confirmedTxLikes = txLikes.filter((tx) => tx.id === undefined || !unconfirmedPlanTransactionIds.has(tx.id));
  const computedPositions = computeFundPositions(confirmedTxLikes, fundInputs, navByFund);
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
  const dcaInvestedAmount = transactionRows
    .filter((row) => row.source === "plan")
    .reduce((sum, row) => sum + row.amount + row.fee, 0)
    + pendingRows.reduce((sum, row) => sum + row.amount, 0);

  const categoriesWithoutWeight: FundCategorySummary[] = FUND_ALLOCATION_KEYS.map((key) => {
    const categoryFunds = positions.filter((position) => position.allocationKey === key);
    const marketValue = categoryFunds.reduce((sum, position) => sum + position.marketValue, 0);
    return {
      key,
      label: FUND_ALLOCATION_META[key].label,
      target: FUND_ALLOCATION_META[key].target,
      color: FUND_ALLOCATION_META[key].color,
      marketValue,
      weight: 0,
      fundCount: categoryFunds.length,
      profit: categoryFunds.reduce((sum, position) => sum + position.totalPnl, 0),
      funds: categoryFunds,
    };
  });
  const categories = categoriesWithoutWeight.map((category) => ({
    ...category,
    weight: totalMarketValue > 0 ? category.marketValue / totalMarketValue : 0,
  }));

  const performance = calculateFundPerformance(txLikes, navByFund);
  const fundPerformance = Object.fromEntries(positions.map((position) => [
    position.code,
    calculateFundPerformance(
      txLikes.filter((tx) => tx.fundCode === position.code),
      { [position.code]: navByFund[position.code] ?? [] },
    ),
  ]));
  const fundInfoMap = new Map(fundInfos.map((fund) => [fund.code, fund]));
  const revokedByPlan = new Map<number, Set<string>>();
  for (const skip of skipRows) {
    let dates = revokedByPlan.get(skip.planId);
    if (!dates) {
      dates = new Set<string>();
      revokedByPlan.set(skip.planId, dates);
    }
    dates.add(skip.scheduledDate);
  }
  const plans: FundPlanView[] = planRows.map((row) => {
    const plan = planRowToPlan(row);
    const fundInfo = fundInfoMap.get(plan.fundCode);
    const planPendingOrders = pendingRows.filter((order) => order.planId === plan.id);
    const navByDate = planNavByDate(navByFund[plan.fundCode], fundInfo?.assetClass);
    const executions = resolvePlanExecutions(plan, navByDate, today);
    const planTransactions = transactionRows.filter((tx) => tx.planId === plan.id && tx.scheduledDate !== null);
    const handledToday = planPendingOrders.some((order) => order.scheduledDate === today)
      || planTransactions.some((tx) => tx.scheduledDate === today)
      || revokedByPlan.get(plan.id)?.has(today) === true;
    const { history, historySummary } = buildPlanHistory(
      plan,
      executions,
      planTransactions,
      revokedByPlan.get(plan.id) ?? new Set(),
      planPendingOrders,
      unconfirmedPlanTransactionIds,
    );
    const lastExecuted = transactionRows
      .filter((tx) => tx.planId === plan.id && !unconfirmedPlanTransactionIds.has(tx.id))
      .map((tx) => tx.date)
      .sort()
      .at(-1) ?? null;
    let nextExecutionDate = nextPlanDate(plan, handledToday ? dateAfter(today) : today);
    if (nextExecutionDate && fundInfo && isUsMarketAssetClass(fundInfo.assetClass) && plan.frequency === "daily") {
      while (nextExecutionDate && isUsMarketHoliday(nextExecutionDate)) {
        nextExecutionDate = nextPlanDate(plan, dateAfter(nextExecutionDate));
      }
    }
    return {
      ...plan,
      fundName: fundInfo?.name ?? plan.fundCode,
      assetClass: fundInfo?.assetClass ?? "other",
      pendingCount: historySummary.pendingCount,
      lastExecutedDate: lastExecuted,
      nextExecutionDate,
      history,
      historySummary,
    };
  });

  const performancePoints: FundPerformancePoint[] = performance.points;
  const summary: FundPerformanceSummary = performance.summary;
  return {
    asOf: today,
    funds: fundInfos,
    positions,
    plans,
    pendingOrders: pendingRows.map(pendingOrderRowToPendingOrder),
    confirmingAmount,
    confirmingCount,
    dcaInvestedAmount,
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
    categories,
    performance: { points: performancePoints, summary },
    fundPerformance,
    navUpdatedAt: updatedAt,
  };
}

export async function getFundAudit(userId: number): Promise<FundAuditReport> {
  const db = getDb();
  const [transactionRows, pendingRows] = await Promise.all([
    db
      .select()
      .from(fundTransactions)
      .where(eq(fundTransactions.userId, userId))
      .orderBy(desc(fundTransactions.date), desc(fundTransactions.id)),
    db
      .select()
      .from(fundPlanPendingOrders)
      .where(eq(fundPlanPendingOrders.userId, userId))
      .orderBy(desc(fundPlanPendingOrders.scheduledDate), desc(fundPlanPendingOrders.id)),
  ]);
  const codes = [...new Set([
    ...transactionRows.map((row) => row.fundCode),
    ...pendingRows.map((row) => row.fundCode),
  ])];
  const fundRows = codes.length
    ? await db.select().from(funds).where(inArray(funds.code, codes))
    : [];
  return {
    asOf: shanghaiToday(),
    funds: fundRows.map(fundRowToInfo),
    transactions: transactionRows.map(transactionRowToTransaction),
    pendingOrders: pendingRows.map(pendingOrderRowToPendingOrder),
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
    history: [],
    historySummary: {
      total: 0,
      executedCount: 0,
      executedAmount: 0,
      confirmingCount: 0,
      confirmingAmount: 0,
      investedAmount: 0,
      pendingCount: 0,
      skippedCount: 0,
      revokedCount: 0,
      truncated: false,
    },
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
  try {
    await syncFundNav(input.fundCode);
  } catch (error) {
    log.warn("fund nav sync after plan update failed", { code: input.fundCode, error: error instanceof Error ? error.message : String(error) });
  }
  await applyDuePlansForUser(userId, shanghaiToday());
}

export async function deleteFundPlan(userId: number, id: number): Promise<void> {
  const db = getDb();
  await db.transaction(async (tx) => {
    const pending = await tx.select({ amount: fundPlanPendingOrders.amount }).from(fundPlanPendingOrders)
      .where(and(eq(fundPlanPendingOrders.userId, userId), eq(fundPlanPendingOrders.planId, id)));
    const refund = pending.reduce((sum, row) => sum + row.amount, 0);
    await tx.delete(fundPlanPendingOrders).where(and(eq(fundPlanPendingOrders.userId, userId), eq(fundPlanPendingOrders.planId, id)));
    await tx.delete(fundPlanSkips).where(and(eq(fundPlanSkips.userId, userId), eq(fundPlanSkips.planId, id)));
    await tx.delete(fundPlans).where(and(eq(fundPlans.id, id), eq(fundPlans.userId, userId)));
    if (refund > 0) await applyCashDelta(tx, userId, refund);
  });
}

/** 重置计划：删除计划本身以及它自动生成的交易和跳过期记录，保留手动/期初记录与其他计划。 */
export async function resetFundPlan(userId: number, id: number): Promise<void> {
  const db = getDb();
  const [existing] = await db.select({ id: fundPlans.id }).from(fundPlans)
    .where(and(eq(fundPlans.id, id), eq(fundPlans.userId, userId))).limit(1);
  if (!existing) throw new Error("定投计划不存在");
  await db.transaction(async (tx) => {
    const pending = await tx.select({ amount: fundPlanPendingOrders.amount }).from(fundPlanPendingOrders)
      .where(and(eq(fundPlanPendingOrders.userId, userId), eq(fundPlanPendingOrders.planId, id)));
    const planRows = await tx.select({
      amount: fundTransactions.amount,
      fee: fundTransactions.fee,
      cashApplied: fundTransactions.cashApplied,
    }).from(fundTransactions).where(and(
      eq(fundTransactions.userId, userId),
      eq(fundTransactions.planId, id),
      eq(fundTransactions.source, "plan"),
    ));
    const refund = pending.reduce((sum, row) => sum + row.amount, 0) + planRows
      .filter((row) => row.cashApplied)
      .reduce((sum, row) => sum + row.amount + row.fee, 0);
    await tx.delete(fundPlanPendingOrders).where(and(eq(fundPlanPendingOrders.userId, userId), eq(fundPlanPendingOrders.planId, id)));
    await tx.delete(fundTransactions).where(and(
      eq(fundTransactions.userId, userId),
      eq(fundTransactions.planId, id),
      eq(fundTransactions.source, "plan"),
    ));
    await tx.delete(fundPlanSkips).where(and(eq(fundPlanSkips.userId, userId), eq(fundPlanSkips.planId, id)));
    await tx.delete(fundPlans).where(and(eq(fundPlans.id, id), eq(fundPlans.userId, userId)));
    if (refund > 0) await applyCashDelta(tx, userId, refund);
  });
  log.info("fund plan reset", { userId, planId: id });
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

/**
 * 批量补记期初持仓：每笔按期初份额/成本独立记录，用于同一基金在多个平台购买的情况。
 * 净值只同步一次，各笔在同一数据库事务中写入；后续买入/卖出按移动加权平均成本继续计算。
 */
export async function createFundOpeningPositions(userId: number, input: FundOpeningPositionsInput): Promise<FundTransaction[]> {
  const db = getDb();
  await ensureFund(input.fundCode);
  await syncFundNav(input.fundCode);
  const [navRow] = await db.select({ date: fundNavHistory.date, nav: fundNavHistory.nav }).from(fundNavHistory)
    .where(and(eq(fundNavHistory.fundCode, input.fundCode), sql`${fundNavHistory.nav} > 0`))
    .orderBy(desc(fundNavHistory.date)).limit(1);
  if (!navRow) throw new Error("该基金暂无可用净值，无法按持仓金额折算份额");
  return db.transaction(async (tx) => {
    const created: FundTransaction[] = [];
    for (const entry of input.entries) {
      const shares = entry.shares !== undefined ? entry.shares : (entry.marketValue as number) / navRow.nav;
      const result = await tx.insert(fundTransactions).values({
        userId,
        fundCode: input.fundCode,
        planId: null,
        scheduledDate: null,
        date: navRow.date,
        kind: "buy",
        amount: entry.costBasis,
        shares,
        nav: navRow.nav,
        fee: 0,
        platform: entry.platform ?? null,
        note: entry.note ?? null,
        source: "opening",
      });
      const insertId = Number((result as unknown as [{ insertId?: number }])[0]?.insertId ?? 0);
      const [row] = await tx.select().from(fundTransactions).where(eq(fundTransactions.id, insertId)).limit(1);
      if (!row) throw new Error("期初持仓保存失败");
      created.push(transactionRowToTransaction(row));
    }
    return created;
  });
}

/**
 * 补记单笔期初持仓：保留旧接口给已发布客户端。
 */
export async function createFundOpeningPosition(userId: number, input: FundOpeningPositionInput): Promise<FundTransaction> {
  const created = await createFundOpeningPositions(userId, {
    fundCode: input.fundCode,
    entries: [{
      shares: input.shares,
      marketValue: input.marketValue,
      costBasis: input.costBasis,
      platform: input.platform,
      note: input.note,
    }],
  });
  const row = created[0];
  if (!row) throw new Error("期初持仓保存失败");
  return row;
}

export async function deleteManualFundTransaction(userId: number, id: number): Promise<void> {
  const db = getDb();
  const [row] = await db.select().from(fundTransactions)
    .where(and(eq(fundTransactions.id, id), eq(fundTransactions.userId, userId))).limit(1);
  if (!row) throw new Error("交易记录不存在");
  await db.transaction(async (tx) => {
    if (row.source === "plan" && row.planId !== null && row.scheduledDate !== null) {
      await tx.insert(fundPlanSkips).ignore().values({
        userId,
        planId: row.planId,
        scheduledDate: row.scheduledDate,
      });
    }
    await tx.delete(fundTransactions).where(eq(fundTransactions.id, id));
    if (row.source === "plan" && row.cashApplied) {
      await applyCashDelta(tx, userId, row.amount + row.fee);
    }
  });
}

export async function setFundAllocation(code: string, allocationKey: FundAllocationKey): Promise<void> {
  await ensureFund(code);
  await getDb().update(funds).set({ allocationKey }).where(eq(funds.code, code));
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

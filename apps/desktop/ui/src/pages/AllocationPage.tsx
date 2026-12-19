import { useEffect, useRef, useState, type JSX } from "react";
import {
  FUND_ALLOCATION_META,
  type FundAllocationKey, type FundEstimateItem, type FundPlanInput, type FundPlanView,
} from "@trader/shared/contracts/fund";
import { describePlanFrequency } from "@trader/shared/fund";
import { useTraderApi } from "../context";
import { useCashAccount, useFundDashboard, useFundEstimates } from "../hooks";
import {
  formatDateTime, formatMoney, formatNumber, formatPercent, formatSignedMoney, formatWeight, todayShanghai, toneClass,
} from "../format";
import { PageHeader } from "../shell";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { CashAccountPanel } from "../components/CashAccountPanel";
import { FundFlowDrawer } from "../components/FundFlowDrawer";
import { MonthlyReviewPanel } from "../components/MonthlyReviewPanel";
import { PerformancePanel } from "../components/PerformancePanel";

type DrawerState =
  | { mode: "addFund"; initialCategory?: FundAllocationKey }
  | { mode: "plan"; fundCode: string }
  | { mode: "editPlan"; planId: number; fundCode: string }
  | { mode: "manual"; fundCode: string }
  | { mode: "opening"; fundCode: string };

type DeleteState =
  | { kind: "plan"; id: number; title: string; description: string; confirmLabel?: string }
  | { kind: "plan-reset"; id: number; title: string; description: string; confirmLabel?: string }
  | { kind: "transaction"; id: number; title: string; description: string; successMessage?: string; confirmLabel?: string };

type NoticeState = { tone: "success" | "error"; text: string };

function readSelectedFund(): string {
  try { return window.localStorage.getItem("trader-selected-fund") ?? ""; } catch { return ""; }
}

function planInputFromView(plan: FundPlanView, overrides: Partial<FundPlanInput> = {}): FundPlanInput {
  return {
    fundCode: plan.fundCode,
    amount: plan.amount,
    frequency: plan.frequency,
    weekday: plan.weekday ?? null,
    dayOfMonth: plan.dayOfMonth ?? null,
    startDate: plan.startDate,
    endDate: plan.endDate ?? null,
    enabled: plan.enabled,
    autoExecute: plan.autoExecute,
    platform: plan.platform ?? null,
    note: plan.note ?? null,
    ...overrides,
  };
}

function Chevron({ open }: { open: boolean }): JSX.Element {
  return (
    <svg className={`tree-chevron ${open ? "is-open" : ""}`} viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 6l4.5 4.5L12.5 6" />
    </svg>
  );
}

function PlusIcon(): JSX.Element {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M8 3v10M3 8h10" />
    </svg>
  );
}

export function AllocationPage(): JSX.Element {
  const api = useTraderApi();
  const { data, setData, loading, error, reload } = useFundDashboard(api);
  const { data: fundEstimates, reload: reloadEstimates } = useFundEstimates(api);
  const { account: cashAccount, setAccount: setCashAccount, reload: reloadCash, error: cashError } = useCashAccount(api);
  const [selectedCode, setSelectedCode] = useState(readSelectedFund);
  const [cashSelected, setCashSelected] = useState(false);
  const [expanded, setExpanded] = useState<Set<FundAllocationKey>>(new Set());
  const [search, setSearch] = useState("");
  const [detailTab, setDetailTab] = useState<"plans" | "transactions" | null>(null);
  const [drawer, setDrawer] = useState<DrawerState | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DeleteState | null>(null);
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const pendingSelection = useRef<string | null>(null);

  useEffect(() => {
    if (!data) return;
    if (pendingSelection.current) {
      const code = pendingSelection.current;
      const exists = data.funds.some((fund) => fund.code === code) || data.positions.some((position) => position.code === code);
      if (!exists) return;
      pendingSelection.current = null;
      return;
    }
    const available = data.funds.some((fund) => fund.code === selectedCode) || data.positions.some((position) => position.code === selectedCode);
    if (!available) {
      setSelectedCode(data.positions[0]?.code ?? data.funds[0]?.code ?? "");
    }
  }, [data, selectedCode]);

  useEffect(() => {
    try {
      if (selectedCode) window.localStorage.setItem("trader-selected-fund", selectedCode);
      else window.localStorage.removeItem("trader-selected-fund");
    } catch { /* ignore */ }
  }, [selectedCode]);

  useEffect(() => {
    if (!notice || notice.tone !== "success") return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const refresh = async (): Promise<void> => {
    setRefreshing(true);
    setNotice(null);
    try {
      setData(await api.refreshFunds());
      await reloadCash({ silent: true });
      await reloadEstimates({ silent: true });
      setNotice({ tone: "success", text: "已刷新净值并执行到期计划" });
    } catch (cause) {
      setNotice({ tone: "error", text: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setRefreshing(false);
    }
  };

  const changeCategory = async (code: string, category: FundAllocationKey): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      await api.setFundAllocation(code, category);
      setExpanded((prev) => new Set(prev).add(category));
      await reload();
      setNotice({ tone: "success", text: `已把基金移到「${FUND_ALLOCATION_META[category].label}」` });
    } catch (cause) {
      setNotice({ tone: "error", text: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setBusy(false);
    }
  };

  const togglePlan = async (plan: FundPlanView): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      await api.updatePlan(plan.id, planInputFromView(plan, { enabled: !plan.enabled }));
      await reload();
      await reloadCash({ silent: true });
      setNotice({ tone: "success", text: plan.enabled ? "定投计划已停用" : "定投计划已启用" });
    } catch (cause) {
      setNotice({ tone: "error", text: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async (): Promise<void> => {
    if (!pendingDelete || busy) return;
    setBusy(true);
    setNotice(null);
    try {
      if (pendingDelete.kind === "plan") await api.deletePlan(pendingDelete.id);
      else if (pendingDelete.kind === "plan-reset") await api.resetPlan(pendingDelete.id);
      else await api.deleteTransaction(pendingDelete.id);
      setPendingDelete(null);
      await reload();
      await reloadCash({ silent: true });
      setNotice({
        tone: "success",
        text: pendingDelete.kind === "plan-reset"
          ? "定投计划已重置，自动生成的交易已清空"
          : pendingDelete.kind === "plan"
            ? "定投计划已删除，历史交易保留"
            : pendingDelete.successMessage ?? "交易记录已删除，基金账本已重算",
      });
    } catch (cause) {
      setPendingDelete(null);
      setNotice({ tone: "error", text: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setBusy(false);
    }
  };

  const handleDrawerSaved = (code: string, message: string, category: FundAllocationKey, action: "plan" | "manual" | "opening"): void => {
    pendingSelection.current = code;
    setDrawer(null);
    setSearch("");
    setSelectedCode(code);
    setCashSelected(false);
    setExpanded((prev) => new Set(prev).add(category));
    setDetailTab(action === "plan" ? "plans" : "transactions");
    setNotice({ tone: "success", text: message });
    void reload();
    void reloadCash({ silent: true });
  };

  const selectFund = (code: string): void => {
    const position = data?.positions.find((item) => item.code === code);
    pendingSelection.current = null;
    setSelectedCode(code);
    setCashSelected(false);
    setDetailTab(null);
    if (position) setExpanded((prev) => new Set(prev).add(position.allocationKey));
    if (window.matchMedia("(max-width: 900px)").matches) {
      window.setTimeout(() => document.getElementById("fund-detail")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
    }
  };

  const toggleCategory = (key: FundAllocationKey): void => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleDetailTab = (tab: "plans" | "transactions"): void => {
    setDetailTab((prev) => prev === tab ? null : tab);
  };

  const header = (
    <PageHeader
      eyebrow="PORTFOLIO"
      title="资产配置"
      subtitle="按现有分类管理基金账本；选择左侧基金，即可在右侧设置定投、补录交易和查看收益。"
      actions={(
        <>
          <button type="button" className="btn" disabled={!data || refreshing} onClick={() => void refresh()}>
            {refreshing ? "同步中…" : "刷新净值并执行计划"}
          </button>
          <button type="button" className="btn primary" disabled={!data} onClick={() => setDrawer({ mode: "addFund" })}>
            <PlusIcon /> 添加基金
          </button>
        </>
      )}
    />
  );

  if (loading && !data) {
    return <div className="page">{header}<div className="panel loading-panel"><span className="spinner" aria-hidden="true" />正在读取基金账本…</div></div>;
  }
  if (error && !data) {
    return (
      <div className="page">
        {header}
        <div className="panel empty-panel"><div className="error-note">基金账本加载失败：{error}</div><button type="button" className="btn" onClick={() => void reload()}>重试</button></div>
      </div>
    );
  }
  if (!data) return <div className="page">{header}</div>;

  const pendingOrders = data.pendingOrders;
  const pendingOrderAmount = pendingOrders.reduce((sum, order) => sum + order.amount, 0);
  const pendingOrderCount = pendingOrders.length;
  const confirmingAmount = data.confirmingAmount;
  const confirmingCount = data.confirmingCount;
  const totalPendingAmount = pendingOrderAmount + confirmingAmount;
  const totalPendingCount = pendingOrderCount + confirmingCount;
  const totalAssets = data.total.marketValue + totalPendingAmount + (cashAccount?.balance ?? 0);
  const cumulativeInvested = data.total.totalBuyCost + totalPendingAmount;
  const query = search.trim().toLowerCase();
  const visibleCategories = data.categories
    .map((category) => ({
      ...category,
      funds: query ? category.funds.filter((fund) => fund.name.toLowerCase().includes(query) || fund.code.toLowerCase().includes(query)) : category.funds,
    }))
    .filter((category) => !query || category.funds.length > 0);
  const selectedFund = data.funds.find((fund) => fund.code === selectedCode) ?? null;
  const selectedPosition = cashSelected ? null : data.positions.find((position) => position.code === selectedCode) ?? null;
  const selectedPendingOrders = selectedCode ? pendingOrders.filter((order) => order.fundCode === selectedCode) : [];
  const selectedPendingAmount = selectedPendingOrders.reduce((sum, order) => sum + order.amount, 0);
  const selectedPlans = selectedPosition ? data.plans.filter((plan) => plan.fundCode === selectedPosition.code) : [];
  const selectedConfirmingTransactions = selectedPlans.flatMap((plan) =>
    plan.history.filter((entry) => entry.status === "confirming" && entry.transactionId !== null));
  const selectedConfirmingTransactionIds = new Set(selectedConfirmingTransactions
    .map((entry) => entry.transactionId)
    .filter((id): id is number => id !== null));
  const selectedPendingTotalCount = selectedPendingOrders.length + selectedConfirmingTransactions.length;
  const selectedPendingTotalAmount = selectedPendingAmount + selectedConfirmingTransactions.reduce((sum, entry) => sum + entry.amount, 0);
  const selectedTransactions = selectedPosition ? data.transactions.filter((tx) => tx.fundCode === selectedPosition.code) : [];
  const openingTransactions = selectedTransactions.filter((tx) => tx.source === "opening");
  const openingShares = openingTransactions.reduce((sum, tx) => sum + tx.shares, 0);
  const openingCost = openingTransactions.reduce((sum, tx) => sum + tx.amount, 0);
  const openingPlatforms = new Set(openingTransactions.map((tx) => tx.platform?.trim()).filter(Boolean)).size;
  const selectedLatestPoint = selectedPosition ? data.fundPerformance?.[selectedPosition.code]?.points.at(-1) ?? null : null;
  const selectedPerformance = selectedPosition ? data.fundPerformance?.[selectedPosition.code] ?? null : null;
  const selectedAnnualizedReturn = selectedPerformance?.summary.annualizedReturn ?? null;
  const planCountByCode = new Map<string, number>();
  for (const plan of data.plans) planCountByCode.set(plan.fundCode, (planCountByCode.get(plan.fundCode) ?? 0) + 1);
  const activePlans = data.plans.filter((plan) => plan.enabled);
  const pendingTotal = activePlans.reduce((sum, plan) => sum + plan.pendingCount, 0);
  const nextPlanDate = activePlans.map((plan) => plan.nextExecutionDate).filter((value): value is string => Boolean(value)).sort()[0] ?? null;
  const today = todayShanghai();
  const latestPoints = data.funds
    .map((fund) => data.fundPerformance?.[fund.code]?.points.at(-1) ?? null)
    .filter((point): point is NonNullable<typeof point> => point !== null);
  // 正式日收益与组合曲线统一使用“账户日”：QDII 的净值日收益归到下一交易日。
  const latestPortfolioPoint = data.performance.points.at(-1) ?? null;
  const latestPortfolioDate = latestPortfolioPoint?.date ?? null;
  const latestPortfolioFundCount = latestPortfolioDate
    ? latestPoints.filter((point) => point.date === latestPortfolioDate).length
    : 0;
  const officialDailyProfit = latestPortfolioDate === today ? latestPortfolioPoint?.dailyProfit ?? null : null;
  const officialTodayCount = latestPoints.filter((point) => point.date === today).length;
  const latestPointByCode = new Map(data.funds.map((fund) => [fund.code, data.fundPerformance?.[fund.code]?.points.at(-1) ?? null]));
  const estimateItems = (fundEstimates?.asOf === today ? Object.values(fundEstimates.items) : [])
    .filter((item) => latestPointByCode.get(item.code)?.date !== today);
  const estimateByCode: Record<string, FundEstimateItem> = Object.fromEntries(estimateItems.map((item) => [item.code, item]));
  const estimatedCount = estimateItems.length;
  const hasEstimate = estimatedCount > 0;
  const estimatedTotalProfit = estimateItems.reduce((sum, item) => sum + item.estimatedProfit, 0);
  const missingEstimateCount = Math.max(0, data.funds.length - officialTodayCount - estimatedCount);
  const totalDailyProfit = hasEstimate ? (officialDailyProfit ?? 0) + estimatedTotalProfit : officialDailyProfit;
  const nextTradingDayEstimate = fundEstimates?.asOf === today ? fundEstimates.nextTradingDay ?? null : null;
  const partialProfitNote = latestPortfolioDate === today
    && latestPoints.some((point) => point.date === today && point.dailyProfit === null)
    ? " · 部分基金暂无收益额"
    : "";
  const totalDailyProfitNote = latestPortfolioPoint === null
    ? "暂无可用收益记录"
    : hasEstimate
      ? `账户日 ${today} · 已更新 ${officialTodayCount} 只 · 预估 ${estimatedCount} 只${missingEstimateCount > 0 ? ` · 暂无 ${missingEstimateCount} 只` : ""}${partialProfitNote}`
      : latestPortfolioDate === today
        ? `账户日 ${today} · 已更新 ${latestPortfolioFundCount}/${data.funds.length} 只基金${partialProfitNote}`
        : `今日暂无新净值 · 最近账户日 ${latestPortfolioDate}（${latestPortfolioFundCount}/${data.funds.length} 只基金）${latestPortfolioPoint.dailyProfit === null ? "" : `：${formatSignedMoney(latestPortfolioPoint.dailyProfit)}`}`;
  const selectedDailyIsToday = selectedLatestPoint?.date === today;
  const selectedEstimate = selectedDailyIsToday ? null : estimateByCode[selectedPosition?.code ?? ""] ?? null;
  const selectedDailyProfit = selectedDailyIsToday ? selectedLatestPoint?.dailyProfit ?? null : null;
  const selectedDisplayProfit = selectedEstimate ? selectedEstimate.estimatedProfit : selectedDailyProfit;
  const selectedDailyNote = selectedEstimate
    ? `${selectedEstimate.confidence === "index" ? "指数预估" : "参考预估"} · ${selectedEstimate.benchmarkLabel} · ${selectedEstimate.quoteTime}`
    : !selectedLatestPoint
      ? "暂无账户日收益"
      : selectedDailyIsToday
        ? selectedLatestPoint.dailyProfit === null
          ? `账户日 ${selectedLatestPoint.date} · 暂无收益额`
          : `账户日 ${selectedLatestPoint.date}`
        : `今日暂无新净值 · 最近账户日 ${selectedLatestPoint.date}${selectedLatestPoint.dailyProfit === null ? "" : `：${formatSignedMoney(selectedLatestPoint.dailyProfit)}`}`;

  return (
    <div className="page">
      {header}
      {error && <div className="notice-banner error" role="alert"><span>刷新失败：{error}</span></div>}
      {notice && (
        <div className={`notice-banner ${notice.tone}`} role={notice.tone === "error" ? "alert" : "status"}>
          <span>{notice.text}</span>
          <button type="button" className="icon-button notice-close" aria-label="关闭提示" onClick={() => setNotice(null)}>
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
          </button>
        </div>
      )}

      <div className="metric-grid metric-grid-5">
        <div className="metric-card">
          <span>总资产额</span>
          <strong>{formatMoney(totalAssets)}</strong>
          <small>
            基金 {formatMoney(data.total.marketValue)} · 现金 {cashAccount ? formatMoney(cashAccount.balance) : "—"}
            {totalPendingAmount > 0 ? ` · 待确认 ${formatMoney(totalPendingAmount)}` : ""}
          </small>
        </div>
        <div className="metric-card">
          <span>当日总收益{hasEstimate ? <em className="estimate-tag">预估</em> : null}</span>
          <strong className={totalDailyProfit === null ? "" : toneClass(totalDailyProfit)}>{totalDailyProfit === null ? "—" : formatSignedMoney(totalDailyProfit)}</strong>
          <small>{totalDailyProfitNote}</small>
        </div>
        <div className="metric-card">
          <span>基金持仓成本</span>
          <strong>{formatMoney(data.total.costBasis)}</strong>
          <small>
            累计投入 {formatMoney(cumulativeInvested)}
            {totalPendingAmount > 0 ? `（含待确认 ${formatMoney(totalPendingAmount)}）` : ""}
          </small>
        </div>
        <div className="metric-card">
          <span>基金累计收益</span>
          <strong className={toneClass(data.total.totalPnl)}>{formatSignedMoney(data.total.totalPnl)}</strong>
          <small className={toneClass(data.total.totalReturn)}>{formatPercent(data.total.totalReturn)} · 含已卖出 {formatSignedMoney(data.total.realizedPnl)}</small>
        </div>
        <div className="metric-card">
          <span>时间加权收益 TWR</span>
          <strong className={toneClass(data.performance.summary.cumulativeReturn)}>{formatPercent(data.performance.summary.cumulativeReturn)}</strong>
          <small>年化收益率 {data.performance.summary.annualizedReturn === null ? "—" : formatPercent(data.performance.summary.annualizedReturn)} · 同步时间 {formatDateTime(data.navUpdatedAt)}</small>
        </div>
      </div>

      {nextTradingDayEstimate && nextTradingDayEstimate.estimatedCount > 0 && (
        <div className="next-estimate-line">
          <span>下一交易日（{nextTradingDayEstimate.accountDate}）QDII 预估</span>
          <strong className={toneClass(nextTradingDayEstimate.totalEstimatedProfit)}>{formatSignedMoney(nextTradingDayEstimate.totalEstimatedProfit)}</strong>
          <small>仅 QDII · 按 {nextTradingDayEstimate.quoteTime} 估算 · 正式净值更新后以正式为准</small>
        </div>
      )}

      <div className="allocation-performance">
        <PerformancePanel
          performance={data.performance}
          title="总收益曲线"
          subtitle={hasEstimate
            ? `全部基金合并 · 正式曲线截至账户日 ${latestPortfolioDate ?? data.asOf}（未含预估）`
            : `全部基金合并 · 截至账户日 ${latestPortfolioDate ?? data.asOf}`}
          showStats={false}
        />
      </div>

      <MonthlyReviewPanel
        performance={data.performance}
        fundPerformance={data.fundPerformance}
        funds={data.funds}
      />

      <div className="plan-brief">
        <span className="plan-brief-label">定投</span>
        <span>
          {activePlans.length > 0
            ? `启用 ${activePlans.length} 个计划${nextPlanDate ? ` · 下一次 ${nextPlanDate}` : ""}${pendingTotal > 0 ? ` · 待执行 ${pendingTotal} 期` : ""}`
            : "还没有启用的定投计划；选择基金后在右侧创建。"}
          {totalPendingCount > 0 ? ` · 份额待确认 ${totalPendingCount} 期 ${formatMoney(totalPendingAmount)}` : ""}
          {data.dcaInvestedAmount > 0 ? ` · 定投累计投入 ${formatMoney(data.dcaInvestedAmount)}` : ""}
        </span>
      </div>

      <div className="workspace">
        <aside className="panel tree-panel" aria-label="分类与基金">
          <div className="tree-head">
            <div className="tree-title"><strong>分类与基金</strong><span>{data.funds.length} 只基金</span></div>
            <div className="tree-search">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.2" /><path d="M10.2 10.2L14 14" /></svg>
              <input
                type="search"
                aria-label="搜索基金"
                placeholder="搜索基金名称或代码"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              {search && <button type="button" className="icon-button search-clear" aria-label="清空搜索" onClick={() => setSearch("")}>×</button>}
            </div>
          </div>

          <div className="tree-list">
            {visibleCategories.length === 0 ? (
              <div className="tree-empty">
                <span>没有找到匹配的基金</span>
                <button type="button" className="link-button" onClick={() => setSearch("")}>清空搜索</button>
              </div>
            ) : visibleCategories.map((category) => {
              const open = query ? true : expanded.has(category.key);
              const isCashCategory = category.key === "cash";
              const cashBalance = cashAccount?.balance ?? 0;
              const cashTotal = cashBalance + category.marketValue;
              return (
                <div className={`tree-category ${open ? "is-open" : ""}`} key={category.key}>
                  <div className="tree-category-head">
                    <button type="button" className="tree-toggle" aria-expanded={open} onClick={() => toggleCategory(category.key)}>
                      <Chevron open={open} />
                      <span className="tree-dot" style={{ background: category.color }} />
                      <strong>{category.label}</strong>
                    </button>
                    <button type="button" className="tree-add" aria-label={`往${category.label}添加基金`} title={`往${category.label}添加基金`} onClick={() => setDrawer({ mode: "addFund", initialCategory: category.key })}>
                      <PlusIcon />
                    </button>
                  </div>
                  {isCashCategory ? (
                    <div className="tree-category-meta">
                      <span>现金合计</span>
                      <strong>{cashAccount ? formatMoney(cashTotal) : "—"}</strong>
                    </div>
                  ) : (
                    <div className="tree-category-meta">
                      <span>{category.target === null ? "无目标" : `目标 ${category.target}%`} · 占比 {formatWeight(category.weight)}</span>
                      <strong>{formatMoney(category.marketValue)}</strong>
                    </div>
                  )}
                  {open && (
                    <div className="tree-funds">
                      {isCashCategory && (
                        <button
                          type="button"
                          className={`tree-fund cash-account-row ${cashSelected ? "is-active" : ""}`}
                          aria-current={cashSelected ? "true" : undefined}
                          onClick={() => setCashSelected(true)}
                        >
                          <span className="tree-fund-main">
                            <strong>现金账户</strong>
                            <small>定投扣款 · 只做定期校准</small>
                          </span>
                          <span className="tree-fund-value">
                            <strong className={cashAccount && cashAccount.balance < 0 ? "is-negative" : ""}>{cashAccount ? formatMoney(cashAccount.balance) : "—"}</strong>
                            <small>可用现金</small>
                          </span>
                        </button>
                      )}
                      {category.funds.length === 0 ? (
                        !isCashCategory && (
                        <div className="tree-empty compact">
                          <span>该分类暂无基金</span>
                          <button type="button" className="link-button" onClick={() => setDrawer({ mode: "addFund", initialCategory: category.key })}>添加基金</button>
                        </div>
                        )
                      ) : category.funds.map((fund) => {
                        const latest = data.fundPerformance?.[fund.code]?.points.at(-1) ?? null;
                        const rowEstimate = latest && latest.date !== today ? estimateByCode[fund.code] ?? null : null;
                        const rowDailyProfit = latest?.date === today ? latest.dailyProfit ?? null : rowEstimate?.estimatedProfit ?? null;
                        return (
                        <button
                          key={fund.code}
                          type="button"
                          className={`tree-fund ${selectedCode === fund.code && !cashSelected ? "is-active" : ""}`}
                          aria-current={selectedCode === fund.code && !cashSelected ? "true" : undefined}
                          onClick={() => selectFund(fund.code)}
                        >
                          <span className="tree-fund-main">
                            <strong>{fund.name}</strong>
                            <small>{fund.code} · {planCountByCode.get(fund.code) ? `定投 ${planCountByCode.get(fund.code)} 个` : "未设定投"}</small>
                          </span>
                          <span className="tree-fund-value">
                            <strong>{formatMoney(fund.marketValue)}</strong>
                            <small className={toneClass(fund.totalPnl)}>{formatSignedMoney(fund.totalPnl)}</small>
                            <small className={`tree-fund-today ${rowDailyProfit == null ? "" : toneClass(rowDailyProfit)}`}>
                              {rowEstimate
                                ? `预估 ${formatSignedMoney(rowDailyProfit ?? 0)}`
                                : !latest
                                  ? "暂无收益"
                                  : `今日 ${rowDailyProfit == null ? "—" : formatSignedMoney(rowDailyProfit)}`}
                            </small>
                          </span>
                        </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        <section className="panel detail-panel" id="fund-detail">
          {cashSelected ? (
            cashAccount ? (
              <CashAccountPanel account={cashAccount} onChanged={setCashAccount} />
            ) : (
              <div className="detail-empty">
                <div className="empty-icon">¥</div>
                <h2>{cashError ? "现金账户加载失败" : "正在读取现金账户…"}</h2>
                {cashError && <p>{cashError}</p>}
                {cashError && <button type="button" className="btn" onClick={() => void reloadCash()}>重试</button>}
              </div>
            )
          ) : !selectedPosition ? (
            <div className="detail-empty">
              <div className="empty-icon">账</div>
              <h2>{data.funds.length === 0 ? "还没有基金账户" : "从左侧选择一只基金"}</h2>
              <p>{data.funds.length === 0 ? "添加一只基金后设置定投，或先补录已有持仓，账本会按现有分类展示。" : "选中基金后，这里会显示它的收益、定投计划和交易记录。"}</p>
              <button type="button" className="btn primary" onClick={() => setDrawer({ mode: "addFund" })}><PlusIcon /> 添加基金</button>
            </div>
          ) : (
            <>
              <div className="detail-head">
                <div className="detail-identity">
                  <span className="detail-dot" style={{ background: FUND_ALLOCATION_META[selectedPosition.allocationKey].color }} />
                  <div>
                    <h2>{selectedPosition.name}</h2>
                    <span>{selectedPosition.code} · {selectedPosition.assetClassLabel}{selectedPosition.company ? ` · ${selectedPosition.company}` : ""}</span>
                  </div>
                </div>
                <label className="inline-select">
                  <span>归属分类</span>
                  <select value={selectedPosition.allocationKey} disabled={busy} aria-label="归属分类" onChange={(event) => void changeCategory(selectedPosition.code, event.target.value as FundAllocationKey)}>
                    {Object.entries(FUND_ALLOCATION_META).map(([key, meta]) => <option key={key} value={key}>{meta.label}</option>)}
                  </select>
                </label>
              </div>
              <div className="detail-nav">
                <span>最新净值 <strong>{formatNumber(selectedPosition.latestNav, 4)}</strong>{selectedPosition.navDate ? ` · ${selectedPosition.navDate}` : ""}</span>
              </div>

              <div className="stat-grid">
                <div className="stat-card"><span>当前市值</span><strong>{formatMoney(selectedPosition.marketValue)}</strong><small>持有份额 {formatNumber(selectedPosition.shares, 2)}</small></div>
                <div className="stat-card">
                  <span>今日收益{selectedEstimate ? <em className="estimate-tag">预估</em> : null}</span>
                  <strong className={selectedDisplayProfit === null ? "" : toneClass(selectedDisplayProfit)}>
                    {selectedDisplayProfit === null ? "—" : formatSignedMoney(selectedDisplayProfit)}
                  </strong>
                  <small>{selectedDailyNote}</small>
                </div>
                <div className="stat-card"><span>持仓成本</span><strong>{formatMoney(selectedPosition.costBasis)}</strong><small>平均成本 {formatNumber(selectedPosition.avgCost, 4)}</small></div>
                <div className="stat-card">
                  <span>持仓收益</span>
                  <strong className={toneClass(selectedPosition.holdingPnl)}>{formatSignedMoney(selectedPosition.holdingPnl)}</strong>
                  <small className={toneClass(selectedPosition.holdingReturn)}>{formatPercent(selectedPosition.holdingReturn)}</small>
                </div>
                <div className="stat-card"><span>已实现收益</span><strong className={toneClass(selectedPosition.realizedPnl)}>{formatSignedMoney(selectedPosition.realizedPnl)}</strong><small>卖出部分累计</small></div>
                <div className="stat-card"><span>累计收益</span><strong className={toneClass(selectedPosition.totalPnl)}>{formatSignedMoney(selectedPosition.totalPnl)}</strong><small className={toneClass(selectedPosition.totalReturn)}>{formatPercent(selectedPosition.totalReturn)}</small></div>
              </div>

              <div className="fund-performance-panel" id="fund-performance-panel">
                {selectedPerformance ? (
                  <PerformancePanel
                    performance={selectedPerformance}
                    title="收益曲线"
                    subtitle={`${selectedPosition.code} · 单只基金累计收益曲线${selectedAnnualizedReturn === null ? "" : ` · 年化收益率 ${formatPercent(selectedAnnualizedReturn)}`}`}
                    compact
                    showStats={false}
                  />
                ) : (
                  <div className="performance-empty">该基金暂无收益曲线数据。</div>
                )}
              </div>

              <div className="detail-tabs" aria-label="基金账本">
                <button type="button" aria-expanded={detailTab === "plans"} aria-controls="fund-detail-plans" className={detailTab === "plans" ? "active" : ""} onClick={() => toggleDetailTab("plans")}>
                  定投计划 <span className="tab-count">{selectedPlans.length}</span><span className={`tab-caret ${detailTab === "plans" ? "is-open" : ""}`} aria-hidden="true">▾</span>
                </button>
                <button type="button" aria-expanded={detailTab === "transactions"} aria-controls="fund-detail-transactions" className={detailTab === "transactions" ? "active" : ""} onClick={() => toggleDetailTab("transactions")}>
                  交易流水 <span className="tab-count">{selectedTransactions.length}</span><span className={`tab-caret ${detailTab === "transactions" ? "is-open" : ""}`} aria-hidden="true">▾</span>
                </button>
              </div>

              {detailTab === "plans" ? (
                <div className="detail-tab-panel" id="fund-detail-plans">
                  <div className="tab-toolbar">
                    <span>到期按公布净值自动生成买入记录，重复执行不会重复入账。</span>
                    <button type="button" className="btn primary" disabled={!selectedFund || busy} onClick={() => { if (selectedFund) setDrawer({ mode: "plan", fundCode: selectedFund.code }); }}>
                      <PlusIcon /> 新建定投计划
                    </button>
                  </div>
                  {selectedPlans.length === 0 ? (
                    <div className="inline-empty"><strong>这只基金还没有定投计划</strong><span>设置每期金额和频率后，系统会按公布净值自动记账。</span></div>
                  ) : (
                    <div className="plan-items">
                      {selectedPlans.map((plan) => (
                        <div className={`plan-item ${plan.enabled ? "" : "is-off"}`} key={plan.id}>
                          <div className="plan-item-main">
                            <div className="plan-item-amount"><strong>{formatMoney(plan.amount)}</strong><span>{describePlanFrequency(plan)}</span></div>
                            <div className="plan-item-date"><span>下一次</span><strong>{plan.enabled ? plan.nextExecutionDate ?? "已结束" : "已停用"}</strong></div>
                            <div className="plan-item-date"><span>最近执行</span><strong>{plan.lastExecutedDate ?? "—"}</strong></div>
                          </div>
                          <div className="plan-item-side">
                            <div className="plan-item-tags">
                              {plan.enabled ? <span className="tag tag-on">启用</span> : <span className="tag">已停用</span>}
                              {plan.historySummary.confirmingCount > 0 && <span className="tag tag-warn">份额待确认 {plan.historySummary.confirmingCount} 期</span>}
                              {plan.pendingCount > 0 && <span className="tag tag-warn">待执行 {plan.pendingCount} 期</span>}
                              {plan.historySummary.skippedCount > 0 && <span className="tag">未执行 {plan.historySummary.skippedCount} 期</span>}
                              {plan.historySummary.revokedCount > 0 && <span className="tag">已撤销 {plan.historySummary.revokedCount} 期</span>}
                              {!plan.autoExecute && <span className="tag">仅记录</span>}
                            </div>
                            <div className="plan-item-actions">
                              <button type="button" className="btn small" disabled={busy} onClick={() => void togglePlan(plan)}>{plan.enabled ? "停用" : "启用"}</button>
                              <button type="button" className="btn small" disabled={busy} onClick={() => setDrawer({ mode: "editPlan", planId: plan.id, fundCode: plan.fundCode })}>编辑</button>
                              <button type="button" className="btn small danger" disabled={busy} onClick={() => setPendingDelete({
                                kind: "plan-reset",
                                id: plan.id,
                                title: "重置定投计划",
                                description: `重置「${plan.fundName}」的定投计划？将删除该计划、自动生成的全部交易记录和份额待确认的定投，基金份额和收益会重新计算；手工补录、期初持仓和其他计划不受影响。`,
                                confirmLabel: "重置",
                              })}>重置</button>
                              <button type="button" className="btn small danger" disabled={busy} onClick={() => setPendingDelete({
                                kind: "plan",
                                id: plan.id,
                                title: "删除定投计划",
                                description: `删除「${plan.fundName}」的定投计划？已生成的历史交易会保留，尚未确认份额的定投会取消并退回现金，之后不会再自动执行。`,
                              })}>删除</button>
                            </div>
                          </div>
                          {(plan.platform || plan.note) && (
                            <div className="plan-item-note">{[plan.platform, plan.note].filter(Boolean).join(" · ")}</div>
                          )}
                          <details className="plan-history">
                            <summary>
                              <span className="plan-history-title">历史明细</span>
                              <span className="plan-history-meta">
                                已执行 {plan.historySummary.executedCount} 期 · 累计投入 {formatMoney(plan.historySummary.investedAmount)}
                                {plan.historySummary.confirmingCount > 0 ? ` · 份额待确认 ${plan.historySummary.confirmingCount} 期 ${formatMoney(plan.historySummary.confirmingAmount)}` : ""}
                                {plan.historySummary.pendingCount > 0 ? ` · 待执行 ${plan.historySummary.pendingCount} 期` : ""}
                                {plan.historySummary.skippedCount > 0 ? ` · 未执行 ${plan.historySummary.skippedCount} 期` : ""}
                                {plan.historySummary.revokedCount > 0 ? ` · 已撤销 ${plan.historySummary.revokedCount} 期` : ""}
                              </span>
                            </summary>
                            {plan.history.length === 0 ? (
                              <p className="plan-history-empty">还没有可执行的定投期次；开始日期早于今天时，净值公布后会按历史净值补记。</p>
                            ) : (
                              <div className="plan-history-body">
                                <table className="data-table plan-history-table">
                                  <thead>
                                    <tr><th>期次</th><th className="num">金额</th><th>状态</th><th>记账信息</th></tr>
                                  </thead>
                                  <tbody>
                                    {plan.history.map((entry) => (
                                      <tr key={`${entry.scheduledDate}-${entry.transactionId ?? entry.status}`} className={entry.status === "confirming" ? "pending-order-row" : undefined}>
                                        <td>{entry.scheduledDate}</td>
                                        <td className="num">{formatMoney(entry.amount)}</td>
                                        <td>
                                          {entry.status === "executed"
                                            ? <span className="tag tag-on">已执行</span>
                                            : entry.status === "confirming"
                                              ? <span className="tag tag-warn">份额待确认</span>
                                              : entry.status === "pending"
                                                ? <span className="tag tag-warn">待执行</span>
                                                : entry.status === "revoked"
                                                  ? <span className="tag">已撤销</span>
                                                  : <span className="tag">未执行</span>}
                                        </td>
                                        <td>
                                          {entry.status === "executed"
                                            ? `${entry.date ?? "—"}${entry.shares !== null ? ` · ${formatNumber(entry.shares, 4)} 份` : ""}${entry.nav !== null ? ` · 净值 ${formatNumber(entry.nav, 4)}` : ""}`
                                            : entry.status === "confirming"
                                              ? (entry.shares !== null || entry.nav !== null
                                                ? `${entry.date ?? "—"}${entry.shares !== null ? ` · ${formatNumber(entry.shares, 4)} 份` : ""}${entry.nav !== null ? ` · 净值 ${formatNumber(entry.nav, 4)}` : ""}，等待份额确认`
                                                : "已从现金账户扣款，净值公布后确认份额")
                                              : entry.status === "pending"
                                                ? "等待自动补记"
                                                : entry.status === "revoked"
                                                  ? "已撤销，不再自动补记"
                                                  : plan.autoExecute ? "计划已停用" : "自动生成已关闭"}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                                {plan.historySummary.truncated && (
                                  <p className="field-hint">仅展示最近 {plan.history.length} 期，共 {plan.historySummary.total} 期；完整已执行记录可在“交易流水”查看。</p>
                                )}
                              </div>
                            )}
                          </details>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : detailTab === "transactions" ? (
                <div className="detail-tab-panel" id="fund-detail-transactions">
                  <div className="tab-toolbar">
                    <span>期初持仓可添加多笔并分别记录平台；手动、期初和定投记录都可以删除或撤销，撤销定投后该期不会再次自动补记。份额待确认的定投会在净值公布后自动确认。</span>
                    <div className="tab-toolbar-actions">
                      <button type="button" className="btn" disabled={!selectedFund || busy} title="可一次添加多笔，分别记录不同平台" onClick={() => { if (selectedFund) setDrawer({ mode: "opening", fundCode: selectedFund.code }); }}>
                        添加期初持仓
                      </button>
                      <button type="button" className="btn primary" disabled={!selectedFund || busy} onClick={() => { if (selectedFund) setDrawer({ mode: "manual", fundCode: selectedFund.code }); }}>
                        <PlusIcon /> 补录交易
                      </button>
                    </div>
                  </div>
                  {selectedPendingTotalCount > 0 && (
                    <div className="opening-summary pending-summary">
                      <div><span>份额待确认</span><strong>{selectedPendingTotalCount} 笔</strong></div>
                      <div><span>待确认金额</span><strong>{formatMoney(selectedPendingTotalAmount)}</strong></div>
                      <small>已从现金账户扣款，确认份额后自动计入</small>
                    </div>
                  )}
                  {openingTransactions.length > 0 && (
                    <div className="opening-summary">
                      <div><span>期初持仓</span><strong>{openingTransactions.length} 笔</strong></div>
                      <div><span>合计份额</span><strong>{formatNumber(openingShares, 4)}</strong></div>
                      <div><span>合计成本</span><strong>{formatMoney(openingCost)}</strong></div>
                      {openingPlatforms > 0 && <small>{openingPlatforms} 个平台</small>}
                    </div>
                  )}
                  {selectedTransactions.length === 0 && selectedPendingOrders.length === 0 ? (
                    <div className="inline-empty"><strong>还没有交易记录</strong><span>首次建仓、补录买入或卖出都可以从这里记录。</span></div>
                  ) : (
                    <div className="table-wrap fund-account-tx">
                      <table className="data-table">
                        <thead><tr><th>日期</th><th>方向</th><th className="num">金额</th><th className="num">份额</th><th className="num">净值</th><th>来源</th><th /></tr></thead>
                        <tbody>
                          {selectedPendingOrders.map((order) => (
                            <tr key={`pending-${order.id}`} className="pending-order-row">
                              <td>{order.scheduledDate}</td>
                              <td className="is-positive">买入</td>
                              <td className="num">{formatMoney(order.amount)}</td>
                              <td className="num"><span className="tag tag-warn">份额待确认</span></td>
                              <td className="num">—</td>
                              <td>定投 {order.scheduledDate}{order.platform ? ` · ${order.platform}` : ""}{order.note ? ` · ${order.note}` : ""}</td>
                              <td />
                            </tr>
                          ))}
                          {selectedTransactions.map((tx) => {
                            const isOpening = tx.source === "opening";
                            const isPlan = tx.source === "plan";
                            return (
                            <tr key={tx.id}>
                              <td>{tx.date}</td>
                              <td className={isOpening ? "" : tx.kind === "buy" ? "is-positive" : "is-negative"}>{isOpening ? "期初" : tx.kind === "buy" ? "买入" : "卖出"}</td>
                              <td className="num">{isOpening ? `成本 ${formatMoney(tx.amount)}` : formatMoney(tx.amount)}</td>
                              <td className="num">{formatNumber(tx.shares, 4)}</td>
                              <td className="num">{formatNumber(tx.nav, 4)}</td>
                              <td>
                                {isOpening ? "期初持仓" : tx.source === "plan" ? `定投${tx.scheduledDate ? ` ${tx.scheduledDate}` : ""}` : "手动"}
                                {" "}{selectedConfirmingTransactionIds.has(tx.id) && <span className="tag tag-warn">确认中</span>}
                                {tx.platform ? ` · ${tx.platform}` : ""}
                              </td>
                              <td>
                                <button type="button" className="link-button danger" disabled={busy} onClick={() => setPendingDelete({
                                  kind: "transaction",
                                  id: tx.id,
                                  title: isPlan ? "撤销定投记录" : isOpening ? "删除期初持仓" : "删除交易记录",
                                  confirmLabel: isPlan ? "撤销" : "删除",
                                  description: isPlan
                                    ? `撤销 ${tx.scheduledDate ?? tx.date} 这期定投记录？撤销后该期不会再次自动补记，基金账本会重新计算。`
                                    : isOpening
                                      ? "删除这条期初持仓记录？删除后会重新计算这只基金的份额和收益。"
                                      : `删除 ${tx.date} 的手动${tx.kind === "buy" ? "买入" : "卖出"}记录？删除后会重新计算这只基金的份额和收益。`,
                                  successMessage: isPlan
                                    ? "定投记录已撤销，该期不会再次自动补记"
                                    : isOpening ? "期初持仓已删除，基金账本已重算" : "交易记录已删除，基金账本已重算",
                                })}>{isPlan ? "撤销" : "删除"}</button>
                              </td>
                            </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ) : null}
            </>
          )}
        </section>
      </div>

      {drawer && (
        <FundFlowDrawer
          open
          mode={drawer.mode}
          fund={drawer.mode === "editPlan"
            ? data.funds.find((fund) => fund.code === (data.plans.find((plan) => plan.id === drawer.planId)?.fundCode ?? drawer.fundCode)) ?? null
            : drawer.mode === "addFund" ? null : data.funds.find((fund) => fund.code === drawer.fundCode) ?? null}
          plan={drawer.mode === "editPlan" ? data.plans.find((plan) => plan.id === drawer.planId) ?? null : null}
          initialCategory={drawer.mode === "addFund" ? drawer.initialCategory : undefined}
          onClose={() => setDrawer(null)}
          onSaved={handleDrawerSaved}
        />
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        title={pendingDelete?.title ?? ""}
        description={pendingDelete?.description ?? ""}
  confirmLabel={pendingDelete?.confirmLabel ?? "删除"}
        busy={busy}
        onCancel={() => { if (!busy) setPendingDelete(null); }}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

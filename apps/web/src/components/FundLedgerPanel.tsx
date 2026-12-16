import { useMemo, useState, type FormEvent } from "react";
import { PencilLine, Plus, RefreshCw, Trash2 } from "lucide-react";
import { FUND_ASSET_CLASS_LABELS, type FundAssetClass, type FundDashboard, type FundPlanInput } from "@trader/shared/contracts/fund";
import { describePlanFrequency } from "@trader/shared/fund";
import { trpc } from "@/providers/trpc";
import "./FundLedgerPanel.css";

const moneyFormatter = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const formatMoney = (value: number) => `¥${moneyFormatter.format(Number.isFinite(value) ? value : 0)}`;
const formatSignedMoney = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}¥${moneyFormatter.format(Math.abs(Number.isFinite(value) ? value : 0))}`;
const formatPercent = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value * 100).toFixed(2)}%`;
const formatWeight = (value: number) => `${(Math.max(0, value) * 100).toFixed(2)}%`;
const formatNumber = (value: number, digits = 2) => Number.isFinite(value) ? value.toLocaleString("zh-CN", { minimumFractionDigits: digits, maximumFractionDigits: digits }) : "—";
const toneClass = (value: number) => value > 0 ? "fund-positive" : value < 0 ? "fund-negative" : "";

function shanghaiToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

type PlanFormState = {
  fundCode: string;
  amount: string;
  frequency: "daily" | "weekly" | "monthly";
  weekday: string;
  dayOfMonth: string;
  startDate: string;
  endDate: string;
  platform: string;
  note: string;
  enabled: boolean;
  autoExecute: boolean;
};

type ResolvedFund = {
  code: string;
  name: string;
  assetClass: FundAssetClass;
  category?: string;
  latestNav?: number | null;
  navDate?: string | null;
};

type ManualFormState = {
  fundCode: string;
  date: string;
  kind: "buy" | "sell";
  amount: string;
  fee: string;
  platform: string;
  note: string;
};

type PlanView = FundDashboard["plans"][number];

function planInputFromView(plan: PlanView, overrides: Partial<FundPlanInput> = {}): FundPlanInput {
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

function ReturnSparkline({ points }: { points: FundDashboard["performance"]["points"] }) {
  const data = points.slice(-180);
  if (data.length < 2) return <div className="fund-spark-empty">净值更新后生成收益曲线</div>;
  const values = data.map((point) => point.cumulativeReturn * 100);
  const min = Math.min(...values, 0);
  const max = Math.max(...values, 0);
  const span = max - min || 1;
  const width = 720;
  const height = 150;
  const coords = values.map((value, index) => `${(index / (values.length - 1)) * width},${height - ((value - min) / span) * (height - 12) - 6}`).join(" ");
  return (
    <svg className="fund-spark" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label="累计收益率曲线">
      <line x1="0" x2={width} y1={height - ((0 - min) / span) * (height - 12) - 6} y2={height - ((0 - min) / span) * (height - 12) - 6} className="fund-spark-zero" />
      <polyline points={coords} fill="none" stroke="var(--accent)" strokeWidth="2.6" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export default function FundLedgerPanel({ isAuthenticated }: { isAuthenticated: boolean }) {
  const utils = trpc.useUtils();
  const dashboardQuery = trpc.fund.dashboard.useQuery(undefined, {
    enabled: isAuthenticated,
    refetchInterval: isAuthenticated ? 60_000 : false,
    retry: 1,
  });
  const resolve = trpc.fund.resolve.useMutation();
  const refresh = trpc.fund.refresh.useMutation();
  const createPlan = trpc.fund.plan.create.useMutation();
  const updatePlan = trpc.fund.plan.update.useMutation();
  const deletePlan = trpc.fund.plan.delete.useMutation();
  const addTransaction = trpc.fund.transaction.add.useMutation();
  const deleteTransaction = trpc.fund.transaction.delete.useMutation();
  const dashboard = dashboardQuery.data;

  const [resolved, setResolved] = useState<ResolvedFund | null>(null);
  const [resolveError, setResolveError] = useState("");
  const [formMessage, setFormMessage] = useState("");
  const [manualMessage, setManualMessage] = useState("");
  const [editingPlanId, setEditingPlanId] = useState<number | null>(null);
  const [planForm, setPlanForm] = useState<PlanFormState>(() => ({
    fundCode: "",
    amount: "1000",
    frequency: "monthly",
    weekday: "1",
    dayOfMonth: "1",
    startDate: shanghaiToday(),
    endDate: "",
    platform: "",
    note: "",
    enabled: true,
    autoExecute: true,
  }));
  const [manualForm, setManualForm] = useState<ManualFormState>(() => ({
    fundCode: "",
    date: shanghaiToday(),
    kind: "buy",
    amount: "",
    fee: "0",
    platform: "",
    note: "",
  }));

  const latestNavByFund = useMemo(() => new Map((dashboard?.funds ?? []).map((fund) => [fund.code, fund])), [dashboard]);

  const invalidate = async () => {
    await utils.fund.dashboard.invalidate();
  };

  const doResolve = async (code: string): Promise<ResolvedFund> => {
    const result = await resolve.mutateAsync({ code });
    const next: ResolvedFund = {
      code: result.code,
      name: result.name,
      assetClass: result.assetClass,
      category: result.category,
      latestNav: result.latestNav,
      navDate: result.navDate,
    };
    setResolved(next);
    setResolveError("");
    await invalidate();
    return next;
  };

  const handleResolve = async (code: string): Promise<void> => {
    try {
      await doResolve(code);
    } catch (error) {
      setResolved(null);
      setResolveError(error instanceof Error ? error.message : String(error));
    }
  };

  const currentPlanInput = (): FundPlanInput => ({
    fundCode: planForm.fundCode.trim(),
    amount: Number(planForm.amount),
    frequency: planForm.frequency,
    weekday: planForm.frequency === "weekly" ? Number(planForm.weekday) : null,
    dayOfMonth: planForm.frequency === "monthly" ? Number(planForm.dayOfMonth) : null,
    startDate: planForm.startDate,
    endDate: planForm.endDate || null,
    enabled: planForm.enabled,
    autoExecute: planForm.autoExecute,
    platform: planForm.platform.trim() || null,
    note: planForm.note.trim() || null,
  });

  const handlePlanSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setFormMessage("");
    const code = planForm.fundCode.trim();
    if (!/^\d{6}$/.test(code)) {
      setFormMessage("请输入 6 位基金代码");
      return;
    }
    const amount = Number(planForm.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setFormMessage("定投金额必须大于 0");
      return;
    }
    try {
      if (!resolved || resolved.code !== code) await doResolve(code);
      const input = currentPlanInput();
      if (editingPlanId) {
        await updatePlan.mutateAsync({ id: editingPlanId, plan: input });
        setFormMessage("定投计划已更新");
      } else {
        await createPlan.mutateAsync(input);
        setFormMessage("定投计划已创建，到期后会按公布净值自动生成买入");
      }
      setEditingPlanId(null);
      setPlanForm((prev) => ({ ...prev, amount: prev.amount, note: "" }));
      await invalidate();
    } catch (error) {
      setFormMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const handleEditPlan = (plan: PlanView): void => {
    setEditingPlanId(plan.id);
    setResolved({
      code: plan.fundCode,
      name: plan.fundName,
      assetClass: plan.assetClass,
      latestNav: latestNavByFund.get(plan.fundCode)?.latestNav ?? null,
      navDate: latestNavByFund.get(plan.fundCode)?.navDate ?? null,
    });
    setFormMessage("");
    setPlanForm({
      fundCode: plan.fundCode,
      amount: String(plan.amount),
      frequency: plan.frequency,
      weekday: String(plan.weekday ?? 1),
      dayOfMonth: String(plan.dayOfMonth ?? 1),
      startDate: plan.startDate,
      endDate: plan.endDate ?? "",
      platform: plan.platform ?? "",
      note: plan.note ?? "",
      enabled: plan.enabled,
      autoExecute: plan.autoExecute,
    });
  };

  const handlePlanDelete = async (plan: PlanView): Promise<void> => {
    if (!window.confirm(`删除「${plan.fundName}」的定投计划？已生成的买入记录会保留。`)) return;
    try {
      await deletePlan.mutateAsync({ id: plan.id });
      await invalidate();
      if (editingPlanId === plan.id) setEditingPlanId(null);
    } catch (error) {
      setFormMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const handlePlanToggle = async (plan: PlanView): Promise<void> => {
    try {
      await updatePlan.mutateAsync({ id: plan.id, plan: planInputFromView(plan, { enabled: !plan.enabled }) });
      await invalidate();
    } catch (error) {
      setFormMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const handleManualSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setManualMessage("");
    const code = manualForm.fundCode.trim();
    if (!/^\d{6}$/.test(code)) {
      setManualMessage("请输入 6 位基金代码");
      return;
    }
    const amount = Number(manualForm.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setManualMessage(manualForm.kind === "buy" ? "买入金额必须大于 0" : "卖出份额必须大于 0");
      return;
    }
    try {
      if (!resolved || resolved.code !== code) await doResolve(code);
      await addTransaction.mutateAsync({
        fundCode: code,
        date: manualForm.date,
        kind: manualForm.kind,
        amount,
        fee: Number(manualForm.fee) || 0,
        platform: manualForm.platform.trim() || null,
        note: manualForm.note.trim() || null,
      });
      setManualMessage(manualForm.kind === "buy" ? "已按所选日期的公布净值生成买入记录" : "已生成卖出记录");
      setManualForm((prev) => ({ ...prev, amount: "", fee: "0", note: "" }));
      await invalidate();
    } catch (error) {
      setManualMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const handleManualDelete = async (id: number): Promise<void> => {
    if (!window.confirm("删除这条手动交易记录？")) return;
    try {
      await deleteTransaction.mutateAsync({ id });
      await invalidate();
    } catch (error) {
      setManualMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const handleRefresh = async (): Promise<void> => {
    try {
      const data = await refresh.mutateAsync();
      utils.fund.dashboard.setData(undefined, data);
    } catch (error) {
      setFormMessage(error instanceof Error ? error.message : String(error));
    }
  };

  if (!isAuthenticated) {
    return <div className="fund-panel fund-empty">登录后使用基金定投账本：按基金代码识别基金并自动同步净值。</div>;
  }
  if (dashboardQuery.isLoading) {
    return <div className="fund-panel fund-empty">正在读取基金账本…</div>;
  }
  if (dashboardQuery.isError) {
    return (
      <div className="fund-panel fund-empty">
        <p>基金账本加载失败：{dashboardQuery.error.message}</p>
        <button type="button" className="fund-btn" onClick={() => void dashboardQuery.refetch()}>重试</button>
      </div>
    );
  }
  if (!dashboard) {
    return <div className="fund-panel fund-empty">暂无基金账本数据</div>;
  }

  const autoSummary = dashboard.performance.summary;
  const planBusy = createPlan.isPending || updatePlan.isPending || resolve.isPending;

  return (
    <div className="fund-panel">
      <div className="fund-toolbar">
        <div>
          <h2>基金定投账本</h2>
          <p>输入基金代码识别基金；到期按公布净值自动生成买入，不用每天手工录入。</p>
        </div>
        <div className="fund-toolbar-actions">
          <span className="fund-updated">净值更新：{dashboard.navUpdatedAt ? new Date(dashboard.navUpdatedAt).toLocaleString("zh-CN") : "—"}</span>
          <button type="button" className="fund-btn" disabled={refresh.isPending} onClick={() => void handleRefresh()}>
            <RefreshCw size={14} /> {refresh.isPending ? "同步中…" : "刷新净值并执行计划"}
          </button>
        </div>
      </div>

      <div className="fund-metrics">
        <div><span>基金市值</span><strong>{formatMoney(dashboard.total.marketValue)}</strong><small>{dashboard.positions.filter((row) => row.shares > 0).length} 只持仓</small></div>
        <div><span>持仓成本</span><strong>{formatMoney(dashboard.total.costBasis)}</strong><small>累计买入 {formatMoney(dashboard.total.totalBuyCost)}</small></div>
        <div><span>持仓收益</span><strong className={toneClass(dashboard.total.holdingPnl)}>{formatSignedMoney(dashboard.total.holdingPnl)}</strong><small>{formatPercent(dashboard.total.holdingReturn)}</small></div>
        <div><span>累计收益（含已卖出）</span><strong className={toneClass(dashboard.total.totalPnl)}>{formatSignedMoney(dashboard.total.totalPnl)}</strong><small>TWR {formatPercent(autoSummary.cumulativeReturn)}</small></div>
      </div>

      <div className="fund-grid">
        <section className="fund-card fund-wide">
          <div className="fund-card-head">
            <div><strong>资产分类</strong><span>按基金细分到宽基、行业、海外、债券、商品等</span></div>
          </div>
          {dashboard.assetClasses.length === 0 ? <p className="fund-hint">还没有基金持仓。先在下方按代码添加基金或定投计划。</p> : (
            <div className="fund-classes">
              {dashboard.assetClasses.map((item) => (
                <div className="fund-class-row" key={item.assetClass}>
                  <div className="fund-class-name"><strong>{item.label}</strong><span>{item.fundCount} 只基金</span></div>
                  <div className="fund-bar-track"><div className="fund-bar-fill" style={{ width: `${Math.max(1, item.weight * 100)}%` }} /></div>
                  <div className="fund-class-value"><strong>{formatMoney(item.marketValue)}</strong><span>{formatWeight(item.weight)}</span></div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="fund-card fund-wide">
          <div className="fund-card-head">
            <div><strong>累计收益率（时间加权）</strong><span>自动按每日总市值与净买入/卖出计算，剔除申赎影响</span></div>
            <span className={`fund-target ${autoSummary.targetStatus === "on-track" ? "fund-positive" : autoSummary.targetStatus === "behind" ? "fund-negative" : ""}`}>
              {autoSummary.targetStatus === "empty" ? "等待净值" : autoSummary.targetStatus === "baseline" ? "基准日" : autoSummary.targetStatus === "insufficient" ? "不足30天" : autoSummary.targetStatus === "on-track" ? "符合10%年化目标" : "落后10%年化目标"}
            </span>
          </div>
          <ReturnSparkline points={dashboard.performance.points} />
          <div className="fund-perf-foot">
            <span>累计收益 <strong className={toneClass(autoSummary.cumulativeProfit)}>{formatSignedMoney(autoSummary.cumulativeProfit)}</strong></span>
            <span>累计收益率 <strong className={toneClass(autoSummary.cumulativeReturn)}>{formatPercent(autoSummary.cumulativeReturn)}</strong></span>
            <span>年化 <strong className={toneClass(autoSummary.annualizedReturn ?? 0)}>{autoSummary.annualizedReturn === null ? "—" : formatPercent(autoSummary.annualizedReturn)}</strong></span>
            <span>已运行 {autoSummary.elapsedDays} 天</span>
          </div>
        </section>

        <section className="fund-card fund-wide">
          <div className="fund-card-head"><div><strong>持仓基金</strong><span>按最新公布净值估值</span></div></div>
          <div className="fund-table-wrap">
            <table className="fund-table">
              <thead><tr><th>基金</th><th>分类</th><th>份额</th><th>成本净值</th><th>最新净值</th><th>市值</th><th>持仓收益</th><th>累计收益</th></tr></thead>
              <tbody>
                {dashboard.positions.filter((row) => row.shares > 0).map((row) => (
                  <tr key={row.code}>
                    <td><strong>{row.name}</strong><small>{row.code}{row.company ? ` · ${row.company}` : ""}</small></td>
                    <td>{row.assetClassLabel}</td>
                    <td>{formatNumber(row.shares, 2)}</td>
                    <td>{formatNumber(row.avgCost, 4)}</td>
                    <td>{formatNumber(row.latestNav, 4)}<small>{row.navDate}</small></td>
                    <td>{formatMoney(row.marketValue)}</td>
                    <td className={toneClass(row.holdingPnl)}>{formatSignedMoney(row.holdingPnl)}<small>{formatPercent(row.holdingReturn)}</small></td>
                    <td className={toneClass(row.totalPnl)}>{formatSignedMoney(row.totalPnl)}<small>{formatPercent(row.totalReturn)}</small></td>
                  </tr>
                ))}
                {dashboard.positions.filter((row) => row.shares > 0).length === 0 && <tr><td colSpan={8} className="fund-hint">暂无持仓</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <div className="fund-grid">
        <section className="fund-card fund-plan-editor">
          <div className="fund-card-head">
            <div><strong>{editingPlanId ? "编辑定投计划" : "新建定投计划"}</strong><span>每日/每周/每月，按公布净值自动买入</span></div>
            {editingPlanId && <button type="button" className="fund-link" onClick={() => { setEditingPlanId(null); setFormMessage(""); }}>取消编辑</button>}
          </div>
          <form className="fund-form" onSubmit={(event) => void handlePlanSubmit(event)}>
            <div className="fund-field fund-field-code">
              <label htmlFor="fund-plan-code">基金代码</label>
              <div className="fund-code-input">
                <input id="fund-plan-code" value={planForm.fundCode} placeholder="如 040046" inputMode="numeric" maxLength={6} onChange={(event) => { setPlanForm((prev) => ({ ...prev, fundCode: event.target.value })); if (resolved && resolved.code !== event.target.value.trim()) setResolved(null); }} />
                <button type="button" className="fund-btn" disabled={resolve.isPending} onClick={() => void handleResolve(planForm.fundCode.trim())}>识别基金</button>
              </div>
              {resolve.isPending && <small>正在查询基金信息与历史净值…</small>}
              {resolveError && <small className="fund-error">{resolveError}</small>}
              {resolved && (
                <div className="fund-resolved">
                  <strong>{resolved.name}</strong>
                  <span>{FUND_ASSET_CLASS_LABELS[resolved.assetClass]}{resolved.category ? ` · ${resolved.category}` : ""}</span>
                  {resolved.latestNav ? <span>最新净值 {formatNumber(resolved.latestNav, 4)}（{resolved.navDate}）</span> : <span>货币基金按 1 元净值记账</span>}
                </div>
              )}
            </div>
            <div className="fund-field">
              <label htmlFor="fund-plan-amount">每期金额</label>
              <input id="fund-plan-amount" value={planForm.amount} inputMode="decimal" onChange={(event) => setPlanForm((prev) => ({ ...prev, amount: event.target.value }))} />
            </div>
            <div className="fund-field">
              <label htmlFor="fund-plan-frequency">频率</label>
              <select id="fund-plan-frequency" value={planForm.frequency} onChange={(event) => setPlanForm((prev) => ({ ...prev, frequency: event.target.value as PlanFormState["frequency"] }))}>
                <option value="daily">每个交易日</option>
                <option value="weekly">每周</option>
                <option value="monthly">每月</option>
              </select>
            </div>
            {planForm.frequency === "weekly" && (
              <div className="fund-field">
                <label htmlFor="fund-plan-weekday">星期</label>
                <select id="fund-plan-weekday" value={planForm.weekday} onChange={(event) => setPlanForm((prev) => ({ ...prev, weekday: event.target.value }))}>
                  {[1, 2, 3, 4, 5].map((day) => <option key={day} value={String(day)}>{["", "周一", "周二", "周三", "周四", "周五"][day]}</option>)}
                </select>
              </div>
            )}
            {planForm.frequency === "monthly" && (
              <div className="fund-field">
                <label htmlFor="fund-plan-day">每月日期</label>
                <input id="fund-plan-day" type="number" min={1} max={28} value={planForm.dayOfMonth} onChange={(event) => setPlanForm((prev) => ({ ...prev, dayOfMonth: event.target.value }))} />
              </div>
            )}
            <div className="fund-field">
              <label htmlFor="fund-plan-start">开始日期</label>
              <input id="fund-plan-start" type="date" value={planForm.startDate} onChange={(event) => setPlanForm((prev) => ({ ...prev, startDate: event.target.value }))} />
            </div>
            <div className="fund-field">
              <label htmlFor="fund-plan-end">结束日期（可选）</label>
              <input id="fund-plan-end" type="date" value={planForm.endDate} onChange={(event) => setPlanForm((prev) => ({ ...prev, endDate: event.target.value }))} />
            </div>
            <div className="fund-field">
              <label htmlFor="fund-plan-platform">平台（可选）</label>
              <input id="fund-plan-platform" value={planForm.platform} placeholder="支付宝 / 天天基金 / 券商" onChange={(event) => setPlanForm((prev) => ({ ...prev, platform: event.target.value }))} />
            </div>
            <div className="fund-field fund-field-note">
              <label htmlFor="fund-plan-note">备注（可选）</label>
              <input id="fund-plan-note" value={planForm.note} onChange={(event) => setPlanForm((prev) => ({ ...prev, note: event.target.value }))} />
            </div>
            <label className="fund-check"><input type="checkbox" checked={planForm.autoExecute} onChange={(event) => setPlanForm((prev) => ({ ...prev, autoExecute: event.target.checked }))} />到期自动生成买入</label>
            <label className="fund-check"><input type="checkbox" checked={planForm.enabled} onChange={(event) => setPlanForm((prev) => ({ ...prev, enabled: event.target.checked }))} />启用计划</label>
            <div className="fund-form-actions">
              <button type="submit" className="fund-btn fund-primary" disabled={planBusy}><Plus size={14} /> {planBusy ? "处理中…" : editingPlanId ? "保存计划" : "创建计划"}</button>
              {formMessage && <span className={formMessage.includes("失败") || formMessage.includes("请输入") || formMessage.includes("必须") ? "fund-error" : "fund-ok"}>{formMessage}</span>}
            </div>
          </form>
        </section>

        <section className="fund-card fund-plans">
          <div className="fund-card-head"><div><strong>定投计划</strong><span>已启用 {dashboard.plans.filter((plan) => plan.enabled).length} 个</span></div></div>
          {dashboard.plans.length === 0 ? <p className="fund-hint">还没有计划。</p> : (
            <div className="fund-plan-list">
              {dashboard.plans.map((plan) => (
                <div className={`fund-plan ${plan.enabled ? "" : "fund-plan-off"}`} key={plan.id}>
                  <div className="fund-plan-main">
                    <div><strong>{plan.fundName}</strong><small>{plan.fundCode} · {FUND_ASSET_CLASS_LABELS[plan.assetClass]}</small></div>
                    <div className="fund-plan-amount"><strong>{formatMoney(plan.amount)}</strong><span>{describePlanFrequency(plan)}</span></div>
                  </div>
                  <div className="fund-plan-meta">
                    <span>开始 {plan.startDate}</span>
                    <span>下一计划 {plan.nextExecutionDate ?? "已结束"}</span>
                    <span>最近执行 {plan.lastExecutedDate ?? "—"}</span>
                    {plan.pendingCount > 0 && <span className="fund-warn">待执行 {plan.pendingCount} 期</span>}
                    {plan.platform && <span>{plan.platform}</span>}
                    {!plan.autoExecute && <span>仅记录不自动买入</span>}
                  </div>
                  <div className="fund-plan-actions">
                    <button type="button" className="fund-btn fund-btn-sm" onClick={() => void handlePlanToggle(plan)}>{plan.enabled ? "停用" : "启用"}</button>
                    <button type="button" className="fund-btn fund-btn-sm" onClick={() => handleEditPlan(plan)}><PencilLine size={12} />编辑</button>
                    <button type="button" className="fund-btn fund-btn-sm fund-danger" onClick={() => void handlePlanDelete(plan)}><Trash2 size={12} />删除</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <div className="fund-grid">
        <section className="fund-card">
          <div className="fund-card-head"><div><strong>手动补录一次买入/卖出</strong><span>日常定投不用填；只用于首次建仓、补录或卖出</span></div></div>
          <form className="fund-form fund-form-compact" onSubmit={(event) => void handleManualSubmit(event)}>
            <div className="fund-field">
              <label htmlFor="fund-manual-code">基金代码</label>
              <input id="fund-manual-code" value={manualForm.fundCode} placeholder="6 位代码" maxLength={6} inputMode="numeric" onChange={(event) => setManualForm((prev) => ({ ...prev, fundCode: event.target.value }))} />
            </div>
            <div className="fund-field">
              <label htmlFor="fund-manual-date">日期（按该日或下一交易日净值）</label>
              <input id="fund-manual-date" type="date" value={manualForm.date} onChange={(event) => setManualForm((prev) => ({ ...prev, date: event.target.value }))} />
            </div>
            <div className="fund-field">
              <label htmlFor="fund-manual-kind">方向</label>
              <select id="fund-manual-kind" value={manualForm.kind} onChange={(event) => setManualForm((prev) => ({ ...prev, kind: event.target.value as "buy" | "sell" }))}>
                <option value="buy">买入</option>
                <option value="sell">卖出</option>
              </select>
            </div>
            <div className="fund-field">
              <label htmlFor="fund-manual-amount">{manualForm.kind === "buy" ? "买入金额（含手续费）" : "卖出份额"}</label>
              <input id="fund-manual-amount" value={manualForm.amount} inputMode="decimal" onChange={(event) => setManualForm((prev) => ({ ...prev, amount: event.target.value }))} />
            </div>
            <div className="fund-field">
              <label htmlFor="fund-manual-fee">手续费</label>
              <input id="fund-manual-fee" value={manualForm.fee} inputMode="decimal" onChange={(event) => setManualForm((prev) => ({ ...prev, fee: event.target.value }))} />
            </div>
            <div className="fund-field">
              <label htmlFor="fund-manual-platform">平台（可选）</label>
              <input id="fund-manual-platform" value={manualForm.platform} onChange={(event) => setManualForm((prev) => ({ ...prev, platform: event.target.value }))} />
            </div>
            <div className="fund-field fund-field-note">
              <label htmlFor="fund-manual-note">备注（可选）</label>
              <input id="fund-manual-note" value={manualForm.note} onChange={(event) => setManualForm((prev) => ({ ...prev, note: event.target.value }))} />
            </div>
            <div className="fund-form-actions">
              <button type="submit" className="fund-btn fund-primary" disabled={addTransaction.isPending}>{addTransaction.isPending ? "提交中…" : "保存交易"}</button>
              {manualMessage && <span className={manualMessage.includes("已") ? "fund-ok" : "fund-error"}>{manualMessage}</span>}
            </div>
          </form>
        </section>

        <section className="fund-card">
          <div className="fund-card-head"><div><strong>最近交易</strong><span>计划自动买入标记为“定投”，手动补录标记为“手动”</span></div></div>
          <div className="fund-table-wrap fund-tx-wrap">
            <table className="fund-table fund-tx-table">
              <thead><tr><th>日期</th><th>基金</th><th>方向</th><th>金额</th><th>份额</th><th>净值</th><th>来源</th><th /></tr></thead>
              <tbody>
                {dashboard.transactions.slice(0, 60).map((tx) => (
                  <tr key={tx.id}>
                    <td>{tx.date}</td>
                    <td>{latestNavByFund.get(tx.fundCode)?.name ?? tx.fundCode}<small>{tx.fundCode}{tx.platform ? ` · ${tx.platform}` : ""}</small></td>
                    <td className={tx.kind === "buy" ? "fund-buy" : "fund-sell"}>{tx.kind === "buy" ? "买入" : "卖出"}</td>
                    <td>{formatMoney(tx.amount)}</td>
                    <td>{formatNumber(tx.shares, 4)}</td>
                    <td>{formatNumber(tx.nav, 4)}</td>
                    <td>{tx.source === "plan" ? `定投${tx.scheduledDate ? ` ${tx.scheduledDate}` : ""}` : "手动"}</td>
                    <td>{tx.source === "manual" && <button type="button" className="fund-link fund-danger" onClick={() => void handleManualDelete(tx.id)}>删除</button>}</td>
                  </tr>
                ))}
                {dashboard.transactions.length === 0 && <tr><td colSpan={8} className="fund-hint">暂无交易记录</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

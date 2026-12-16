import { useState, type FormEvent, type JSX } from "react";
import {
  FUND_ALLOCATION_META, FUND_ASSET_CLASS_LABELS,
  type FundAllocationKey, type FundInfo, type FundPlanInput, type FundPlanView,
} from "@trader/shared/contracts/fund";
import { describePlanFrequency } from "@trader/shared/fund";
import { useTraderApi } from "../context";
import { useFundDashboard } from "../hooks";
import { formatMoney, formatNumber, todayShanghai } from "../format";
import { PageHeader } from "../shell";

type PlanFormState = {
  fundCode: string;
  allocationKey: FundAllocationKey;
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

type ManualFormState = {
  fundCode: string;
  allocationKey: FundAllocationKey;
  date: string;
  kind: "buy" | "sell";
  amount: string;
  fee: string;
  platform: string;
  note: string;
};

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

export function PlansPage(): JSX.Element {
  const api = useTraderApi();
  const { data, setData, loading, error, reload } = useFundDashboard(api);
  const [resolved, setResolved] = useState<FundInfo | null>(null);
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState("");
  const [planMessage, setPlanMessage] = useState("");
  const [planError, setPlanError] = useState("");
  const [manualMessage, setManualMessage] = useState("");
  const [manualError, setManualError] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<number | null>(null);
  const [manualFund, setManualFund] = useState<FundInfo | null>(null);
  const [planForm, setPlanForm] = useState<PlanFormState>(() => ({
    fundCode: "", allocationKey: "nasdaq", amount: "1000", frequency: "monthly",
    weekday: "1", dayOfMonth: "1", startDate: todayShanghai(), endDate: "",
    platform: "", note: "", enabled: true, autoExecute: true,
  }));
  const [manualForm, setManualForm] = useState<ManualFormState>(() => ({
    fundCode: "", allocationKey: "nasdaq", date: todayShanghai(), kind: "buy",
    amount: "", fee: "0", platform: "", note: "",
  }));

  const resolve = async (code: string): Promise<FundInfo> => {
    if (!/^\d{6}$/.test(code)) throw new Error("请输入 6 位基金代码");
    setResolving(true);
    setResolveError("");
    try {
      const fund = await api.resolveFund(code);
      setResolved(fund);
      return fund;
    } catch (cause) {
      setResolved(null);
      const message = cause instanceof Error ? cause.message : String(cause);
      setResolveError(message);
      throw cause;
    } finally {
      setResolving(false);
    }
  };

  const refresh = async (): Promise<void> => {
    setRefreshing(true);
    setPlanError("");
    try {
      setData(await api.refreshFunds());
    } catch (cause) {
      setPlanError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRefreshing(false);
    }
  };

  const submitPlan = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setPlanError("");
    setPlanMessage("");
    const code = planForm.fundCode.trim();
    const amount = Number(planForm.amount);
    if (!/^\d{6}$/.test(code)) {
      setPlanError("请输入 6 位基金代码");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setPlanError("每期金额必须大于 0");
      return;
    }
    setBusy(true);
    try {
      let fund = resolved && resolved.code === code ? resolved : await resolve(code);
      if (fund.allocationKey !== planForm.allocationKey) {
        await api.setFundAllocation(code, planForm.allocationKey);
        fund = { ...fund, allocationKey: planForm.allocationKey };
        setResolved(fund);
      }
      const input: FundPlanInput = {
        fundCode: code,
        amount,
        frequency: planForm.frequency,
        weekday: planForm.frequency === "weekly" ? Number(planForm.weekday) : null,
        dayOfMonth: planForm.frequency === "monthly" ? Number(planForm.dayOfMonth) : null,
        startDate: planForm.startDate,
        endDate: planForm.endDate || null,
        enabled: planForm.enabled,
        autoExecute: planForm.autoExecute,
        platform: planForm.platform.trim() || null,
        note: planForm.note.trim() || null,
      };
      if (editingPlanId) {
        await api.updatePlan(editingPlanId, input);
        setPlanMessage("定投计划已更新");
      } else {
        await api.createPlan(input);
        setPlanMessage("定投计划已创建；到期后会按最新公布净值生成买入记录");
      }
      setEditingPlanId(null);
      setPlanForm((prev) => ({ ...prev, note: "" }));
      await reload();
    } catch (cause) {
      setPlanError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const editPlan = (plan: NonNullable<typeof data>["plans"][number]): void => {
    const fund = data?.funds.find((item) => item.code === plan.fundCode) ?? null;
    setEditingPlanId(plan.id);
    setResolved(fund);
    setPlanError("");
    setPlanMessage("");
    setPlanForm({
      fundCode: plan.fundCode,
      allocationKey: fund?.allocationKey ?? "nasdaq",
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
    document.getElementById("plan-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const togglePlan = async (plan: NonNullable<typeof data>["plans"][number]): Promise<void> => {
    setPlanError("");
    try {
      await api.updatePlan(plan.id, planInputFromView(plan, { enabled: !plan.enabled }));
      await reload();
    } catch (cause) {
      setPlanError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const removePlan = async (plan: NonNullable<typeof data>["plans"][number]): Promise<void> => {
    if (!window.confirm(`删除「${plan.fundName}」的定投计划？已生成的买入记录会保留。`)) return;
    setPlanError("");
    try {
      await api.deletePlan(plan.id);
      if (editingPlanId === plan.id) setEditingPlanId(null);
      await reload();
    } catch (cause) {
      setPlanError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const submitManual = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setManualError("");
    setManualMessage("");
    const code = manualForm.fundCode.trim();
    const amount = Number(manualForm.amount);
    if (!/^\d{6}$/.test(code)) {
      setManualError("请输入 6 位基金代码");
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setManualError(manualForm.kind === "buy" ? "买入金额必须大于 0" : "卖出份额必须大于 0");
      return;
    }
    setBusy(true);
    try {
      const fund = await api.resolveFund(code);
      if (fund.allocationKey !== manualForm.allocationKey) await api.setFundAllocation(code, manualForm.allocationKey);
      await api.addTransaction({
        fundCode: code,
        date: manualForm.date,
        kind: manualForm.kind,
        amount,
        fee: Number(manualForm.fee) || 0,
        platform: manualForm.platform.trim() || null,
        note: manualForm.note.trim() || null,
      });
      setManualMessage(manualForm.kind === "buy" ? "已按所选日期或下一交易日公布净值生成买入记录" : "已生成卖出记录");
      setManualForm((prev) => ({ ...prev, amount: "", fee: "0", note: "" }));
      await reload();
    } catch (cause) {
      setManualError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  const header = (
    <PageHeader
      eyebrow="DCA PLANS"
      title="定投计划"
      subtitle="按基金代码设置定投：选定归属的现有分类、金额和频率；到期后系统按公布净值自动记账。"
      actions={<button type="button" className="btn" disabled={refreshing} onClick={() => void refresh()}>{refreshing ? "同步中…" : "刷新净值并执行计划"}</button>}
    />
  );

  if (loading && !data) return <div className="page">{header}<div className="panel empty-panel">正在读取计划…</div></div>;
  if (error && !data) {
    return (
      <div className="page">
        {header}
        <div className="panel empty-panel"><div className="error-note">{error}</div><button type="button" className="btn" onClick={() => void reload()}>重试</button></div>
      </div>
    );
  }
  if (!data) return <div className="page">{header}</div>;

  const plans = [...data.plans].sort((a, b) => {
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
    return (a.nextExecutionDate ?? "9999-12-31").localeCompare(b.nextExecutionDate ?? "9999-12-31");
  });
  const activePlans = plans.filter((plan) => plan.enabled);
  const pendingTotal = plans.reduce((sum, plan) => sum + plan.pendingCount, 0);
  const nextPlan = activePlans.find((plan) => plan.nextExecutionDate)?.nextExecutionDate ?? null;
  const categoryOf = (code: string): FundAllocationKey | null => data.funds.find((fund) => fund.code === code)?.allocationKey ?? null;

  return (
    <div className="page">
      {header}
      {actionOrError(error, planError)}

      <div className="metric-grid metric-grid-4">
        <div className="metric-card"><span>定投计划</span><strong>{plans.length}</strong><small>{activePlans.length} 个启用</small></div>
        <div className="metric-card"><span>下一个执行日</span><strong>{nextPlan ?? "—"}</strong><small>到期自动按净值记账</small></div>
        <div className="metric-card"><span>待执行期数</span><strong>{pendingTotal}</strong><small>点上方按钮可立即刷新执行</small></div>
        <div className="metric-card"><span>基金账户</span><strong>{data.funds.length}</strong><small>每只基金独立账本</small></div>
      </div>

      <div className="two-col">
        <section className="panel" id="plan-form">
          <div className="panel-head">
            <div><h3>{editingPlanId ? "编辑定投计划" : "创建定投计划"}</h3><span className="muted">输入基金代码 → 识别基金 → 选择所属现有分类</span></div>
            {editingPlanId && <button type="button" className="link-button" onClick={() => { setEditingPlanId(null); setPlanError(""); setPlanMessage(""); }}>取消编辑</button>}
          </div>
          <form className="form-grid" onSubmit={(event) => void submitPlan(event)}>
            <div className="field field-wide">
              <label htmlFor="plan-code">基金代码</label>
              <div className="input-row">
                <input
                  id="plan-code"
                  value={planForm.fundCode}
                  placeholder="例如 040046"
                  inputMode="numeric"
                  maxLength={6}
                  onChange={(event) => {
                    setPlanForm((prev) => ({ ...prev, fundCode: event.target.value }));
                    if (resolved && resolved.code !== event.target.value.trim()) setResolved(null);
                  }}
                />
                <button type="button" className="btn" disabled={resolving || busy} onClick={() => { void resolve(planForm.fundCode.trim()).then((fund) => setPlanForm((prev) => ({ ...prev, allocationKey: fund.allocationKey }))).catch(() => undefined); }}>
                  {resolving ? "查询中…" : "识别基金"}
                </button>
              </div>
              {resolveError && <div className="error-note">{resolveError}</div>}
              {resolved && (
                <div className="resolved-fund">
                  <strong>{resolved.name}</strong>
                  <span>{FUND_ASSET_CLASS_LABELS[resolved.assetClass]}{resolved.company ? ` · ${resolved.company}` : ""}</span>
                  <span>{resolved.latestNav ? `最新净值 ${formatNumber(resolved.latestNav, 4)}（${resolved.navDate ?? "—"}）` : "货币基金按 1 元净值记账"}</span>
                </div>
              )}
            </div>

            <div className="field">
              <label htmlFor="plan-category">所属现有分类</label>
              <select id="plan-category" value={planForm.allocationKey} onChange={(event) => setPlanForm((prev) => ({ ...prev, allocationKey: event.target.value as FundAllocationKey }))}>
                {Object.entries(FUND_ALLOCATION_META).map(([key, meta]) => <option key={key} value={key}>{meta.label}{meta.target === null ? "" : `（目标 ${meta.target}%）`}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="plan-amount">每期金额</label>
              <input id="plan-amount" value={planForm.amount} inputMode="decimal" onChange={(event) => setPlanForm((prev) => ({ ...prev, amount: event.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="plan-frequency">频率</label>
              <select id="plan-frequency" value={planForm.frequency} onChange={(event) => setPlanForm((prev) => ({ ...prev, frequency: event.target.value as PlanFormState["frequency"] }))}>
                <option value="daily">每个交易日</option>
                <option value="weekly">每周</option>
                <option value="monthly">每月</option>
              </select>
            </div>
            {planForm.frequency === "weekly" && (
              <div className="field">
                <label htmlFor="plan-weekday">星期</label>
                <select id="plan-weekday" value={planForm.weekday} onChange={(event) => setPlanForm((prev) => ({ ...prev, weekday: event.target.value }))}>
                  {[1, 2, 3, 4, 5].map((day) => <option key={day} value={String(day)}>{["", "周一", "周二", "周三", "周四", "周五"][day]}</option>)}
                </select>
              </div>
            )}
            {planForm.frequency === "monthly" && (
              <div className="field">
                <label htmlFor="plan-day">每月日期</label>
                <input id="plan-day" type="number" min={1} max={28} value={planForm.dayOfMonth} onChange={(event) => setPlanForm((prev) => ({ ...prev, dayOfMonth: event.target.value }))} />
              </div>
            )}
            <div className="field">
              <label htmlFor="plan-start">开始日期</label>
              <input id="plan-start" type="date" value={planForm.startDate} onChange={(event) => setPlanForm((prev) => ({ ...prev, startDate: event.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="plan-end">结束日期（可选）</label>
              <input id="plan-end" type="date" value={planForm.endDate} onChange={(event) => setPlanForm((prev) => ({ ...prev, endDate: event.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="plan-platform">平台（可选）</label>
              <input id="plan-platform" value={planForm.platform} placeholder="支付宝 / 天天基金 / 券商" onChange={(event) => setPlanForm((prev) => ({ ...prev, platform: event.target.value }))} />
            </div>
            <div className="field field-wide">
              <label htmlFor="plan-note">备注（可选）</label>
              <input id="plan-note" value={planForm.note} onChange={(event) => setPlanForm((prev) => ({ ...prev, note: event.target.value }))} />
            </div>
            <div className="form-checks">
              <label className="check"><input type="checkbox" checked={planForm.autoExecute} onChange={(event) => setPlanForm((prev) => ({ ...prev, autoExecute: event.target.checked }))} />到期自动生成买入</label>
              <label className="check"><input type="checkbox" checked={planForm.enabled} onChange={(event) => setPlanForm((prev) => ({ ...prev, enabled: event.target.checked }))} />启用计划</label>
            </div>
            <div className="form-actions">
              <button type="submit" className="btn primary" disabled={busy || resolving}>{busy ? "处理中…" : editingPlanId ? "保存计划" : "创建计划"}</button>
              {planMessage && <span className="ok-note">{planMessage}</span>}
            </div>
          </form>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div><h3>补录买入 / 卖出</h3><span className="muted">建仓、补录或卖出用；日常定投计划不需要手工填这里</span></div>
          </div>
          <form className="form-grid form-grid-2" onSubmit={(event) => void submitManual(event)}>
            <div className="field">
              <label htmlFor="manual-code">基金代码</label>
              <input
                id="manual-code"
                value={manualForm.fundCode}
                placeholder="6 位代码"
                maxLength={6}
                inputMode="numeric"
                onChange={(event) => {
                  const value = event.target.value;
                  setManualForm((prev) => ({ ...prev, fundCode: value }));
                  if (manualFund && manualFund.code !== value.trim()) setManualFund(null);
                }}
              />
              <button type="button" className="link-button" onClick={() => { void api.resolveFund(manualForm.fundCode.trim()).then((fund) => { setManualFund(fund); setManualForm((prev) => ({ ...prev, allocationKey: fund.allocationKey })); }).catch((cause) => setManualError(cause instanceof Error ? cause.message : String(cause))); }}>
                {manualFund ? `${manualFund.name} · 重新识别` : "识别并带出分类"}
              </button>
              {manualFund && <small>{FUND_ASSET_CLASS_LABELS[manualFund.assetClass]}</small>}
            </div>
            <div className="field">
              <label htmlFor="manual-category">所属现有分类</label>
              <select id="manual-category" value={manualForm.allocationKey} onChange={(event) => setManualForm((prev) => ({ ...prev, allocationKey: event.target.value as FundAllocationKey }))}>
                {Object.entries(FUND_ALLOCATION_META).map(([key, meta]) => <option key={key} value={key}>{meta.label}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="manual-date">日期（按该日或下一交易日净值）</label>
              <input id="manual-date" type="date" value={manualForm.date} onChange={(event) => setManualForm((prev) => ({ ...prev, date: event.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="manual-kind">方向</label>
              <select id="manual-kind" value={manualForm.kind} onChange={(event) => setManualForm((prev) => ({ ...prev, kind: event.target.value as "buy" | "sell" }))}>
                <option value="buy">买入</option>
                <option value="sell">卖出</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="manual-amount">{manualForm.kind === "buy" ? "买入金额" : "卖出份额"}</label>
              <input id="manual-amount" value={manualForm.amount} inputMode="decimal" onChange={(event) => setManualForm((prev) => ({ ...prev, amount: event.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="manual-fee">手续费</label>
              <input id="manual-fee" value={manualForm.fee} inputMode="decimal" onChange={(event) => setManualForm((prev) => ({ ...prev, fee: event.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="manual-platform">平台（可选）</label>
              <input id="manual-platform" value={manualForm.platform} onChange={(event) => setManualForm((prev) => ({ ...prev, platform: event.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="manual-note">备注（可选）</label>
              <input id="manual-note" value={manualForm.note} onChange={(event) => setManualForm((prev) => ({ ...prev, note: event.target.value }))} />
            </div>
            <div className="form-actions field-wide">
              <button type="submit" className="btn primary" disabled={busy}>{busy ? "提交中…" : "保存交易"}</button>
              {manualMessage && <span className="ok-note">{manualMessage}</span>}
              {manualError && <span className="error-note">{manualError}</span>}
            </div>
          </form>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div><h3>全部定投计划</h3><span className="muted">到期后由后台按公布净值生成买入记录，重复执行不会重复买同一期</span></div>
        </div>
        {plans.length === 0 ? (
          <div className="empty-panel compact">还没有定投计划。先在上方创建第一只基金的定投计划。</div>
        ) : (
          <div className="plan-list">
            {plans.map((plan) => {
              const category = categoryOf(plan.fundCode);
              return (
                <div className={`plan-card ${plan.enabled ? "" : "is-off"}`} key={plan.id}>
                  <div className="plan-card-main">
                    <div>
                      <strong>{plan.fundName}</strong>
                      <span>{plan.fundCode}{category ? ` · ${FUND_ALLOCATION_META[category].label}` : ""}</span>
                    </div>
                    <div className="plan-card-amount">
                      <strong>{formatMoney(plan.amount)}</strong>
                      <span>{describePlanFrequency(plan)}{plan.platform ? ` · ${plan.platform}` : ""}</span>
                    </div>
                    <div className="plan-card-date">
                      <strong>{plan.nextExecutionDate ?? "已结束"}</strong>
                      <span>下一计划 · 最近 {plan.lastExecutedDate ?? "—"}</span>
                    </div>
                  </div>
                  <div className="plan-card-meta">
                    {plan.enabled ? <span className="tag tag-on">启用</span> : <span className="tag">已停用</span>}
                    {plan.pendingCount > 0 && <span className="tag tag-warn">待执行 {plan.pendingCount} 期</span>}
                    {!plan.autoExecute && <span className="tag">仅记录</span>}
                    {plan.note && <span>{plan.note}</span>}
                  </div>
                  <div className="plan-card-actions">
                    <button type="button" className="btn small" onClick={() => void togglePlan(plan)}>{plan.enabled ? "停用" : "启用"}</button>
                    <button type="button" className="btn small" onClick={() => editPlan(plan)}>编辑</button>
                    <button type="button" className="btn small danger" onClick={() => void removePlan(plan)}>删除</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function actionOrError(error: string, planError: string): JSX.Element | null {
  if (!error && !planError) return null;
  return <div className="error-note">{planError || error}</div>;
}

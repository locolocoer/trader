import { useEffect, useState, type FormEvent, type JSX } from "react";
import {
  FUND_ALLOCATION_META, FUND_ASSET_CLASS_LABELS,
  type FundAllocationKey, type FundInfo, type FundPlanInput, type FundPlanView,
} from "@trader/shared/contracts/fund";
import { formatMoney, formatNumber, todayShanghai } from "../format";
import { useTraderApi } from "../context";
import { Drawer } from "./Drawer";

export type FundDrawerMode = "addFund" | "plan" | "editPlan" | "manual" | "opening";

type DrawerAction = "plan" | "opening" | "manual";

type PlanFields = {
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

type ManualFields = {
  date: string;
  kind: "buy" | "sell";
  amount: string;
  fee: string;
  platform: string;
  note: string;
};

type OpeningFields = {
  shares: string;
  costBasis: string;
  platform: string;
  note: string;
};

function emptyPlan(): PlanFields {
  return {
    amount: "1000",
    frequency: "monthly",
    weekday: "1",
    dayOfMonth: "1",
    startDate: todayShanghai(),
    endDate: "",
    platform: "",
    note: "",
    enabled: true,
    autoExecute: true,
  };
}

function emptyManual(date = todayShanghai()): ManualFields {
  return { date, kind: "buy", amount: "", fee: "0", platform: "", note: "" };
}

function emptyOpening(): OpeningFields {
  return { shares: "", costBasis: "", platform: "", note: "" };
}

function FundSummary({ fund }: { fund: FundInfo }): JSX.Element {
  return (
    <div className="fund-summary-card">
      <div className="fund-summary-main">
        <strong>{fund.name}</strong>
        <span>{fund.code} · {FUND_ASSET_CLASS_LABELS[fund.assetClass]}{fund.company ? ` · ${fund.company}` : ""}</span>
      </div>
      <div className="fund-summary-side">
        {fund.latestNav ? <><strong>{formatNumber(fund.latestNav, 4)}</strong><small>{fund.navDate ?? "—"}</small></> : <span>货币基金按 1 元记账</span>}
      </div>
    </div>
  );
}

export function FundFlowDrawer({ open, mode, fund, plan, initialCategory, onClose, onSaved }: {
  open: boolean;
  mode: FundDrawerMode;
  fund?: FundInfo | null;
  plan?: FundPlanView | null;
  initialCategory?: FundAllocationKey;
  onClose: () => void;
  onSaved: (code: string, message: string, category: FundAllocationKey, action: DrawerAction) => void;
}): JSX.Element {
  const api = useTraderApi();
  const [action, setAction] = useState<"plan" | "opening">("plan");
  const [fundCode, setFundCode] = useState("");
  const [resolved, setResolved] = useState<FundInfo | null>(null);
  const [resolving, setResolving] = useState(false);
  const [allocationKey, setAllocationKey] = useState<FundAllocationKey | "">("");
  const [categoryTouched, setCategoryTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [planForm, setPlanForm] = useState<PlanFields>(emptyPlan);
  const [manualForm, setManualForm] = useState<ManualFields>(emptyManual);
  const [openingForms, setOpeningForms] = useState<OpeningFields[]>([emptyOpening()]);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setAction("plan");
    setFundCode(fund?.code ?? "");
    setResolved(fund ?? null);
    setAllocationKey(fund?.allocationKey ?? initialCategory ?? "");
    setCategoryTouched(false);
    setBusy(false);
    setResolving(false);
    setError("");
    setFieldErrors({});
    setShowAdvanced(false);
    if (mode === "editPlan" && plan) {
      setPlanForm({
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
    } else {
      setPlanForm(emptyPlan());
    }
    setManualForm(emptyManual(mode === "manual" ? fund?.navDate ?? todayShanghai() : todayShanghai()));
    setOpeningForms([emptyOpening()]);
  }, [open, mode, fund, plan, initialCategory]);

  const actionToUse: DrawerAction = mode === "addFund" ? action : mode === "manual" ? "manual" : mode === "opening" ? "opening" : "plan";
  const title = mode === "addFund" ? "添加基金" : mode === "editPlan" ? "编辑定投计划" : mode === "manual" ? "补录交易" : mode === "opening" ? "添加期初持仓" : mode === "plan" ? "新建定投计划" : "添加基金";
  const subtitle = mode === "addFund"
    ? action === "opening"
      ? "按平台登记已有持仓，可一次添加多笔；当前市值按最新净值计算。"
      : "选择基金后设置定投计划；识别基金后自动归入现有分类。"
    : mode === "editPlan"
      ? "修改后只影响之后的执行，历史记录和已生成的交易保持不变。"
      : actionToUse === "plan"
        ? "按固定金额和频率到期自动记账；实际扣款仍在基金平台完成。"
        : mode === "opening"
          ? "按平台登记已有持仓，可一次添加多笔；当前市值按最新净值计算。"
          : "记录已经发生的买入或卖出，按当日或下一交易日公布净值记账。";

  const openingComputed = openingForms.map((row) => {
    const sharesRaw = row.shares.trim();
    const costRaw = row.costBasis.trim();
    const shares = Number(sharesRaw);
    const costBasis = Number(costRaw);
    return {
      sharesRaw,
      costRaw,
      shares,
      costBasis,
      complete: sharesRaw !== "" && costRaw !== "" && Number.isFinite(shares) && shares > 0 && Number.isFinite(costBasis) && costBasis >= 0,
    };
  });
  const completedOpenings = openingComputed.filter((row) => row.complete);
  const openingShares = completedOpenings.reduce((sum, row) => sum + row.shares, 0);
  const openingCostBasis = completedOpenings.reduce((sum, row) => sum + row.costBasis, 0);
  const openingNav = resolved?.latestNav ?? null;
  const openingMarketValue = openingNav && openingShares > 0 ? openingShares * openingNav : null;
  const openingPnl = completedOpenings.length > 0 && openingMarketValue !== null
    ? openingMarketValue - openingCostBasis
    : null;

  const clearFieldError = (key: string): void => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const closeIfIdle = (): void => {
    if (!busy && !resolving) onClose();
  };

  const addOpeningRow = (): void => {
    setOpeningForms((prev) => prev.length >= 20 ? prev : [...prev, emptyOpening()]);
  };

  const removeOpeningRow = (index: number): void => {
    setOpeningForms((prev) => prev.length <= 1 ? prev : prev.filter((_, rowIndex) => rowIndex !== index));
    setFieldErrors({});
  };

  const updateOpeningRow = (index: number, patch: Partial<OpeningFields>): void => {
    setOpeningForms((prev) => prev.map((row, rowIndex) => rowIndex === index ? { ...row, ...patch } : row));
  };

  const recognize = async (): Promise<FundInfo | null> => {
    const code = fundCode.trim();
    if (!/^\d{6}$/.test(code)) {
      setFieldErrors((prev) => ({ ...prev, code: "请输入 6 位基金代码" }));
      return null;
    }
    setResolving(true);
    setFieldErrors((prev) => ({ ...prev, code: "" }));
    try {
      const info = await api.resolveFund(code);
      setResolved(info);
      if (mode === "addFund" && !initialCategory && !categoryTouched) setAllocationKey(info.allocationKey);
      return info;
    } catch (cause) {
      setResolved(null);
      setFieldErrors((prev) => ({ ...prev, code: cause instanceof Error ? cause.message : String(cause) }));
      return null;
    } finally {
      setResolving(false);
    }
  };

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    if (busy || resolving) return;
    setError("");
    const errors: Record<string, string> = {};
    if (!resolved && !/^\d{6}$/.test(fundCode.trim())) errors.code = "请输入 6 位基金代码";

    if (actionToUse === "plan") {
      const amount = Number(planForm.amount);
      if (!Number.isFinite(amount) || amount <= 0) errors.amount = "请输入大于 0 的每期金额";
      if (!planForm.startDate) errors.startDate = "请选择开始日期";
      if (planForm.endDate && planForm.startDate && planForm.endDate < planForm.startDate) errors.endDate = "结束日期不能早于开始日期";
    } else if (actionToUse === "opening") {
      if (openingForms.length === 0) errors.opening = "请至少添加一笔期初持仓";
      openingForms.forEach((row, index) => {
        const shares = Number(row.shares.trim());
        if (!row.shares.trim() || !Number.isFinite(shares) || shares <= 0) errors[`opening-${index}-shares`] = "请输入大于 0 的持有份额";
        const cost = Number(row.costBasis.trim());
        if (!row.costBasis.trim() || !Number.isFinite(cost) || cost < 0) errors[`opening-${index}-costBasis`] = "请填写大于等于 0 的持仓成本";
      });
    } else {
      const amount = Number(manualForm.amount);
      if (!Number.isFinite(amount) || amount <= 0) errors.amount = manualForm.kind === "buy" ? "请输入大于 0 的买入金额" : "请输入大于 0 的卖出份额";
      if (!manualForm.date) errors.date = "请选择交易日期";
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    const hadResolved = resolved !== null;
    setBusy(true);
    try {
      let info: FundInfo | null = resolved;
      if (!info) {
        info = await api.resolveFund(fundCode.trim());
        setResolved(info);
        if (mode === "addFund" && !initialCategory && !categoryTouched) setAllocationKey(info.allocationKey);
      }
      const chosenCategory = allocationKey || info.allocationKey;
      const targetCategory: FundAllocationKey = mode === "addFund" && !hadResolved && !initialCategory && !categoryTouched
        ? info.allocationKey
        : chosenCategory;
      if (targetCategory !== info.allocationKey) await api.setFundAllocation(info.code, targetCategory);

      let message = "";
      if (actionToUse === "plan") {
        const input: FundPlanInput = {
          fundCode: info.code,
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
        };
        if (mode === "editPlan" && plan) {
          await api.updatePlan(plan.id, input);
          message = "定投计划已更新";
        } else {
          await api.createPlan(input);
          message = "定投计划已创建";
        }
      } else if (actionToUse === "opening") {
        await api.createOpeningPositions({
          fundCode: info.code,
          entries: openingForms.map((row) => ({
            shares: Number(row.shares),
            costBasis: Number(row.costBasis),
            platform: row.platform.trim() || null,
            note: row.note.trim() || null,
          })),
        });
        message = openingForms.length > 1 ? `已添加 ${openingForms.length} 笔期初持仓` : "期初持仓已添加";
      } else {
        await api.addTransaction({
          fundCode: info.code,
          date: manualForm.date,
          kind: manualForm.kind,
          amount: Number(manualForm.amount),
          fee: Number(manualForm.fee) || 0,
          platform: manualForm.platform.trim() || null,
          note: manualForm.note.trim() || null,
        });
        message = "交易记录已保存";
      }
      setBusy(false);
      onSaved(info.code, message, targetCategory, actionToUse);
    } catch (cause) {
      setBusy(false);
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return (
    <Drawer open={open} title={title} subtitle={subtitle} onClose={closeIfIdle}>
      <form className="drawer-form" onSubmit={(event) => void submit(event)} noValidate>
        <div className="drawer-body">
          {mode === "addFund" && (
            <div className="action-switch">
              <div className="segmented form-seg" role="group" aria-label="要做的操作">
                <button type="button" className={action === "plan" ? "active" : ""} aria-pressed={action === "plan"} onClick={() => setAction("plan")}>设置定投计划</button>
                <button type="button" className={action === "opening" ? "active" : ""} aria-pressed={action === "opening"} onClick={() => setAction("opening")}>添加期初持仓</button>
              </div>
            <p className="field-hint">{action === "plan" ? "到期按公布净值自动记账。" : "按平台分别添加已有持仓，可一次记录多笔。"}</p>
            </div>
          )}

          <section className="drawer-section">
            <div className="section-heading"><h3>基金</h3><span>{mode === "addFund" ? "输入 6 位代码后识别，或直接提交时自动识别" : "当前基金"}</span></div>
            {mode === "addFund" ? (
              <>
                <div className="field">
                  <label htmlFor="drawer-fund-code">基金代码</label>
                  <div className="input-row">
                    <input
                      id="drawer-fund-code"
                      autoFocus
                      value={fundCode}
                      placeholder="例如 040046"
                      inputMode="numeric"
                      maxLength={6}
                      aria-invalid={Boolean(fieldErrors.code)}
                      onChange={(event) => {
                        const next = event.target.value.trim();
                        setFundCode(next);
                        if (resolved && resolved.code !== next) setResolved(null);
                        clearFieldError("code");
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          void recognize();
                        }
                      }}
                    />
                    <button type="button" className="btn" disabled={resolving || busy} onClick={() => void recognize()}>{resolving ? "查询中…" : "识别基金"}</button>
                  </div>
                  {fieldErrors.code ? <div className="field-error" role="alert">{fieldErrors.code}</div> : <small>输入后点“识别基金”，或按回车。</small>}
                </div>
                {resolved && <FundSummary fund={resolved} />}
              </>
            ) : (
              resolved && <FundSummary fund={resolved} />
            )}
            <div className="field">
              <label htmlFor="drawer-category">归属分类</label>
              <select
                id="drawer-category"
                value={allocationKey}
                onChange={(event) => {
                  setAllocationKey(event.target.value as FundAllocationKey | "");
                  setCategoryTouched(true);
                }}
              >
                {mode === "addFund" && <option value="" disabled>识别基金后自动匹配，也可手动选择</option>}
                {Object.entries(FUND_ALLOCATION_META).map(([key, meta]) => (
                  <option key={key} value={key}>{meta.label}{meta.target === null ? "" : `（目标 ${meta.target}%）`}</option>
                ))}
              </select>
              <small>基金在“资产配置”里会出现在这个分类下面。</small>
            </div>
          </section>

          {actionToUse === "plan" ? (
            <section className="drawer-section">
              <div className="section-heading"><h3>定投设置</h3><span>到期自动生成买入记录</span></div>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="drawer-plan-amount">每期金额</label>
                  <input
                    id="drawer-plan-amount"
                    autoFocus={mode !== "addFund"}
                    value={planForm.amount}
                    inputMode="decimal"
                    aria-invalid={Boolean(fieldErrors.amount)}
                    onChange={(event) => { setPlanForm((prev) => ({ ...prev, amount: event.target.value })); clearFieldError("amount"); }}
                  />
                  {fieldErrors.amount && <div className="field-error" role="alert">{fieldErrors.amount}</div>}
                </div>
                <div className="field">
                  <label>频率</label>
                  <div className="segmented form-seg" role="group" aria-label="定投频率">
                    {([
                      ["daily", "每日"], ["weekly", "每周"], ["monthly", "每月"],
                    ] as const).map(([value, label]) => (
                      <button key={value} type="button" className={planForm.frequency === value ? "active" : ""} aria-pressed={planForm.frequency === value} onClick={() => setPlanForm((prev) => ({ ...prev, frequency: value }))}>{label}</button>
                    ))}
                  </div>
                </div>
                {planForm.frequency === "weekly" && (
                  <div className="field">
                    <label htmlFor="drawer-plan-weekday">每周执行日</label>
                    <select id="drawer-plan-weekday" value={planForm.weekday} onChange={(event) => setPlanForm((prev) => ({ ...prev, weekday: event.target.value }))}>
                      {[1, 2, 3, 4, 5].map((day) => <option key={day} value={String(day)}>{["", "周一", "周二", "周三", "周四", "周五"][day]}</option>)}
                    </select>
                  </div>
                )}
                {planForm.frequency === "monthly" && (
                  <div className="field">
                    <label htmlFor="drawer-plan-day">每月执行日</label>
                    <select id="drawer-plan-day" value={planForm.dayOfMonth} onChange={(event) => setPlanForm((prev) => ({ ...prev, dayOfMonth: event.target.value }))}>
                      {Array.from({ length: 28 }, (_, index) => index + 1).map((day) => <option key={day} value={String(day)}>{day} 日</option>)}
                    </select>
                  </div>
                )}
                <div className="field">
                  <label htmlFor="drawer-plan-start">开始日期</label>
                  <input
                    id="drawer-plan-start"
                    type="date"
                    value={planForm.startDate}
                    aria-invalid={Boolean(fieldErrors.startDate)}
                    onChange={(event) => { setPlanForm((prev) => ({ ...prev, startDate: event.target.value })); clearFieldError("startDate"); }}
                  />
                  {fieldErrors.startDate
                    ? <div className="field-error" role="alert">{fieldErrors.startDate}</div>
                    : <small>可以早于今天；开启“到期自动生成买入”后，保存时会按历史净值补记已到期期次的份额。</small>}
                </div>
              </div>

              <details className="more-options" open={showAdvanced} onToggle={(event) => setShowAdvanced(event.currentTarget.open)}>
                <summary>更多选项：结束日期、平台、备注</summary>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="drawer-plan-end">结束日期（可选）</label>
                    <input
                      id="drawer-plan-end"
                      type="date"
                      value={planForm.endDate}
                      aria-invalid={Boolean(fieldErrors.endDate)}
                      onChange={(event) => { setPlanForm((prev) => ({ ...prev, endDate: event.target.value })); clearFieldError("endDate"); }}
                    />
                    {fieldErrors.endDate && <div className="field-error" role="alert">{fieldErrors.endDate}</div>}
                  </div>
                  <div className="field">
                    <label htmlFor="drawer-plan-platform">平台（可选）</label>
                    <input id="drawer-plan-platform" value={planForm.platform} placeholder="支付宝 / 天天基金 / 券商" onChange={(event) => setPlanForm((prev) => ({ ...prev, platform: event.target.value }))} />
                  </div>
                  <div className="field field-wide">
                    <label htmlFor="drawer-plan-note">备注（可选）</label>
                    <input id="drawer-plan-note" value={planForm.note} onChange={(event) => setPlanForm((prev) => ({ ...prev, note: event.target.value }))} />
                  </div>
                </div>
              </details>

              <div className="form-checks">
                <label className="check"><input type="checkbox" role="switch" checked={planForm.autoExecute} onChange={(event) => setPlanForm((prev) => ({ ...prev, autoExecute: event.target.checked }))} />到期自动生成买入</label>
                <label className="check"><input type="checkbox" role="switch" checked={planForm.enabled} onChange={(event) => setPlanForm((prev) => ({ ...prev, enabled: event.target.checked }))} />启用计划</label>
              </div>
            </section>
          ) : actionToUse === "opening" ? (
            <section className="drawer-section">
              <div className="section-heading"><h3>期初持仓</h3><span>按平台分别登记，可添加多笔</span></div>
              {fieldErrors.opening && <div className="field-error" role="alert">{fieldErrors.opening}</div>}
              <div className="opening-lots">
                {openingForms.map((row, index) => {
                  const sharesError = fieldErrors[`opening-${index}-shares`];
                  const costError = fieldErrors[`opening-${index}-costBasis`];
                  return (
                    <div className="opening-lot" key={index}>
                      <div className="opening-lot-head">
                        <strong>第 {index + 1} 笔</strong>
                        {openingForms.length > 1 && (
                          <button type="button" className="link-button danger" disabled={busy} onClick={() => removeOpeningRow(index)} aria-label={`移除第 ${index + 1} 笔期初持仓`}>移除</button>
                        )}
                      </div>
                      <div className="form-grid">
                        <div className="field">
                          <label htmlFor={`drawer-opening-shares-${index}`}>本笔持有份额</label>
                          <input
                            id={`drawer-opening-shares-${index}`}
                            autoFocus={mode === "opening" && index === 0}
                            value={row.shares}
                            inputMode="decimal"
                            aria-invalid={Boolean(sharesError)}
                            onChange={(event) => { updateOpeningRow(index, { shares: event.target.value }); clearFieldError(`opening-${index}-shares`); }}
                          />
                          {sharesError ? <div className="field-error" role="alert">{sharesError}</div> : <small>按该平台显示的持有份额填写。</small>}
                        </div>
                        <div className="field">
                          <label htmlFor={`drawer-opening-cost-${index}`}>本笔持仓成本</label>
                          <input
                            id={`drawer-opening-cost-${index}`}
                            value={row.costBasis}
                            inputMode="decimal"
                            aria-invalid={Boolean(costError)}
                            onChange={(event) => { updateOpeningRow(index, { costBasis: event.target.value }); clearFieldError(`opening-${index}-costBasis`); }}
                          />
                          {costError ? <div className="field-error" role="alert">{costError}</div> : <small>该笔实际投入金额，不是每份单价。</small>}
                        </div>
                        <div className="field">
                          <label htmlFor={`drawer-opening-platform-${index}`}>平台（可选）</label>
                          <input
                            id={`drawer-opening-platform-${index}`}
                            value={row.platform}
                            placeholder="支付宝 / 天天基金 / 券商"
                            onChange={(event) => updateOpeningRow(index, { platform: event.target.value })}
                          />
                        </div>
                        <div className="field">
                          <label htmlFor={`drawer-opening-note-${index}`}>备注（可选）</label>
                          <input id={`drawer-opening-note-${index}`} value={row.note} onChange={(event) => updateOpeningRow(index, { note: event.target.value })} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <button type="button" className="btn opening-add" disabled={busy || openingForms.length >= 20} onClick={addOpeningRow}>
                + 添加一笔
              </button>
              {resolved && (
                <div className="opening-preview opening-totals">
                  <div><span>本次新增份额</span><strong>{completedOpenings.length ? formatNumber(openingShares, 4) : "—"}</strong><small>{completedOpenings.length}/{openingForms.length} 笔已填写</small></div>
                  <div><span>本次新增成本</span><strong>{completedOpenings.length ? formatMoney(openingCostBasis) : "—"}</strong><small>各笔持仓成本合计</small></div>
                  <div><span>当前市值</span><strong>{openingMarketValue !== null ? formatMoney(openingMarketValue) : "—"}</strong><small>{resolved.latestNav ? `${formatNumber(resolved.latestNav, 4)} × 合计份额` : "暂无最新净值"}</small></div>
                  <div><span>浮动盈亏</span><strong className={openingPnl === null ? "" : openingPnl > 0 ? "is-positive" : openingPnl < 0 ? "is-negative" : ""}>{openingPnl === null ? "—" : `${openingPnl > 0 ? "+" : openingPnl < 0 ? "−" : ""}${formatMoney(Math.abs(openingPnl))}`}</strong><small>当前市值 − 合计成本</small></div>
                </div>
              )}
              <p className="field-hint">已有期初持仓不会被覆盖；每笔会单独显示在交易流水中。当前市值 = 合计持有份额 × 最新公布净值。</p>
            </section>
          ) : (
            <section className="drawer-section">
              <div className="section-heading"><h3>交易记录</h3><span>用于建仓、补录或卖出</span></div>
              <div className="field">
                <label>方向</label>
                <div className="segmented form-seg" role="group" aria-label="交易方向">
                  <button type="button" className={manualForm.kind === "buy" ? "active" : ""} aria-pressed={manualForm.kind === "buy"} onClick={() => { setManualForm((prev) => ({ ...prev, kind: "buy" })); clearFieldError("amount"); }}>买入</button>
                  <button type="button" className={manualForm.kind === "sell" ? "active" : ""} aria-pressed={manualForm.kind === "sell"} onClick={() => { setManualForm((prev) => ({ ...prev, kind: "sell" })); clearFieldError("amount"); }}>卖出</button>
                </div>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="drawer-manual-date">交易日期</label>
                  <input
                    id="drawer-manual-date"
                    type="date"
                    value={manualForm.date}
                    aria-invalid={Boolean(fieldErrors.date)}
                    onChange={(event) => { setManualForm((prev) => ({ ...prev, date: event.target.value })); clearFieldError("date"); }}
                  />
                  <small>最近已公布净值日：{resolved?.navDate ?? "—"}。默认取这一天，按该日或下一交易日净值记账。</small>
                  {fieldErrors.date && <div className="field-error" role="alert">{fieldErrors.date}</div>}
                </div>
                <div className="field">
                  <label htmlFor="drawer-manual-amount">{manualForm.kind === "buy" ? "买入金额" : "卖出份额"}</label>
                  <input
                    id="drawer-manual-amount"
                    autoFocus={mode !== "addFund"}
                    value={manualForm.amount}
                    inputMode="decimal"
                    aria-invalid={Boolean(fieldErrors.amount)}
                    onChange={(event) => { setManualForm((prev) => ({ ...prev, amount: event.target.value })); clearFieldError("amount"); }}
                  />
                  {fieldErrors.amount && <div className="field-error" role="alert">{fieldErrors.amount}</div>}
                </div>
              </div>
              <details className="more-options">
                <summary>更多选项：手续费、平台、备注</summary>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="drawer-manual-fee">手续费</label>
                    <input id="drawer-manual-fee" value={manualForm.fee} inputMode="decimal" onChange={(event) => setManualForm((prev) => ({ ...prev, fee: event.target.value }))} />
                  </div>
                  <div className="field">
                    <label htmlFor="drawer-manual-platform">平台（可选）</label>
                    <input id="drawer-manual-platform" value={manualForm.platform} onChange={(event) => setManualForm((prev) => ({ ...prev, platform: event.target.value }))} />
                  </div>
                  <div className="field field-wide">
                    <label htmlFor="drawer-manual-note">备注（可选）</label>
                    <input id="drawer-manual-note" value={manualForm.note} onChange={(event) => setManualForm((prev) => ({ ...prev, note: event.target.value }))} />
                  </div>
                </div>
              </details>
              <p className="field-hint">买入按所选日期或下一交易日的公布净值换算份额；卖出按份额记账。</p>
            </section>
          )}
        </div>

        <footer className="drawer-footer">
          {error && <div className="error-note drawer-error" role="alert">{error}</div>}
          <div className="drawer-footer-actions">
            <button type="button" className="btn" disabled={busy || resolving} onClick={closeIfIdle}>取消</button>
            <button type="submit" className="btn primary" disabled={busy || resolving}>
              {busy ? "保存中…" : actionToUse === "opening" ? (openingForms.length > 1 ? `添加 ${openingForms.length} 笔持仓` : "添加持仓") : actionToUse === "manual" ? "保存记录" : mode === "editPlan" ? "保存更改" : "创建计划"}
            </button>
          </div>
        </footer>
      </form>
    </Drawer>
  );
}

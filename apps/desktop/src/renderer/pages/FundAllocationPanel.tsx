import { useCallback, useEffect, useState, type FormEvent, type JSX } from 'react'
import {
  FUND_ALLOCATION_META,
  FUND_ASSET_CLASS_LABELS,
  type FundAllocationKey,
  type FundCategorySummary,
  type FundDashboard,
  type FundPlanInput
} from '@trader/shared/contracts/fund'
import { describePlanFrequency } from '@trader/shared/fund'
import { api, money, percent, pnlClass, signedMoney } from '../lib/api'

type PlanFormState = {
  fundCode: string
  allocationKey: FundAllocationKey
  amount: string
  frequency: 'daily' | 'weekly' | 'monthly'
  weekday: string
  dayOfMonth: string
  startDate: string
  endDate: string
  platform: string
  note: string
  enabled: boolean
  autoExecute: boolean
}

type ResolvedFund = {
  code: string
  name: string
  assetClass: FundDashboard['funds'][number]['assetClass']
  allocationKey: FundAllocationKey
  category?: string
  latestNav?: number | null
  navDate?: string | null
}

type ManualFormState = {
  fundCode: string
  date: string
  kind: 'buy' | 'sell'
  amount: string
  fee: string
  platform: string
  note: string
}

type PlanView = FundDashboard['plans'][number]

function shanghaiToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

function formatNumber(value: number, digits = 2): string {
  return Number.isFinite(value) ? value.toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '—'
}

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
    ...overrides
  }
}

function LegacyImportForm({ category, onChanged, onPortfolioChanged }: {
  category: FundCategorySummary
  onChanged: () => Promise<void>
  onPortfolioChanged?: () => void
}): JSX.Element {
  const [code, setCode] = useState(category.funds[0]?.code ?? '')
  const [amount, setAmount] = useState(String(category.legacyValue))
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const currentCode = category.funds.some((fund) => fund.code === code) ? code : category.funds[0]?.code ?? ''

  if (category.funds.length === 0) {
    return <div className="fund-legacy fund-legacy-hint">旧版未拆分 {money(category.legacyValue)}；先为「{category.label}」添加基金账户（创建定投或手动补录），再转入基金账本。</div>
  }

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    setMessage('')
    const value = Number(amount)
    if (!Number.isFinite(value) || value <= 0) {
      setMessage('转入金额必须大于 0')
      return
    }
    setBusy(true)
    try {
      await api.importFundLegacy(category.key, currentCode, value)
      await onChanged()
      onPortfolioChanged?.()
      setMessage('已转入基金账本，分类合计保持不变')
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="fund-legacy-form" onSubmit={(event) => void submit(event)}>
      <span>旧版未拆分 <strong>{money(category.legacyValue)}</strong></span>
      <select aria-label={`${category.label}转入基金`} value={currentCode} onChange={(event) => setCode(event.target.value)}>
        {category.funds.map((fund) => <option key={fund.code} value={fund.code}>{fund.code} {fund.name}</option>)}
      </select>
      <input aria-label={`${category.label}转入金额`} value={amount} inputMode="decimal" onChange={(event) => setAmount(event.target.value)} />
      <button type="submit" className="btn" disabled={busy}>{busy ? '转入中…' : '转入基金'}</button>
      {message && <small className={message.startsWith('已') ? 'ok-note' : 'error-note'}>{message}</small>}
    </form>
  )
}

export default function FundAllocationPanel({ onPortfolioChanged }: { onPortfolioChanged?: () => void }): JSX.Element {
  const [dashboard, setDashboard] = useState<FundDashboard | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [resolved, setResolved] = useState<ResolvedFund | null>(null)
  const [resolveError, setResolveError] = useState('')
  const [formMessage, setFormMessage] = useState('')
  const [manualMessage, setManualMessage] = useState('')
  const [editingPlanId, setEditingPlanId] = useState<number | null>(null)
  const [resolving, setResolving] = useState(false)
  const [saving, setSaving] = useState(false)
  const [refreshBusy, setRefreshBusy] = useState(false)
  const [planForm, setPlanForm] = useState<PlanFormState>(() => ({
    fundCode: '',
    allocationKey: 'nasdaq',
    amount: '1000',
    frequency: 'monthly',
    weekday: '1',
    dayOfMonth: '1',
    startDate: shanghaiToday(),
    endDate: '',
    platform: '',
    note: '',
    enabled: true,
    autoExecute: true
  }))
  const [manualForm, setManualForm] = useState<ManualFormState>(() => ({
    fundCode: '',
    date: shanghaiToday(),
    kind: 'buy',
    amount: '',
    fee: '0',
    platform: '',
    note: ''
  }))

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setDashboard(await api.getFundDashboard())
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const doResolve = async (code: string): Promise<ResolvedFund> => {
    setResolving(true)
    setResolveError('')
    try {
      const result = await api.resolveFund(code)
      const next: ResolvedFund = {
        code: result.code,
        name: result.name,
        assetClass: result.assetClass,
        allocationKey: result.allocationKey,
        category: result.category,
        latestNav: result.latestNav,
        navDate: result.navDate
      }
      setResolved(next)
      return next
    } catch (err) {
      setResolved(null)
      setResolveError(err instanceof Error ? err.message : String(err))
      throw err
    } finally {
      setResolving(false)
    }
  }

  const refreshFunds = async (): Promise<void> => {
    setRefreshBusy(true)
    setFormMessage('')
    try {
      setDashboard(await api.refreshFund())
      await load()
    } catch (err) {
      setFormMessage(err instanceof Error ? err.message : String(err))
    } finally {
      setRefreshBusy(false)
    }
  }

  const handlePlanSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    setFormMessage('')
    const code = planForm.fundCode.trim()
    if (!/^\d{6}$/.test(code)) {
      setFormMessage('请输入 6 位基金代码')
      return
    }
    const amount = Number(planForm.amount)
    if (!Number.isFinite(amount) || amount <= 0) {
      setFormMessage('定投金额必须大于 0')
      return
    }
    setSaving(true)
    try {
      let fund = resolved && resolved.code === code ? resolved : await doResolve(code)
      if (fund.allocationKey !== planForm.allocationKey) {
        await api.setFundAllocation(code, planForm.allocationKey)
        fund = { ...fund, allocationKey: planForm.allocationKey }
        setResolved(fund)
      }
      const input: FundPlanInput = {
        fundCode: code,
        amount,
        frequency: planForm.frequency,
        weekday: planForm.frequency === 'weekly' ? Number(planForm.weekday) : null,
        dayOfMonth: planForm.frequency === 'monthly' ? Number(planForm.dayOfMonth) : null,
        startDate: planForm.startDate,
        endDate: planForm.endDate || null,
        enabled: planForm.enabled,
        autoExecute: planForm.autoExecute,
        platform: planForm.platform.trim() || null,
        note: planForm.note.trim() || null
      }
      if (editingPlanId) {
        await api.updateFundPlan(editingPlanId, input)
        setFormMessage('定投计划已更新')
      } else {
        await api.createFundPlan(input)
        setFormMessage('定投计划已创建，到期后会按公布净值自动生成买入')
      }
      setEditingPlanId(null)
      setPlanForm((prev) => ({ ...prev, note: '' }))
      await load()
    } catch (err) {
      setFormMessage(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleEditPlan = (plan: PlanView, fund: FundDashboard['positions'][number] | undefined): void => {
    setEditingPlanId(plan.id)
    setResolved(fund ? {
      code: fund.code,
      name: fund.name,
      assetClass: fund.assetClass,
      allocationKey: fund.allocationKey,
      category: fund.category,
      latestNav: fund.latestNav,
      navDate: fund.navDate
    } : { code: plan.fundCode, name: plan.fundName, assetClass: plan.assetClass, allocationKey: 'nasdaq' })
    setFormMessage('')
    setPlanForm({
      fundCode: plan.fundCode,
      allocationKey: fund?.allocationKey ?? 'nasdaq',
      amount: String(plan.amount),
      frequency: plan.frequency,
      weekday: String(plan.weekday ?? 1),
      dayOfMonth: String(plan.dayOfMonth ?? 1),
      startDate: plan.startDate,
      endDate: plan.endDate ?? '',
      platform: plan.platform ?? '',
      note: plan.note ?? '',
      enabled: plan.enabled,
      autoExecute: plan.autoExecute
    })
    document.getElementById('fund-plan-editor')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  const handlePlanDelete = async (plan: PlanView): Promise<void> => {
    if (!window.confirm(`删除「${plan.fundName}」的定投计划？已生成的买入记录会保留。`)) return
    try {
      await api.deleteFundPlan(plan.id)
      if (editingPlanId === plan.id) setEditingPlanId(null)
      await load()
    } catch (err) {
      setFormMessage(err instanceof Error ? err.message : String(err))
    }
  }

  const handlePlanToggle = async (plan: PlanView): Promise<void> => {
    try {
      await api.updateFundPlan(plan.id, planInputFromView(plan, { enabled: !plan.enabled }))
      await load()
    } catch (err) {
      setFormMessage(err instanceof Error ? err.message : String(err))
    }
  }

  const handleChangeAllocation = async (code: string, allocationKey: FundAllocationKey): Promise<void> => {
    try {
      await api.setFundAllocation(code, allocationKey)
      await load()
    } catch (err) {
      setFormMessage(err instanceof Error ? err.message : String(err))
    }
  }

  const handleManualSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault()
    setManualMessage('')
    const code = manualForm.fundCode.trim()
    if (!/^\d{6}$/.test(code)) {
      setManualMessage('请输入 6 位基金代码')
      return
    }
    const amount = Number(manualForm.amount)
    if (!Number.isFinite(amount) || amount <= 0) {
      setManualMessage(manualForm.kind === 'buy' ? '买入金额必须大于 0' : '卖出份额必须大于 0')
      return
    }
    setSaving(true)
    try {
      await api.addFundTransaction({
        fundCode: code,
        date: manualForm.date,
        kind: manualForm.kind,
        amount,
        fee: Number(manualForm.fee) || 0,
        platform: manualForm.platform.trim() || null,
        note: manualForm.note.trim() || null
      })
      setManualMessage(manualForm.kind === 'buy' ? '已按所选日期的公布净值生成买入记录' : '已生成卖出记录')
      setManualForm((prev) => ({ ...prev, amount: '', fee: '0', note: '' }))
      await load()
    } catch (err) {
      setManualMessage(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const handleManualDelete = async (id: number): Promise<void> => {
    if (!window.confirm('删除这条手动交易记录？')) return
    try {
      await api.deleteFundTransaction(id)
      await load()
    } catch (err) {
      setManualMessage(err instanceof Error ? err.message : String(err))
    }
  }

  if (!dashboard) {
    return (
      <section className="panel">
        <div className="empty-panel">
          {error ? <><div className="error-note">{error}</div><button className="btn" onClick={() => void load()}>重试</button></> : loading ? '正在读取基金账本…' : '暂无基金账本数据'}
        </div>
      </section>
    )
  }

  return (
    <div className="fund-allocation panel">
      <div className="panel-head">
        <div>
          <h3>基金账户（按现有资产配置分类）</h3>
          <span className="muted">每个现有分类下挂具体基金；每只基金独立账本、净值和定投计划</span>
        </div>
        <div className="head-actions">
          <span className="muted">净值更新：{dashboard.navUpdatedAt ? new Date(dashboard.navUpdatedAt).toLocaleString('zh-CN') : '—'}</span>
          <button className="btn" disabled={refreshBusy} onClick={() => void refreshFunds()}>{refreshBusy ? '同步中…' : '刷新净值并执行计划'}</button>
        </div>
      </div>
      {error && <div className="error-note">{error}</div>}

      <div className="fund-metrics">
        <div><span>基金账本市值</span><strong>{money(dashboard.total.marketValue)}</strong><small>{dashboard.funds.length} 只基金</small></div>
        <div><span>基金持仓成本</span><strong>{money(dashboard.total.costBasis)}</strong><small>累计买入 {money(dashboard.total.totalBuyCost)}</small></div>
        <div><span>基金累计收益</span><strong className={pnlClass(dashboard.total.totalPnl)}>{signedMoney(dashboard.total.totalPnl)}</strong><small>含已卖出 {signedMoney(dashboard.total.realizedPnl)}</small></div>
        <div><span>基金 TWR / 旧版未拆分</span><strong className={pnlClass(dashboard.performance.summary.cumulativeReturn)}>{percent(dashboard.performance.summary.cumulativeReturn)}</strong><small>旧版未拆分 {money(Math.max(0, dashboard.combinedValue - dashboard.total.marketValue))}</small></div>
      </div>

      <div className="fund-category-list">
        {dashboard.categories.map((category) => (
          <section className="fund-category" key={category.key}>
            <div className="fund-category-head">
              <div className="fund-category-name">
                <span className="fund-category-dot" style={{ background: category.color }} />
                <div>
                  <strong>{category.label}</strong>
                  <span>{category.target === null ? '无目标比例' : `目标 ${category.target}%`} · 现有分类合计 {money(category.totalValue)} · 组合占比 {percent(category.weight, false)}</span>
                </div>
              </div>
              <div className="fund-category-total">
                <strong>{money(category.totalValue)}</strong>
                <span>旧版未拆分 {money(category.legacyValue)} · 基金账本 {money(category.fundMarketValue)}</span>
              </div>
            </div>

            {category.legacyValue > 0.005 && (
              <LegacyImportForm category={category} onChanged={load} onPortfolioChanged={onPortfolioChanged} />
            )}

            {category.funds.length === 0 ? (
              <p className="fund-hint">该分类暂无基金账户。可在下方创建定投计划（选择“{category.label}”）或手动补录一只基金。</p>
            ) : (
              <div className="fund-accounts">
                {category.funds.map((fund) => {
                  const fundPlans = dashboard.plans.filter((plan) => plan.fundCode === fund.code)
                  const fundTransactions = dashboard.transactions.filter((tx) => tx.fundCode === fund.code)
                  return (
                    <details className="fund-account" key={fund.code}>
                      <summary>
                        <span className="fund-account-title">
                          <strong>{fund.name}</strong>
                          <small>{fund.code} · {fund.assetClassLabel}{fund.company ? ` · ${fund.company}` : ''}</small>
                        </span>
                        <span className="fund-account-quote">{money(fund.marketValue)}<small className={pnlClass(fund.totalPnl)}>{signedMoney(fund.totalPnl)}（{percent(fund.totalReturn)}）</small></span>
                        <span className="fund-account-plan-count">{fundPlans.length > 0 ? `定投 ${fundPlans.length} 个` : '未设定投'} · 净值 {formatNumber(fund.latestNav, 4)}</span>
                      </summary>
                      <div className="fund-account-body">
                        <div className="fund-account-grid">
                          <div><span>持有份额</span><strong>{formatNumber(fund.shares, 2)}</strong></div>
                          <div><span>持仓成本</span><strong>{money(fund.costBasis)}</strong><small>平均成本 {formatNumber(fund.avgCost, 4)}</small></div>
                          <div><span>最新净值</span><strong>{formatNumber(fund.latestNav, 4)}</strong><small>{fund.navDate}</small></div>
                          <div><span>持仓收益</span><strong className={pnlClass(fund.holdingPnl)}>{signedMoney(fund.holdingPnl)}</strong><small>{percent(fund.holdingReturn)}</small></div>
                          <div><span>已实现收益</span><strong className={pnlClass(fund.realizedPnl)}>{signedMoney(fund.realizedPnl)}</strong></div>
                          <div><span>累计收益</span><strong className={pnlClass(fund.totalPnl)}>{signedMoney(fund.totalPnl)}</strong><small>{percent(fund.totalReturn)}</small></div>
                          <div><span>所属现有分类</span>
                            <select value={fund.allocationKey} onChange={(event) => void handleChangeAllocation(fund.code, event.target.value as FundAllocationKey)}>
                              {Object.entries(FUND_ALLOCATION_META).map(([key, meta]) => <option key={key} value={key}>{meta.label}</option>)}
                            </select>
                          </div>
                        </div>
                        <div className="fund-account-section">
                          <div className="fund-account-section-head">
                            <strong>定投计划</strong>
                            <button type="button" className="fund-link" onClick={() => {
                              setEditingPlanId(null)
                              setResolved({
                                code: fund.code,
                                name: fund.name,
                                assetClass: fund.assetClass,
                                allocationKey: fund.allocationKey,
                                category: fund.category,
                                latestNav: fund.latestNav,
                                navDate: fund.navDate
                              })
                              setPlanForm((prev) => ({ ...prev, fundCode: fund.code, allocationKey: fund.allocationKey }))
                              document.getElementById('fund-plan-editor')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
                            }}>新建该基金计划</button>
                          </div>
                          {fundPlans.length === 0 ? <p className="fund-hint">尚未设置定投计划。</p> : (
                            <div className="fund-plan-list">
                              {fundPlans.map((plan) => (
                                <div className={`fund-plan ${plan.enabled ? '' : 'fund-plan-off'}`} key={plan.id}>
                                  <div className="fund-plan-main">
                                    <div><strong>{money(plan.amount)}</strong><small>{describePlanFrequency(plan)}{plan.platform ? ` · ${plan.platform}` : ''}</small></div>
                                    <div className="fund-plan-amount"><strong>{plan.nextExecutionDate ?? '已结束'}</strong><span>下一计划 · 最近 {plan.lastExecutedDate ?? '—'}</span></div>
                                  </div>
                                  <div className="fund-plan-meta">
                                    {plan.pendingCount > 0 && <span className="fund-warn">待执行 {plan.pendingCount} 期</span>}
                                    {!plan.autoExecute && <span>仅记录不自动买入</span>}
                                    {plan.note && <span>{plan.note}</span>}
                                  </div>
                                  <div className="fund-plan-actions">
                                    <button type="button" className="btn" onClick={() => void handlePlanToggle(plan)}>{plan.enabled ? '停用' : '启用'}</button>
                                    <button type="button" className="btn" onClick={() => handleEditPlan(plan, fund)}>编辑</button>
                                    <button type="button" className="btn danger" onClick={() => void handlePlanDelete(plan)}>删除</button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="fund-account-section">
                          <div className="fund-account-section-head"><strong>交易流水</strong><span>{fundTransactions.length} 笔</span></div>
                          {fundTransactions.length === 0 ? <p className="fund-hint">暂无交易记录。</p> : (
                            <div className="table-wrap fund-account-tx">
                              <table className="data-table">
                                <thead><tr><th>日期</th><th>方向</th><th>金额</th><th>份额</th><th>净值</th><th>来源</th><th /></tr></thead>
                                <tbody>
                                  {fundTransactions.slice(0, 30).map((tx) => (
                                    <tr key={tx.id}>
                                      <td>{tx.date}</td>
                                      <td className={tx.kind === 'buy' ? 'positive' : 'negative'}>{tx.kind === 'buy' ? '买入' : '卖出'}</td>
                                      <td>{money(tx.amount)}</td>
                                      <td>{formatNumber(tx.shares, 4)}</td>
                                      <td>{formatNumber(tx.nav, 4)}</td>
                                      <td>{tx.source === 'plan' ? `定投${tx.scheduledDate ? ` ${tx.scheduledDate}` : ''}` : '手动'}</td>
                                      <td>{tx.source === 'manual' && <button type="button" className="fund-link danger" onClick={() => void handleManualDelete(tx.id)}>删除</button>}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      </div>
                    </details>
                  )
                })}
              </div>
            )}
          </section>
        ))}
      </div>

      <div className="fund-grid">
        <section className="panel fund-plan-editor" id="fund-plan-editor">
          <div className="panel-head">
            <div><h3>{editingPlanId ? '编辑定投计划' : '创建定投计划'}</h3><span className="muted">针对一只基金，并选择归入哪些现有分类</span></div>
            {editingPlanId && <button className="btn" onClick={() => { setEditingPlanId(null); setFormMessage('') }}>取消编辑</button>}
          </div>
          <form className="fund-form" onSubmit={(event) => void handlePlanSubmit(event)}>
            <div className="fund-field">
              <label htmlFor="fund-plan-code">基金代码</label>
              <div className="fund-code-input">
                <input id="fund-plan-code" value={planForm.fundCode} placeholder="如 040046" inputMode="numeric" maxLength={6} onChange={(event) => { setPlanForm((prev) => ({ ...prev, fundCode: event.target.value })); if (resolved && resolved.code !== event.target.value.trim()) setResolved(null) }} />
                <button type="button" className="btn" disabled={resolving} onClick={() => { void doResolve(planForm.fundCode.trim()).then((fund) => setPlanForm((prev) => ({ ...prev, fundCode: fund.code, allocationKey: fund.allocationKey }))).catch(() => undefined) }}>{resolving ? '查询中…' : '识别基金'}</button>
              </div>
              {resolveError && <small className="error-note">{resolveError}</small>}
              {resolved && (
                <div className="fund-resolved">
                  <strong>{resolved.name}</strong>
                  <span>{FUND_ASSET_CLASS_LABELS[resolved.assetClass]}{resolved.category ? ` · ${resolved.category}` : ''}</span>
                  {resolved.latestNav ? <span>最新净值 {formatNumber(resolved.latestNav, 4)}（{resolved.navDate}）</span> : <span>货币基金按 1 元净值记账</span>}
                </div>
              )}
            </div>
            <div className="fund-field">
              <label htmlFor="fund-plan-allocation">所属现有分类</label>
              <select id="fund-plan-allocation" value={planForm.allocationKey} onChange={(event) => setPlanForm((prev) => ({ ...prev, allocationKey: event.target.value as FundAllocationKey }))}>
                {Object.entries(FUND_ALLOCATION_META).map(([key, meta]) => <option key={key} value={key}>{meta.label}{meta.target === null ? '' : `（目标 ${meta.target}%）`}</option>)}
              </select>
            </div>
            <div className="fund-field">
              <label htmlFor="fund-plan-amount">每期金额</label>
              <input id="fund-plan-amount" value={planForm.amount} inputMode="decimal" onChange={(event) => setPlanForm((prev) => ({ ...prev, amount: event.target.value }))} />
            </div>
            <div className="fund-field">
              <label htmlFor="fund-plan-frequency">频率</label>
              <select id="fund-plan-frequency" value={planForm.frequency} onChange={(event) => setPlanForm((prev) => ({ ...prev, frequency: event.target.value as PlanFormState['frequency'] }))}>
                <option value="daily">每个交易日</option>
                <option value="weekly">每周</option>
                <option value="monthly">每月</option>
              </select>
            </div>
            {planForm.frequency === 'weekly' && (
              <div className="fund-field">
                <label htmlFor="fund-plan-weekday">星期</label>
                <select id="fund-plan-weekday" value={planForm.weekday} onChange={(event) => setPlanForm((prev) => ({ ...prev, weekday: event.target.value }))}>
                  {[1, 2, 3, 4, 5].map((day) => <option key={day} value={String(day)}>{['', '周一', '周二', '周三', '周四', '周五'][day]}</option>)}
                </select>
              </div>
            )}
            {planForm.frequency === 'monthly' && (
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
            <div className="fund-field">
              <label htmlFor="fund-plan-note">备注（可选）</label>
              <input id="fund-plan-note" value={planForm.note} onChange={(event) => setPlanForm((prev) => ({ ...prev, note: event.target.value }))} />
            </div>
            <label className="fund-check"><input type="checkbox" checked={planForm.autoExecute} onChange={(event) => setPlanForm((prev) => ({ ...prev, autoExecute: event.target.checked }))} />到期自动生成买入</label>
            <label className="fund-check"><input type="checkbox" checked={planForm.enabled} onChange={(event) => setPlanForm((prev) => ({ ...prev, enabled: event.target.checked }))} />启用计划</label>
            <div className="fund-form-actions">
              <button type="submit" className="btn primary" disabled={saving || resolving}>{saving ? '处理中…' : editingPlanId ? '保存计划' : '创建计划'}</button>
              {formMessage && <span className={formMessage.startsWith('已') ? 'ok-note' : 'error-note'}>{formMessage}</span>}
            </div>
          </form>
        </section>

        <section className="panel">
          <div className="panel-head"><div><h3>手动补录一次买入/卖出</h3><span className="muted">日常定投不用填；用于首次建仓、补录或卖出</span></div></div>
          <form className="fund-form" onSubmit={(event) => void handleManualSubmit(event)}>
            <div className="fund-field-row">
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
                <select id="fund-manual-kind" value={manualForm.kind} onChange={(event) => setManualForm((prev) => ({ ...prev, kind: event.target.value as 'buy' | 'sell' }))}>
                  <option value="buy">买入</option>
                  <option value="sell">卖出</option>
                </select>
              </div>
              <div className="fund-field">
                <label htmlFor="fund-manual-amount">{manualForm.kind === 'buy' ? '买入金额（含手续费）' : '卖出份额'}</label>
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
              <div className="fund-field fund-field-wide">
                <label htmlFor="fund-manual-note">备注（可选）</label>
                <input id="fund-manual-note" value={manualForm.note} onChange={(event) => setManualForm((prev) => ({ ...prev, note: event.target.value }))} />
              </div>
            </div>
            <div className="fund-form-actions">
              <button type="submit" className="btn primary" disabled={saving}>{saving ? '提交中…' : '保存交易'}</button>
              {manualMessage && <span className={manualMessage.startsWith('已') ? 'ok-note' : 'error-note'}>{manualMessage}</span>}
            </div>
          </form>
        </section>
      </div>
    </div>
  )
}

import { useCallback, useEffect, useState, type FormEvent, type JSX } from 'react'
import type { FundAssetClass, FundDashboard, FundPlanInput } from '@trader/shared/contracts/fund'
import { FUND_ASSET_CLASS_LABELS } from '@trader/shared/contracts/fund'
import { describePlanFrequency } from '@trader/shared/fund'
import { api, money, percent, pnlClass, signedMoney } from '../lib/api'

type PlanFormState = {
  fundCode: string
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
  assetClass: FundAssetClass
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

function FundSparkline({ points }: { points: FundDashboard['performance']['points'] }): JSX.Element {
  const data = points.slice(-180)
  if (data.length < 2) return <div className="fund-spark-empty">净值更新后生成收益曲线</div>
  const values = data.map((p) => p.cumulativeReturn * 100)
  const min = Math.min(...values, 0)
  const max = Math.max(...values, 0)
  const span = max - min || 1
  const width = 720
  const height = 130
  const coords = values.map((v, i) => `${(i / (values.length - 1)) * width},${height - ((v - min) / span) * (height - 12) - 6}`).join(' ')
  return (
    <svg className="fund-spark" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label="累计收益率曲线">
      <line x1="0" x2={width} y1={height - ((0 - min) / span) * (height - 12) - 6} y2={height - ((0 - min) / span) * (height - 12) - 6} className="fund-spark-zero" />
      <polyline points={coords} fill="none" stroke="#5eead4" strokeWidth="2.4" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export default function FundPage(): JSX.Element {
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

  useEffect(() => {
    void load()
  }, [load])

  const doResolve = async (code: string): Promise<boolean> => {
    setResolving(true)
    setResolveError('')
    try {
      const result = await api.resolveFund(code)
      setResolved({
        code: result.code,
        name: result.name,
        assetClass: result.assetClass,
        category: result.category,
        latestNav: result.latestNav,
        navDate: result.navDate
      })
      return true
    } catch (err) {
      setResolved(null)
      setResolveError(err instanceof Error ? err.message : String(err))
      return false
    } finally {
      setResolving(false)
    }
  }

  const refreshFunds = async (): Promise<void> => {
    setRefreshBusy(true)
    setFormMessage('')
    try {
      const data = await api.refreshFund()
      setDashboard(data)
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
    if (!resolved || resolved.code !== code) {
      const ok = await doResolve(code)
      if (!ok) return
    }
    const amount = Number(planForm.amount)
    if (!Number.isFinite(amount) || amount <= 0) {
      setFormMessage('定投金额必须大于 0')
      return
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
    setSaving(true)
    try {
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

  const handleEditPlan = (plan: PlanView): void => {
    setEditingPlanId(plan.id)
    setResolved({
      code: plan.fundCode,
      name: plan.fundName,
      assetClass: plan.assetClass,
      latestNav: dashboard?.funds.find((fund) => fund.code === plan.fundCode)?.latestNav ?? null,
      navDate: dashboard?.funds.find((fund) => fund.code === plan.fundCode)?.navDate ?? null
    })
    setFormMessage('')
    setPlanForm({
      fundCode: plan.fundCode,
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
      <div className="page">
        <div className="panel empty-panel">
          {error ? <><div className="error-note">{error}</div><button className="btn" onClick={() => void load()}>重试</button></> : loading ? '正在读取基金账本…' : '暂无基金账本数据'}
        </div>
      </div>
    )
  }

  const summary = dashboard.performance.summary
  const activePositions = dashboard.positions.filter((row) => row.shares > 0)
  const fundNameByCode = new Map(dashboard.funds.map((fund) => [fund.code, fund.name]))
  const statusLabel = summary.targetStatus === 'empty' ? '等待净值' : summary.targetStatus === 'baseline' ? '基准日' : summary.targetStatus === 'insufficient' ? '不足30天' : summary.targetStatus === 'on-track' ? '符合10%年化目标' : '落后10%年化目标'

  return (
    <div className="page">
      <section className="panel">
        <div className="panel-head">
          <div>
            <h3>基金定投账本</h3>
            <span className="muted">输入基金代码识别基金；到期按公布净值自动生成买入，不用每天手工录入</span>
          </div>
          <div className="head-actions">
            <span className="muted">净值更新：{dashboard.navUpdatedAt ? new Date(dashboard.navUpdatedAt).toLocaleString('zh-CN') : '—'}</span>
            <button className="btn" disabled={refreshBusy} onClick={() => void refreshFunds()}>{refreshBusy ? '同步中…' : '刷新净值并执行计划'}</button>
          </div>
        </div>
        {error && <div className="error-note">{error}</div>}
        <div className="fund-metrics">
          <div><span>基金市值</span><strong>{money(dashboard.total.marketValue)}</strong><small>{activePositions.length} 只持仓</small></div>
          <div><span>持仓成本</span><strong>{money(dashboard.total.costBasis)}</strong><small>累计买入 {money(dashboard.total.totalBuyCost)}</small></div>
          <div><span>持仓收益</span><strong className={pnlClass(dashboard.total.holdingPnl)}>{signedMoney(dashboard.total.holdingPnl)}</strong><small>{percent(dashboard.total.holdingReturn)}</small></div>
          <div><span>累计收益（含已卖出）</span><strong className={pnlClass(dashboard.total.totalPnl)}>{signedMoney(dashboard.total.totalPnl)}</strong><small>TWR {percent(summary.cumulativeReturn)}</small></div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><div><h3>资产分类</h3><span className="muted">按基金细分到宽基、行业、海外、债券、商品等</span></div></div>
        {dashboard.assetClasses.length === 0 ? <div className="muted">还没有基金持仓。先在下方按代码添加基金或定投计划。</div> : (
          <div className="fund-classes">
            {dashboard.assetClasses.map((item) => (
              <div className="fund-class-row" key={item.assetClass}>
                <div className="fund-class-name"><strong>{item.label}</strong><span>{item.fundCount} 只基金</span></div>
                <div className="fund-bar-track"><div className="fund-bar-fill" style={{ width: `${Math.max(1, item.weight * 100)}%` }} /></div>
                <div className="fund-class-value"><strong>{money(item.marketValue)}</strong><span>{percent(item.weight, false)}</span></div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-head"><div><h3>累计收益率（时间加权）</h3><span className="muted">自动按每日总市值与净买入/卖出计算，剔除申赎影响</span></div><span className={`fund-target ${summary.targetStatus === 'on-track' ? 'positive' : summary.targetStatus === 'behind' ? 'negative' : ''}`}>{statusLabel}</span></div>
        <FundSparkline points={dashboard.performance.points} />
        <div className="fund-perf-foot">
          <span>累计收益 <strong className={pnlClass(summary.cumulativeProfit)}>{signedMoney(summary.cumulativeProfit)}</strong></span>
          <span>累计收益率 <strong className={pnlClass(summary.cumulativeReturn)}>{percent(summary.cumulativeReturn)}</strong></span>
          <span>年化 <strong className={pnlClass(summary.annualizedReturn ?? 0)}>{summary.annualizedReturn === null ? '—' : percent(summary.annualizedReturn)}</strong></span>
          <span>已运行 {summary.elapsedDays} 天</span>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head"><div><h3>持仓基金</h3><span className="muted">按最新公布净值估值</span></div></div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>基金</th><th>分类</th><th>份额</th><th>成本净值</th><th>最新净值</th><th>市值</th><th>持仓收益</th><th>累计收益</th></tr></thead>
            <tbody>
              {activePositions.map((row) => (
                <tr key={row.code}>
                  <td><strong>{row.name}</strong><small>{row.code}{row.company ? ` · ${row.company}` : ''}</small></td>
                  <td>{row.assetClassLabel}</td>
                  <td>{row.shares.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                  <td>{row.avgCost.toFixed(4)}</td>
                  <td>{row.latestNav.toFixed(4)}<small>{row.navDate}</small></td>
                  <td>{money(row.marketValue)}</td>
                  <td className={pnlClass(row.holdingPnl)}>{signedMoney(row.holdingPnl)}<small>{percent(row.holdingReturn)}</small></td>
                  <td className={pnlClass(row.totalPnl)}>{signedMoney(row.totalPnl)}<small>{percent(row.totalReturn)}</small></td>
                </tr>
              ))}
              {activePositions.length === 0 && <tr><td colSpan={8} className="muted">暂无持仓</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <div className="fund-grid">
        <section className="panel fund-plan-editor">
          <div className="panel-head">
            <div><h3>{editingPlanId ? '编辑定投计划' : '新建定投计划'}</h3><span className="muted">每日/每周/每月，按公布净值自动买入</span></div>
            {editingPlanId && <button className="btn" onClick={() => { setEditingPlanId(null); setFormMessage('') }}>取消编辑</button>}
          </div>
          <form className="fund-form" onSubmit={(event) => void handlePlanSubmit(event)}>
            <div className="fund-field">
              <label htmlFor="fund-plan-code">基金代码</label>
              <div className="fund-code-input">
                <input id="fund-plan-code" value={planForm.fundCode} placeholder="如 040046" inputMode="numeric" maxLength={6} onChange={(event) => { setPlanForm((prev) => ({ ...prev, fundCode: event.target.value })); if (resolved && resolved.code !== event.target.value.trim()) setResolved(null) }} />
                <button type="button" className="btn" disabled={resolving} onClick={() => void doResolve(planForm.fundCode.trim())}>{resolving ? '查询中…' : '识别基金'}</button>
              </div>
              {resolveError && <small className="error-note">{resolveError}</small>}
              {resolved && (
                <div className="fund-resolved">
                  <strong>{resolved.name}</strong>
                  <span>{FUND_ASSET_CLASS_LABELS[resolved.assetClass]}{resolved.category ? ` · ${resolved.category}` : ''}</span>
                  {resolved.latestNav ? <span>最新净值 {resolved.latestNav.toFixed(4)}（{resolved.navDate}）</span> : <span>货币基金按 1 元净值记账</span>}
                </div>
              )}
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
              {formMessage && <span className={formMessage.includes('失败') || formMessage.includes('请输入') || formMessage.includes('必须') ? 'error-note' : 'ok-note'}>{formMessage}</span>}
            </div>
          </form>
        </section>

        <section className="panel fund-plans-panel">
          <div className="panel-head"><div><h3>定投计划</h3><span className="muted">已启用 {dashboard.plans.filter((plan) => plan.enabled).length} 个</span></div></div>
          {dashboard.plans.length === 0 ? <div className="muted">还没有计划。</div> : (
            <div className="fund-plan-list">
              {dashboard.plans.map((plan) => (
                <div className={`fund-plan ${plan.enabled ? '' : 'fund-plan-off'}`} key={plan.id}>
                  <div className="fund-plan-main">
                    <div><strong>{plan.fundName}</strong><small>{plan.fundCode} · {FUND_ASSET_CLASS_LABELS[plan.assetClass]}</small></div>
                    <div className="fund-plan-amount"><strong>{money(plan.amount)}</strong><span>{describePlanFrequency(plan)}</span></div>
                  </div>
                  <div className="fund-plan-meta">
                    <span>开始 {plan.startDate}</span>
                    <span>下一计划 {plan.nextExecutionDate ?? '已结束'}</span>
                    <span>最近执行 {plan.lastExecutedDate ?? '—'}</span>
                    {plan.pendingCount > 0 && <span className="fund-warn">待执行 {plan.pendingCount} 期</span>}
                    {plan.platform && <span>{plan.platform}</span>}
                    {!plan.autoExecute && <span>仅记录不自动买入</span>}
                  </div>
                  <div className="fund-plan-actions">
                    <button type="button" className="btn" onClick={() => void handlePlanToggle(plan)}>{plan.enabled ? '停用' : '启用'}</button>
                    <button type="button" className="btn" onClick={() => handleEditPlan(plan)}>编辑</button>
                    <button type="button" className="btn danger" onClick={() => void handlePlanDelete(plan)}>删除</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <div className="fund-grid">
        <section className="panel">
          <div className="panel-head"><div><h3>手动补录一次买入/卖出</h3><span className="muted">日常定投不用填；只用于首次建仓、补录或卖出</span></div></div>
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
              {manualMessage && <span className={manualMessage.includes('已') ? 'ok-note' : 'error-note'}>{manualMessage}</span>}
            </div>
          </form>
        </section>

        <section className="panel">
          <div className="panel-head"><div><h3>最近交易</h3><span className="muted">定投计划自动买入标记为“定投”，手动补录标记为“手动”</span></div></div>
          <div className="table-wrap fund-tx-wrap">
            <table className="data-table">
              <thead><tr><th>日期</th><th>基金</th><th>方向</th><th>金额</th><th>份额</th><th>净值</th><th>来源</th><th /></tr></thead>
              <tbody>
                {dashboard.transactions.slice(0, 60).map((tx) => (
                  <tr key={tx.id}>
                    <td>{tx.date}</td>
                    <td>{fundNameByCode.get(tx.fundCode) ?? tx.fundCode}<small>{tx.fundCode}{tx.platform ? ` · ${tx.platform}` : ''}</small></td>
                    <td className={tx.kind === 'buy' ? 'positive' : 'negative'}>{tx.kind === 'buy' ? '买入' : '卖出'}</td>
                    <td>{money(tx.amount)}</td>
                    <td>{tx.shares.toLocaleString('zh-CN', { maximumFractionDigits: 4 })}</td>
                    <td>{tx.nav.toFixed(4)}</td>
                    <td>{tx.source === 'plan' ? `定投${tx.scheduledDate ? ` ${tx.scheduledDate}` : ''}` : '手动'}</td>
                    <td>{tx.source === 'manual' && <button type="button" className="fund-link danger" onClick={() => void handleManualDelete(tx.id)}>删除</button>}</td>
                  </tr>
                ))}
                {dashboard.transactions.length === 0 && <tr><td colSpan={8} className="muted">暂无交易记录</td></tr>}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  )
}

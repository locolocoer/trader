import { useEffect, useMemo, useState, type JSX } from 'react'
import type { FundAllocationKey, FundDashboard } from '@trader/shared/contracts/fund'
import type { ExecutionAssetKey, MarketQuotes, PortfolioSnapshot } from '../lib/types'
import { ASSET_LABELS, ASSET_COLORS, TARGETS } from '../lib/types'
import { calculateMonthlyBaseContributions, subtractMonthlyNetFlows, type ExecutionValues } from '../lib/strategy'
import { api, money, percentPoints, pnlClass, signedMoney } from '../lib/api'

function emptyExecution(): ExecutionValues {
  return { csi300: 0, nasdaq: 0, sp500: 0, dividend: 0, tech: 0, bond: 0, gold: 0 }
}

function toExecutionHoldings(holdings: PortfolioSnapshot['payload']['holdings']): ExecutionValues {
  const h = holdings
  return {
    csi300: h.csi300,
    nasdaq: (h.nasdaq ?? 0) + (h.nasdaqOtc ?? 0),
    sp500: h.sp500,
    dividend: h.dividend,
    tech: h.tech,
    bond: h.bond,
    gold: h.gold
  }
}

function monthOf(date: string): string {
  return date.slice(0, 7)
}

function currentMonth(): string {
  const now = new Date()
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit' }).formatToParts(now)
  const y = parts.find((p) => p.type === 'year')?.value ?? ''
  const m = parts.find((p) => p.type === 'month')?.value ?? ''
  return `${y}-${m}`
}

export default function TodayPage({ snapshot, quotes, quotesError }: {
  snapshot: PortfolioSnapshot | null
  quotes: MarketQuotes | null
  quotesError: string
}): JSX.Element {
  const payload = snapshot?.payload
  const holdings = payload?.holdings
  const [fundDashboard, setFundDashboard] = useState<FundDashboard | null>(null)

  useEffect(() => {
    let cancelled = false
    void api.getFundDashboard()
      .then((data) => { if (!cancelled) setFundDashboard(data) })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [snapshot?.revision])

  const effectiveHoldings = useMemo(() => {
    if (!holdings) return null
    const fundValue = (key: FundAllocationKey): number =>
      fundDashboard?.categories.find((category) => category.key === key)?.fundMarketValue ?? 0
    return {
      ...holdings,
      csi300: holdings.csi300 + fundValue('csi300'),
      nasdaqOtc: holdings.nasdaqOtc + fundValue('nasdaq'),
      sp500: holdings.sp500 + fundValue('sp500'),
      dividend: holdings.dividend + fundValue('dividend'),
      cash: holdings.cash + fundValue('cash'),
      tech: holdings.tech + fundValue('tech'),
      bond: holdings.bond + fundValue('bond'),
      gold: holdings.gold + fundValue('gold')
    }
  }, [holdings, fundDashboard])
  const holdingTotal = effectiveHoldings
    ? Object.values(effectiveHoldings).reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0)
    : 0

  let executionHoldings = emptyExecution()
  let monthFlows = emptyExecution()
  let base = emptyExecution()
  let actual = emptyExecution()
  let pauses: Record<ExecutionAssetKey, boolean> = { csi300: false, nasdaq: false, sp500: false, dividend: false, tech: false, bond: false, gold: false }
  let overweight: Record<ExecutionAssetKey, boolean> = { ...pauses }
  let hasHoldings = false

  if (payload && effectiveHoldings) {
    executionHoldings = toExecutionHoldings(effectiveHoldings)
    hasHoldings = Object.values(executionHoldings).some((v) => v > 0)
    const month = currentMonth()
    for (const record of payload.performanceRecords) {
      if (monthOf(record.date) !== month || !record.assetFlows) continue
      for (const key of Object.keys(executionHoldings) as ExecutionAssetKey[]) {
        const flow = key === 'nasdaq'
          ? (record.assetFlows.nasdaq ?? 0) + (record.assetFlows.nasdaqOtc ?? 0)
          : (record.assetFlows[key] ?? 0)
        monthFlows[key] += flow
      }
    }
    const total = Object.values(executionHoldings).reduce((s, v) => s + v, 0)
    for (const key of Object.keys(executionHoldings) as ExecutionAssetKey[]) {
      const weight = total > 0 ? executionHoldings[key] / total * 100 : 0
      overweight[key] = hasHoldings && weight - TARGETS[key] > 5
    }
    pauses = { ...payload.riskPauses }
    const assets = (Object.keys(TARGETS) as ExecutionAssetKey[]).map((key) => ({ key, target: TARGETS[key] }))
    base = calculateMonthlyBaseContributions(assets, executionHoldings, monthFlows, payload.surplus, overweight)
    actual = subtractMonthlyNetFlows(base, monthFlows, undefined, pauses)
  }

  const totalActual = Object.values(actual).reduce((s, v) => s + v, 0)
  const reserved = Math.max(0, (payload?.surplus ?? 0) - totalActual)

  return (
    <div className="page">
      <section className="hero-card">
        <div className="hero-main">
          <span className="eyebrow">MONTHLY PLAN · TODAY</span>
          <h2>{hasHoldings ? '本月执行计划' : '先登记持仓，再生成执行计划'}</h2>
          <p>按「低配缺口优先」计算本月新增资金分配；行情数据来自线上接口，登记后自动同步网站。</p>
        </div>
        <div className="hero-side">
          <div><span>持仓总市值</span><strong>{snapshot ? money(holdingTotal) : '—'}</strong></div>
          <div><span>本月可投资金</span><strong>{payload ? money(payload.surplus) : '—'}</strong></div>
          <div><span>预留现金</span><strong>{payload ? money(reserved) : '—'}</strong></div>
        </div>
      </section>

      <div className="metric-grid">
        <div className="metric-card">
          <span>持仓总市值</span>
          <strong>{snapshot ? money(holdingTotal) : '—'}</strong>
          <small>含现金 · 来自云端账户</small>
        </div>
        <div className="metric-card">
          <span>纳指100（场内+场外）</span>
          <strong>{snapshot && effectiveHoldings ? money((effectiveHoldings.nasdaq ?? 0) + (effectiveHoldings.nasdaqOtc ?? 0)) : '—'}</strong>
          <small>目标 45%</small>
        </div>
        <div className="metric-card">
          <span>本月可投资金</span>
          <strong>{snapshot ? money(payload?.surplus ?? 0) : '—'}</strong>
          <small>登记后可调整</small>
        </div>
        <div className="metric-card">
          <span>本期拟投入</span>
          <strong className="accent">{snapshot ? money(totalActual) : '—'}</strong>
          <small>已按本次净出入抵扣</small>
        </div>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h3>执行明细</h3>
          <span className="muted">基础分配 × 风险暂缓 − 本月净出入</span>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>资产</th><th>当前市值</th><th>目标</th><th>基础分配</th><th>本月净出入</th><th>建议投入</th><th>风险暂缓</th>
              </tr>
            </thead>
            <tbody>
              {(Object.keys(TARGETS) as ExecutionAssetKey[]).map((key) => {
                const value = executionHoldings[key]
                const total = Object.values(executionHoldings).reduce((s, v) => s + v, 0)
                const weight = total > 0 ? (value / total) * 100 : 0
                return (
                  <tr key={key}>
                    <td><span className="series-dot" style={{ background: ASSET_COLORS[key] }} />{ASSET_LABELS[key]}</td>
                    <td>{money(value)}</td>
                    <td>
                      {TARGETS[key]}% <small className={weight - TARGETS[key] > 5 ? 'over' : weight - TARGETS[key] < -5 ? 'under' : 'muted'}>
                        {hasHoldings ? `(${weight.toFixed(1)}%)` : ''}
                      </small>
                    </td>
                    <td>{money(base[key])}</td>
                    <td className={pnlClass(monthFlows[key])}>{signedMoney(monthFlows[key])}</td>
                    <td className="strong">{money(actual[key])}</td>
                    <td>{pauses[key] ? <span className="tag warn">已暂缓</span> : overweight[key] ? <span className="tag warn">超配暂停</span> : <span className="tag ok">正常</span>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>实时行情</h3>
          <span className="muted">来自线上行情接口 · 每 5 分钟更新</span>
        </div>
        {quotesError ? (
          <div className="error-note">{quotesError}</div>
        ) : (
          <div className="quote-grid">
            {quotes ? Object.entries(quotes.quotes).map(([key, q]) => (
              <div className="quote-card" key={key}>
                <span className="quote-label">{key === 'csi300' ? '沪深300' : key === 'nasdaq' ? 'QQQ' : key === 'sp500' ? 'SPY' : key === 'dividend' ? '红利低波50' : key === 'bond' ? '国债ETF' : key === 'gold' ? '黄金ETF' : q.label}</span>
                <strong>{q.price.toFixed(key === 'csi300' ? 2 : 3)}</strong>
                <span className={pnlClass(q.changePercent)}>{percentPoints(q.changePercent)}</span>
                <small>{q.quoteTime}</small>
              </div>
            )) : <div className="muted">加载中…</div>}
          </div>
        )}
      </section>
    </div>
  )
}

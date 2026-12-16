import { useCallback, useEffect, useMemo, useState, type JSX } from 'react'
import type { PaperDashboard } from '../lib/types'
import { QUANT_ETF_NAMES } from '../lib/types'
import { LineChart, type ChartSeries } from '../components/Charts'
import { api, money, percent, pnlClass, shortDate, signedMoney } from '../lib/api'

const COLORS = ['#5eead4', '#60a5fa', '#f472b6', '#fbbf24', '#a78bfa', '#34d399', '#fb923c', '#38bdf8', '#e879f9', '#facc15', '#4ade80', '#f87171', '#94a3b8', '#c084fc']

export default function PaperPage(): JSX.Element {
  const [data, setData] = useState<PaperDashboard | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setData(await api.getPaper())
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const modelCount = data?.tracks.length || 1

  const compareSeries: ChartSeries[] = useMemo(() => {
    if (!data) return []
    return data.tracks.map((track, index) => ({
      name: track.name,
      color: COLORS[index % COLORS.length],
      points: data.navHistory.map((point) => {
        const investedPerModel = point.invested / modelCount
        const nav = point.trackNav?.[track.id] ?? 0
        return {
          label: shortDate(point.date),
          value: investedPerModel > 0 ? (nav / investedPerModel - 1) * 100 : 0
        }
      })
    }))
  }, [data, modelCount])

  if (!data) {
    return (
      <div className="page">
        <div className="panel empty-panel">
          {error ? <div className="error-note">{error}</div> : '正在读取模拟盘数据…'}
        </div>
      </div>
    )
  }

  const perModelInvested = data.tracks[0]?.invested ?? 0
  const sorted = [...data.tracks].sort((a, b) => b.totalReturn - a.totalReturn)
  const leader = sorted[0]
  const laggard = sorted.at(-1)

  return (
    <div className="page">
      <div className="metric-grid">
        <div className="metric-card">
          <span>单模型累计投入</span>
          <strong>{money(perModelInvested)}</strong>
          <small>{data.tracks.length} 个模型 · 每模型每日 {money(data.account.dailyAmount)}</small>
        </div>
        <div className="metric-card">
          <span>领先模型</span>
          <strong className={pnlClass(leader?.totalReturn ?? 0)}>{leader ? percent(leader.totalReturn) : '—'}</strong>
          <small>{leader?.name ?? ''}</small>
        </div>
        <div className="metric-card">
          <span>落后模型</span>
          <strong className={pnlClass(laggard?.totalReturn ?? 0)}>{laggard ? percent(laggard.totalReturn) : '—'}</strong>
          <small>{laggard?.name ?? ''}</small>
        </div>
        <div className="metric-card">
          <span>已运行</span>
          <strong>{data.account.nDays} 个交易日</strong>
          <small>截至 {data.account.lastDate ?? '—'}</small>
        </div>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h3>全模型收益率对比（等额资金）</h3>
            <span className="muted">{data.model.execution}</span>
          </div>
          <button className="btn" onClick={() => void load()}>{loading ? '刷新中…' : '刷新'}</button>
        </div>
        {error && <div className="error-note">{error}</div>}
        <LineChart series={compareSeries} height={320} formatValue={(v) => `${v.toFixed(1)}%`} showZero />
        <div className="legend">
          {data.tracks.map((track, index) => (
            <span key={track.id} className="legend-item">
              <i style={{ background: COLORS[index % COLORS.length] }} />{track.name}
            </span>
          ))}
        </div>
      </section>

      <div className="model-grid">
        {sorted.map((track) => {
          const trades = data.trades.filter((trade) => trade.track === track.id).slice(0, 40)
          const series: ChartSeries[] = [{
            name: '收益率',
            color: COLORS[data.tracks.indexOf(track) % COLORS.length],
            points: data.navHistory.map((point) => {
              const investedPerModel = point.invested / modelCount
              const nav = point.trackNav?.[track.id] ?? 0
              return { label: shortDate(point.date), value: investedPerModel > 0 ? (nav / investedPerModel - 1) * 100 : 0 }
            })
          }]
          return (
            <section className="model-card" key={track.id}>
              <div className="model-head">
                <div>
                  <span className="eyebrow">{track.model}</span>
                  <h4>{track.name}</h4>
                  <small>{track.modelFile}</small>
                </div>
                <strong>{money(track.nav)}</strong>
              </div>
              <div className="model-metrics">
                <div><span>累计投入</span><strong>{money(track.invested)}</strong></div>
                <div><span>投资收益</span><strong className={pnlClass(track.totalPnl)}>{signedMoney(track.totalPnl)}</strong><small>{percent(track.totalReturn)}</small></div>
                <div><span>最近日</span><strong className={pnlClass(track.dailyPnl)}>{percent(track.dailyReturn)}</strong><small>{signedMoney(track.dailyPnl)}</small></div>
              </div>
              <LineChart series={series} height={120} formatValue={(v) => `${v.toFixed(1)}%`} showZero />
              <details className="trades">
                <summary>调仓明细（{trades.length} 笔）</summary>
                {trades.length === 0 ? <p className="muted pad">该模型暂无调仓记录。</p> : (
                  <div className="trade-list">
                    {trades.map((trade) => (
                      <div className="trade-row" key={trade.id}>
                        <span><strong>{trade.date}</strong><small>{QUANT_ETF_NAMES[trade.code] ?? trade.code} · {trade.code}</small></span>
                        <span className={trade.side === 'buy' ? 'positive' : 'negative'}>{trade.side === 'buy' ? '买入' : '卖出'}</span>
                        <span><strong>{money(trade.amount)}</strong><small>目标 {(trade.targetWeight * 100).toFixed(1)}%</small></span>
                      </div>
                    ))}
                  </div>
                )}
              </details>
            </section>
          )
        })}
      </div>
    </div>
  )
}

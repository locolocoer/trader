import type { JSX } from 'react'
import type { PortfolioSnapshot } from '../lib/types'
import { calculatePerformance } from '../lib/performance'
import { LineChart } from '../components/Charts'
import { money, percent, pnlClass, shortDate, signedMoney } from '../lib/api'

export default function PerformancePage({ snapshot }: { snapshot: PortfolioSnapshot | null }): JSX.Element {
  if (!snapshot) {
    return <div className="page"><div className="panel empty-panel">登录后读取收益记录。</div></div>
  }
  const records = snapshot.payload.performanceRecords ?? []
  const perf = calculatePerformance(records, 0.1)
  const points = perf.points.slice(-60)
  const profitSeries = [{
    name: '累计收益',
    color: '#5eead4',
    points: points.map((p) => ({ label: shortDate(p.date), value: p.cumulativeProfit }))
  }]
  const returnSeries = [
    {
      name: '累计收益率',
      color: '#5eead4',
      points: points.map((p) => ({ label: shortDate(p.date), value: p.cumulativeReturn * 100 }))
    },
    {
      name: '10% 年化目标',
      color: '#fbbf24',
      points: points.map((p) => ({ label: shortDate(p.date), value: p.targetCumulativeReturn * 100 }))
    }
  ]
  const statusText = {
    empty: '暂无记录',
    baseline: '基准日',
    insufficient: '不足30天，暂不年化',
    'on-track': '进度符合目标',
    behind: '进度落后于目标'
  }[perf.targetStatus]

  return (
    <div className="page">
      <div className="metric-grid">
        <div className="metric-card">
          <span>累计收益</span>
          <strong className={pnlClass(perf.cumulativeProfit)}>{signedMoney(perf.cumulativeProfit)}</strong>
          <small>{records.length} 条每日记录</small>
        </div>
        <div className="metric-card">
          <span>累计收益率（TWR）</span>
          <strong className={pnlClass(perf.cumulativeReturn)}>{percent(perf.cumulativeReturn)}</strong>
          <small>剔除外部净出入</small>
        </div>
        <div className="metric-card">
          <span>最近一日收益</span>
          <strong className={pnlClass(perf.latestProfit ?? 0)}>{perf.latestProfit === null ? '—' : signedMoney(perf.latestProfit)}</strong>
          <small>{perf.latestDailyReturn === null ? '—' : percent(perf.latestDailyReturn)}</small>
        </div>
        <div className="metric-card">
          <span>目标进度</span>
          <strong>{statusText}</strong>
          <small>已累计 {perf.elapsedDays} 天 · 同期目标 {percent(perf.targetCumulativeReturn)}</small>
        </div>
      </div>

      <div className="chart-grid-2">
        <section className="panel">
          <div className="panel-head"><h3>累计收益</h3><span className="muted">最近 60 条记录</span></div>
          <LineChart series={profitSeries} height={240} formatValue={(v) => money(v).replace(/\.00$/, '')} showZero />
        </section>
        <section className="panel">
          <div className="panel-head"><h3>累计收益率与 10% 目标</h3><span className="muted">时间加权收益率</span></div>
          <LineChart series={returnSeries} height={240} formatValue={(v) => `${v.toFixed(1)}%`} showZero />
        </section>
      </div>

      <section className="panel">
        <div className="panel-head"><h3>逐日记录</h3><span className="muted">按日期倒序，最近在上</span></div>
        <div className="table-wrap max-h">
          <table className="data-table">
            <thead>
              <tr><th>日期</th><th>账户总市值</th><th>净出入</th><th>当日收益</th></tr>
            </thead>
            <tbody>
              {[...perf.points].reverse().slice(0, 60).map((point) => (
                <tr key={point.date}>
                  <td>{point.date}</td>
                  <td>{money(point.totalValue)}</td>
                  <td className={pnlClass(point.netFlow)}>{signedMoney(point.netFlow)}</td>
                  <td className={pnlClass(point.profit ?? 0)}>{point.profit === null ? '—' : signedMoney(point.profit)}</td>
                </tr>
              ))}
              {perf.points.length === 0 && (
                <tr><td colSpan={4} className="muted">暂无记录</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

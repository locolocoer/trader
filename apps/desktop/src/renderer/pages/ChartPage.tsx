import { useCallback, useEffect, useMemo, useState, type JSX } from 'react'
import type { IntradayPayload, MarketHistory } from '../lib/types'
import { LineChart } from '../components/Charts'
import { api, percentPoints, pnlClass, shortDate } from '../lib/api'

const ASSETS: { key: string; name: string }[] = [
  { key: 'csi300', name: '沪深300' },
  { key: 'nasdaq', name: '纳指100（QQQ）' },
  { key: 'sp500', name: '标普500（SPY）' },
  { key: 'dividend', name: '红利低波50' },
  { key: 'vix', name: 'VIX' },
  { key: 'vxn', name: 'VXN' }
]

const RANGES: { key: string; name: string; days: number }[] = [
  { key: 'week', name: '近1周', days: 7 },
  { key: 'year', name: '近1年', days: 365 },
  { key: '10y', name: '近10年', days: 3653 },
  { key: '20y', name: '近20年', days: 7320 }
]

export default function ChartPage(): JSX.Element {
  const [asset, setAsset] = useState('csi300')
  const [range, setRange] = useState('year')
  const [mode, setMode] = useState<'daily' | 'intraday'>('daily')
  const [history, setHistory] = useState<MarketHistory | null>(null)
  const [intraday, setIntraday] = useState<IntradayPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const supportsIntraday = asset === 'csi300' || asset === 'nasdaq' || asset === 'sp500' || asset === 'dividend'

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      if (mode === 'intraday' && supportsIntraday) {
        const data = await api.getIntraday(asset)
        setIntraday(data)
        setHistory(null)
      } else {
        const data = await api.getHistory(asset)
        setHistory(data)
        setIntraday(null)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [asset, mode, supportsIntraday])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    if (mode !== 'intraday') return
    const timer = window.setInterval(() => { void load() }, 15000)
    return () => window.clearInterval(timer)
  }, [mode, load])

  const dailySeries = useMemo(() => {
    if (!history) return []
    const days = RANGES.find((r) => r.key === range)?.days ?? 365
    const last = new Date(history.history.at(-1)?.date ?? Date.now()).getTime()
    const filtered = history.history.filter((p) => new Date(p.date).getTime() >= last - days * 86_400_000)
    return [{ name: '收盘价', color: '#5eead4', points: filtered.map((p) => ({ label: range === '10y' || range === '20y' ? p.date.slice(0, 7) : shortDate(p.date), value: p.value })) }]
  }, [history, range])

  const intradaySeries = useMemo(() => {
    if (!intraday) return []
    const points = intraday.intraday ?? []
    return [{
      name: '最新价',
      color: '#5eead4',
      points: points.map((p) => {
        const label = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' }).format(new Date(p.date))
        return { label, value: p.value }
      })
    }]
  }, [intraday])

  const isIntradayView = mode === 'intraday' && supportsIntraday && intraday
  const quote = isIntradayView ? intraday : history

  return (
    <div className="page">
      <section className="panel">
        <div className="panel-head wrap">
          <div className="segmented">
            {ASSETS.map((item) => (
              <button key={item.key} className={`seg ${asset === item.key ? 'active' : ''}`} onClick={() => setAsset(item.key)}>{item.name}</button>
            ))}
          </div>
          <div className="segmented">
            <button className={`seg ${mode === 'daily' ? 'active' : ''}`} onClick={() => setMode('daily')}>日线</button>
            <button className={`seg ${mode === 'intraday' ? 'active' : ''}`} disabled={!supportsIntraday} onClick={() => setMode('intraday')}>日内</button>
          </div>
          {mode === 'daily' && (
            <div className="segmented">
              {RANGES.map((item) => (
                <button key={item.key} className={`seg ${range === item.key ? 'active' : ''}`} onClick={() => setRange(item.key)}>{item.name}</button>
              ))}
            </div>
          )}
          <button className="btn" onClick={() => void load()}>{loading ? '加载中…' : '刷新'}</button>
        </div>

        {error && <div className="error-note">{error}</div>}
        {quote && (
          <div className="quote-strip">
            <div><span>最新</span><strong>{quote.price.toFixed(2)}</strong></div>
            <div><span>涨跌</span><strong className={pnlClass(quote.changePercent)}>{percentPoints(quote.changePercent)}</strong></div>
            {isIntradayView && intraday?.previousClose && (
              <div><span>昨收</span><strong>{intraday.previousClose.toFixed(2)}</strong></div>
            )}
            {!isIntradayView && history && (
              <>
                <div><span>近1年涨跌</span><strong className={pnlClass(history.return1y ?? 0)}>{history.return1y === undefined ? '—' : percentPoints(history.return1y)}</strong></div>
                <div><span>区间高点回撤</span><strong className="negative">{history.drawdown === undefined ? '—' : `−${history.drawdown.toFixed(2)}%`}</strong></div>
                <div><span>200日偏离</span><strong>{history.ma200Deviation === undefined ? '—' : percentPoints(history.ma200Deviation)}</strong></div>
              </>
            )}
            <div className="quote-time"><span>行情时间</span><strong>{quote.quoteTime}</strong></div>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>{ASSETS.find((a) => a.key === asset)?.name} {isIntradayView ? '日内走势' : '日线走势'}</h3>
          <span className="muted">{quote ? `${quote.source}` : ''}</span>
        </div>
        {isIntradayView
          ? <LineChart series={intradaySeries} height={320} formatValue={(v) => v.toFixed(2)} reference={intraday?.previousClose ? { value: intraday.previousClose, label: `昨收 ${intraday.previousClose.toFixed(2)}` } : undefined} />
          : <LineChart series={dailySeries} height={320} formatValue={(v) => v.toFixed(2)} />}
      </section>
    </div>
  )
}

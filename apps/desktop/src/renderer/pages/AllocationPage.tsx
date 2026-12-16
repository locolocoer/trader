import { useEffect, useState, type JSX } from 'react'
import type { ExecutionAssetKey, PortfolioPayload, PortfolioSnapshot } from '../lib/types'
import { ASSET_LABELS, ASSET_COLORS, TARGETS } from '../lib/types'
import { api, money, percent } from '../lib/api'
import FundAllocationPanel from './FundAllocationPanel'

const EDIT_KEYS: { key: string; label: string; target?: number; color: string }[] = [
  { key: 'csi300', label: '沪深300', target: 5, color: ASSET_COLORS.csi300 },
  { key: 'nasdaq', label: '纳指100', target: 45, color: ASSET_COLORS.nasdaq },
  { key: 'sp500', label: '标普500', target: 10, color: ASSET_COLORS.sp500 },
  { key: 'dividend', label: '标普红利低波50', target: 5, color: ASSET_COLORS.dividend },
  { key: 'tech', label: '其他科技', target: 15, color: ASSET_COLORS.tech },
  { key: 'bond', label: '债券基金', target: 15, color: ASSET_COLORS.bond },
  { key: 'gold', label: '黄金', target: 5, color: ASSET_COLORS.gold },
  { key: 'cash', label: '现金', color: ASSET_COLORS.cash }
]

type Draft = Record<string, string>

export default function AllocationPage({ snapshot, onSaved, onPortfolioChanged }: {
  snapshot: PortfolioSnapshot | null
  onSaved: (snapshot: PortfolioSnapshot) => void
  onPortfolioChanged?: () => void
}): JSX.Element {
  const [draft, setDraft] = useState<Draft>({})
  const [surplus, setSurplus] = useState('')
  const [pauses, setPauses] = useState<Record<ExecutionAssetKey, boolean>>({ csi300: false, nasdaq: false, sp500: false, dividend: false, tech: false, bond: false, gold: false })
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!snapshot) return
    const h = snapshot.payload.holdings
    setDraft({
      csi300: String(h.csi300 ?? 0),
      nasdaq: String((h.nasdaq ?? 0) + (h.nasdaqOtc ?? 0)),
      sp500: String(h.sp500 ?? 0),
      dividend: String(h.dividend ?? 0),
      tech: String(h.tech ?? 0),
      bond: String(h.bond ?? 0),
      gold: String(h.gold ?? 0),
      cash: String(h.cash ?? 0)
    })
    setSurplus(String(snapshot.payload.surplus ?? 0))
    setPauses(snapshot.payload.riskPauses)
    setMessage('')
    setError('')
  }, [snapshot])

  if (!snapshot) {
    return <div className="page"><div className="panel empty-panel">登录后可从云端读取持仓并编辑。</div></div>
  }

  const values: Record<string, number> = Object.fromEntries(EDIT_KEYS.map((item) => [item.key, Number(draft[item.key] ?? 0) || 0]))
  const total = Object.values(values).reduce((s, v) => s + v, 0)
  const surplusNumber = Number(surplus) || 0

  const change = (key: string, value: string): void => {
    setDraft((prev) => ({ ...prev, [key]: value }))
    setMessage('')
  }

  const save = async (): Promise<void> => {
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const payload: PortfolioPayload = {
        ...snapshot.payload,
        holdings: {
          csi300: values.csi300,
          nasdaq: 0,
          nasdaqOtc: values.nasdaq,
          sp500: values.sp500,
          dividend: values.dividend,
          cash: values.cash,
          tech: values.tech,
          bond: values.bond,
          gold: values.gold
        },
        surplus: surplusNumber,
        riskPauses: pauses
      }
      const result = await api.savePortfolio(payload, snapshot.revision)
      if (result.status === 'saved' && result.snapshot) {
        onSaved(result.snapshot)
        setMessage('已保存并同步到网站')
      } else if (result.status === 'conflict') {
        setError('云端版本已被其他设备修改，请刷新后重试')
      } else {
        setError('保存返回了意外结果')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page">
      <section className="panel">
        <div className="panel-head">
          <div>
            <h3>旧版分类汇总（未拆分部分，可编辑）</h3>
            <span className="muted">修改后保存到云端；下方按同一组分类展示具体基金账户与独立账本</span>
          </div>
          <div className="head-actions">
            <button className="btn" disabled={saving} onClick={() => void save()}>{saving ? '保存中…' : '保存到云端'}</button>
          </div>
        </div>
        {message && <div className="ok-note">{message}</div>}
        {error && <div className="error-note">{error}</div>}
        <div className="alloc-list">
          {EDIT_KEYS.map((item) => {
            const value = values[item.key]
            const weight = total > 0 ? value / total * 100 : 0
            const target = item.target
            return (
              <div className="alloc-row" key={item.key}>
                <div className="alloc-name">
                  <span className="series-dot" style={{ background: item.color }} />
                  <span>{item.label}</span>
                </div>
                <div className="alloc-bar-wrap">
                  <div className="alloc-bar-track">
                    {target !== undefined && (
                      <span className="alloc-target" style={{ left: `${Math.min(100, target)}%` }} />
                    )}
                    <div className="alloc-bar" style={{ width: `${Math.min(100, weight)}%`, background: item.color }} />
                  </div>
                  <div className="alloc-meta">
                    <span>当前 {weight.toFixed(1)}%</span>
                    {target !== undefined && <span>目标 {target}% · 偏差 {(weight - target >= 0 ? '+' : '') + (weight - target).toFixed(1)} pct</span>}
                  </div>
                </div>
                <div className="alloc-input">
                  <span>¥</span>
                  <input
                    value={draft[item.key] ?? ''}
                    onChange={(e) => change(item.key, e.target.value)}
                    inputMode="decimal"
                    aria-label={`${item.label} 市值`}
                  />
                </div>
                {target !== undefined ? (
                  <label className="alloc-pause" title="手动风险暂缓">
                    <input
                      type="checkbox"
                      checked={pauses[item.key as ExecutionAssetKey]}
                      onChange={(e) => {
                        const key = item.key as ExecutionAssetKey
                        setPauses((prev) => ({ ...prev, [key]: e.target.checked }))
                      }}
                    />
                    暂缓
                  </label>
                ) : <span />}
              </div>
            )
          })}
        </div>
        <div className="sum-row">
          <span>合计持仓市值</span>
          <strong>{money(total)}</strong>
        </div>
        <div className="sum-row">
          <span>本月可投资金</span>
          <div className="alloc-input">
            <span>¥</span>
            <input value={surplus} onChange={(e) => setSurplus(e.target.value)} inputMode="decimal" aria-label="本月可投资金" />
          </div>
        </div>
      </section>
      <FundAllocationPanel onPortfolioChanged={onPortfolioChanged} />
    </div>
  )
}

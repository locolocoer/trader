import { useEffect, useRef, useState, type JSX, type RefObject } from 'react'

export interface ChartPoint {
  label: string
  value: number
}

export interface ChartSeries {
  name: string
  color: string
  points: ChartPoint[]
}

interface LineChartProps {
  series: ChartSeries[]
  height?: number
  formatValue?: (value: number) => string
  showZero?: boolean
  reference?: { value: number; label?: string; color?: string }
}

function useWidth(): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(640)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = (): void => setWidth(Math.max(240, el.clientWidth))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

export function LineChart({ series, height = 230, formatValue = (v) => v.toFixed(2), showZero = false, reference }: LineChartProps): JSX.Element {
  const [ref, width] = useWidth()
  const all = series.flatMap((s) => s.points.map((p) => p.value)).filter((v) => Number.isFinite(v))
  if (!all.length) {
    return <div className="chart-empty" ref={ref}>暂无数据</div>
  }
  if (showZero) all.push(0)
  if (reference && Number.isFinite(reference.value)) all.push(reference.value)
  let min = Math.min(...all)
  let max = Math.max(...all)
  if (min === max) {
    min -= 1
    max += 1
  }
  const pad = (max - min) * 0.06
  min -= pad
  max += pad

  const padL = 58
  const padR = 16
  const padT = 14
  const padB = 26
  const innerW = Math.max(10, width - padL - padR)
  const innerH = Math.max(10, height - padT - padB)
  const maxLen = Math.max(...series.map((s) => s.points.length), 1)

  const x = (i: number, len: number): number => padL + (len <= 1 ? innerW / 2 : (i / (len - 1)) * innerW)
  const y = (v: number): number => padT + innerH - ((v - min) / (max - min)) * innerH

  const base = series.reduce<ChartPoint[]>((acc, s) => (s.points.length > acc.length ? s.points : acc), [])
  const tickCount = 5
  const yTicks = Array.from({ length: tickCount }, (_, i) => min + ((max - min) * i) / (tickCount - 1))
  const xTickEvery = Math.max(1, Math.ceil(maxLen / 6))

  return (
    <div className="chart-box" ref={ref} style={{ height }}>
      <svg width={width} height={height} role="img">
        {yTicks.map((tick, index) => (
          <g key={index}>
            <line x1={padL} x2={width - padR} y1={y(tick)} y2={y(tick)} className="chart-grid" />
            <text x={padL - 8} y={y(tick) + 3} textAnchor="end" className="chart-tick">{formatValue(tick)}</text>
          </g>
        ))}
        {base.map((point, index) => (index % xTickEvery === 0 ? (
          <text key={`${point.label}-${index}`} x={x(index, base.length)} y={height - 8} textAnchor="middle" className="chart-tick">{point.label}</text>
        ) : null))}
        {reference && Number.isFinite(reference.value) && (
          <g>
            <line x1={padL} x2={width - padR} y1={y(reference.value)} y2={y(reference.value)} stroke={reference.color ?? '#fbbf24'} strokeDasharray="5 4" strokeWidth={1.2} />
            {reference.label && (
              <text x={width - padR - 4} y={y(reference.value) - 5} textAnchor="end" className="chart-ref-label" fill={reference.color ?? '#fbbf24'}>{reference.label}</text>
            )}
          </g>
        )}
        {series.map((s) => {
          const pts = s.points.map((p, i) => `${x(i, s.points.length)},${y(p.value)}`).join(' ')
          return <polyline key={s.name} points={pts} fill="none" stroke={s.color} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />
        })}
      </svg>
    </div>
  )
}

export function Sparkline({ points, color = '#5eead4', height = 42 }: { points: number[]; color?: string; height?: number }): JSX.Element {
  const width = 120
  const valid = points.filter((v) => Number.isFinite(v))
  if (valid.length < 2) return <div className="sparkline-empty" style={{ height }} />
  const min = Math.min(...valid)
  const max = Math.max(...valid)
  const span = max - min || 1
  const coords = valid.map((v, i) => `${(i / (valid.length - 1)) * width},${height - 3 - ((v - min) / span) * (height - 6)}`).join(' ')
  return (
    <svg className="sparkline" width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      <polyline points={coords} fill="none" stroke={color} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

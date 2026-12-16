import { useEffect, useRef, useState, type JSX, type RefObject } from "react";

export interface ChartPoint {
  label: string;
  value: number;
}

export interface ChartSeries {
  name: string;
  color: string;
  points: ChartPoint[];
}

interface LineChartProps {
  series: ChartSeries[];
  height?: number;
  formatValue?: (value: number) => string;
  showZero?: boolean;
  reference?: { value: number; label?: string; color?: string };
}

function useWidth(): [RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = (): void => setWidth(Math.max(240, el.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

export function LineChart({ series, height = 250, formatValue = (value) => value.toFixed(2), showZero = false, reference }: LineChartProps): JSX.Element {
  const [ref, width] = useWidth();
  const all = series.flatMap((item) => item.points.map((point) => point.value)).filter((value) => Number.isFinite(value));
  if (!all.length) return <div className="chart-empty" ref={ref}>暂无数据</div>;
  if (showZero) all.push(0);
  if (reference && Number.isFinite(reference.value)) all.push(reference.value);
  let min = Math.min(...all);
  let max = Math.max(...all);
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const padding = (max - min) * 0.06;
  min -= padding;
  max += padding;

  const padL = 60;
  const padR = 18;
  const padT = 14;
  const padB = 28;
  const innerW = Math.max(10, width - padL - padR);
  const innerH = Math.max(10, height - padT - padB);
  const maxLen = Math.max(...series.map((item) => item.points.length), 1);
  const x = (index: number, length: number): number => padL + (length <= 1 ? innerW / 2 : (index / (length - 1)) * innerW);
  const y = (value: number): number => padT + innerH - ((value - min) / (max - min)) * innerH;
  const base = series.reduce<ChartPoint[]>((acc, item) => (item.points.length > acc.length ? item.points : acc), []);
  const yTicks = Array.from({ length: 5 }, (_, index) => min + ((max - min) * index) / 4);
  const labelEvery = Math.max(1, Math.ceil(maxLen / 6));

  return (
    <div className="chart-box" ref={ref} style={{ height }}>
      <svg width={width} height={height} role="img">
        {yTicks.map((tick, index) => (
          <g key={index}>
            <line x1={padL} x2={width - padR} y1={y(tick)} y2={y(tick)} className="chart-grid" />
            <text x={padL - 8} y={y(tick) + 3} textAnchor="end" className="chart-tick">{formatValue(tick)}</text>
          </g>
        ))}
        {base.map((point, index) => (index % labelEvery === 0 ? (
          <text key={`${point.label}-${index}`} x={x(index, base.length)} y={height - 8} textAnchor="middle" className="chart-tick">{point.label}</text>
        ) : null))}
        {reference && Number.isFinite(reference.value) && (
          <g>
            <line x1={padL} x2={width - padR} y1={y(reference.value)} y2={y(reference.value)} style={{ stroke: reference.color ?? "var(--chart-prev)" }} strokeDasharray="5 4" strokeWidth={1.2} />
            {reference.label && <text x={width - padR - 4} y={y(reference.value) - 5} textAnchor="end" className="chart-ref-label" style={{ fill: reference.color ?? "var(--chart-prev)" }}>{reference.label}</text>}
          </g>
        )}
        {series.map((item) => {
          const points = item.points.map((point, index) => `${x(index, item.points.length)},${y(point.value)}`).join(" ");
          return <polyline key={item.name} points={points} fill="none" style={{ stroke: item.color }} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" />;
        })}
      </svg>
    </div>
  );
}

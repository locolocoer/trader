import { useState, type JSX } from "react";
import type { FundPerformanceSeries } from "@trader/shared/contracts/fund";
import { LineChart, type ChartSeries } from "./LineChart";
import { formatPercent, formatSignedMoney, toneClass } from "../format";

export function PerformancePanel({ performance, title, subtitle, totalReturnRate, dailyProfit, dailyProfitNote, compact = false, showStats = true }: {
  performance: FundPerformanceSeries;
  title: string;
  subtitle?: string;
  totalReturnRate?: number;
  dailyProfit?: number | null;
  dailyProfitNote?: string;
  compact?: boolean;
  showStats?: boolean;
}): JSX.Element {
  const [metric, setMetric] = useState<"profit" | "return">("profit");
  const points = [...performance.points].sort((a, b) => a.date.localeCompare(b.date));
  const chartPoints = metric === "return" ? points.filter((point) => point.costReturn !== null) : points;
  const hasCurve = chartPoints.length >= 2;
  const long = points.length > 260;
  const series: ChartSeries[] = [{
    name: metric === "profit" ? "累计收益" : "累计收益率",
    color: "var(--chart-return)",
    points: chartPoints.map((point) => ({
      label: long ? point.date.slice(2, 7) : point.date.slice(5),
      value: metric === "profit" ? point.cumulativeProfit : point.costReturn ?? 0,
    })),
  }];
  const summary = performance.summary;
  const cumulativeReturnRate = totalReturnRate ?? points.at(-1)?.costReturn ?? summary.cumulativeReturn;
  const returnRateBasis = totalReturnRate !== undefined || points.at(-1)?.costReturn != null ? "按累计投入成本" : "时间加权";
  const formatValue = (value: number): string => {
    if (metric === "return") return `${(value * 100).toFixed(1)}%`;
    if (Math.abs(value) >= 10000) return `${(value / 10000).toFixed(1)}万`;
    return value.toFixed(0);
  };

  return (
    <section className={`panel performance-panel ${compact ? "is-compact" : ""}`}>
      <div className="performance-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <div className="segmented" role="group" aria-label="收益曲线类型">
          <button type="button" className={metric === "profit" ? "active" : ""} aria-pressed={metric === "profit"} onClick={() => setMetric("profit")}>收益额</button>
          <button type="button" className={metric === "return" ? "active" : ""} aria-pressed={metric === "return"} onClick={() => setMetric("return")}>收益率</button>
        </div>
      </div>

      {showStats && (
      <div className={`performance-stats ${dailyProfit !== undefined ? "has-daily" : ""}`}>
        {dailyProfit !== undefined && (
          <div className="stat-card">
            <span>当日总收益</span>
            <strong className={dailyProfit === null ? "" : toneClass(dailyProfit)}>{dailyProfit === null ? "—" : formatSignedMoney(dailyProfit)}</strong>
            <small>{dailyProfitNote ?? "账户日收益合计"}</small>
          </div>
        )}
        <div className="stat-card">
          <span>累计收益</span>
          <strong className={toneClass(summary.cumulativeProfit)}>{formatSignedMoney(summary.cumulativeProfit)}</strong>
          <small>金额</small>
        </div>
        <div className="stat-card">
          <span>累计收益率</span>
          <strong className={toneClass(cumulativeReturnRate)}>{formatPercent(cumulativeReturnRate)}</strong>
          <small>{returnRateBasis}</small>
        </div>
        <div className="stat-card">
          <span>年化收益率</span>
          <strong className={summary.annualizedReturn === null ? "" : toneClass(summary.annualizedReturn)}>{summary.annualizedReturn === null ? "—" : formatPercent(summary.annualizedReturn)}</strong>
          <small>时间加权</small>
        </div>
        <div className="stat-card">
          <span>数据截至</span>
          <strong>{points.length ? points[points.length - 1].date : "—"}</strong>
          <small>最新收益记录日</small>
        </div>
      </div>
      )}

      {hasCurve ? (
        <>
          <LineChart series={series} height={compact ? 220 : 270} formatValue={formatValue} reference={{ value: 0, color: "var(--chart-ref)" }} />
          <div className="performance-foot">
            <span>{points[0].date} 至 {points[points.length - 1].date}</span>
            <span>{points.length} 个账户日 · {metric === "profit" ? "收益额按累计收益金额" : "收益率按累计投入成本"}</span>
          </div>
        </>
      ) : (
            <div className="performance-empty">收益曲线需要至少两天的账户日记录；当前数据不足。</div>
      )}
    </section>
  );
}

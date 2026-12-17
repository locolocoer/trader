import { useEffect, useMemo, useState, type JSX } from "react";
import type { FundPerformanceSeries } from "@trader/shared/contracts/fund";
import { useAppNavigation, useTraderApi } from "../context";
import { useFundDashboard } from "../hooks";
import { formatPercent, formatSignedMoney, todayShanghai, toneClass } from "../format";
import { PageHeader } from "../shell";
import { PerformancePanel } from "../components/PerformancePanel";

const EMPTY_PERFORMANCE: FundPerformanceSeries = {
  points: [],
  summary: {
    elapsedDays: 0,
    cumulativeProfit: 0,
    cumulativeReturn: 0,
    annualizedReturn: null,
    targetStatus: "empty",
    latestDailyReturn: null,
  },
};

function readSelectedFund(): string {
  try { return window.localStorage.getItem("trader-selected-fund") ?? ""; } catch { return ""; }
}

export function PerformancePage(): JSX.Element {
  const api = useTraderApi();
  const navigate = useAppNavigation();
  const { data, loading, error, reload } = useFundDashboard(api);
  const [selectedCode, setSelectedCode] = useState(readSelectedFund);

  const fundRows = useMemo(() => {
    if (!data) return [];
    const performanceMap = data.fundPerformance ?? {};
    return data.funds
      .map((fund) => ({
        fund,
        performance: performanceMap[fund.code] ?? null,
        position: data.positions.find((position) => position.code === fund.code) ?? null,
      }))
      .sort((a, b) => {
        const aHas = (a.position?.totalBuyCost ?? 0) > 0;
        const bHas = (b.position?.totalBuyCost ?? 0) > 0;
        if (aHas && bHas) {
          const diff = (b.position?.totalReturn ?? 0) - (a.position?.totalReturn ?? 0);
          if (diff !== 0) return diff;
        }
        if (aHas !== bHas) return aHas ? -1 : 1;
        return a.fund.name.localeCompare(b.fund.name, "zh-CN");
      });
  }, [data]);

  useEffect(() => {
    if (!data) return;
    if (!fundRows.some((row) => row.fund.code === selectedCode)) {
      setSelectedCode(fundRows[0]?.fund.code ?? "");
    }
  }, [data, fundRows, selectedCode]);

  useEffect(() => {
    try {
      if (selectedCode) window.localStorage.setItem("trader-selected-fund", selectedCode);
    } catch { /* ignore */ }
  }, [selectedCode]);

  const header = (
    <PageHeader
      eyebrow="PERFORMANCE"
      title="收益分析"
      subtitle="查看全部基金的总收益和总收益曲线，也可以切换任意一只基金查看它自己的收益和曲线。"
    />
  );

  if (loading && !data) {
    return <div className="page">{header}<div className="panel loading-panel"><span className="spinner" aria-hidden="true" />正在计算收益…</div></div>;
  }
  if (error && !data) {
    return (
      <div className="page">
        {header}
        <div className="panel empty-panel"><div className="error-note">收益数据加载失败：{error}</div><button type="button" className="btn" onClick={() => void reload()}>重试</button></div>
      </div>
    );
  }
  if (!data) return <div className="page">{header}</div>;

  if (fundRows.length === 0) {
    return (
      <div className="page">
        {header}
        <div className="panel empty-panel">
          <div className="empty-icon">益</div>
          <h2>还没有基金账户</h2>
          <p>先添加基金、补记期初持仓或设置定投，之后这里会出现总收益曲线和各基金的收益曲线。</p>
          <button type="button" className="btn primary" onClick={() => navigate("allocation")}>去添加基金</button>
        </div>
      </div>
    );
  }

  const selectedRow = fundRows.find((row) => row.fund.code === selectedCode) ?? fundRows[0] ?? null;
  const today = todayShanghai();
  const latestPoints = fundRows
    .map((row) => row.performance?.points.at(-1) ?? null)
    .filter((point): point is NonNullable<typeof point> => point !== null);
  const latestDates = [...new Set(latestPoints.map((point) => point.date))].sort();
  const allLatestSameDate = latestDates.length === 1;
  const latestIsToday = allLatestSameDate && latestDates[0] === today;
  const dailyProfitValues = latestPoints.filter((point) => point.dailyProfit !== null);
  const totalDailyProfit = dailyProfitValues.length > 0
    ? dailyProfitValues.reduce((sum, point) => sum + (point.dailyProfit ?? 0), 0)
    : null;
  const partialProfitNote = latestPoints.some((point) => point.dailyProfit === null) ? " · 部分基金暂无收益额" : "";
  const dailyProfitLabel = latestIsToday ? "当日总收益" : "最新净值日收益";
  const dailyProfitNote = latestPoints.length === 0
    ? "暂无可用收益记录"
    : latestIsToday
      ? `净值日 ${today} · 已更新 ${latestPoints.length}/${fundRows.length} 只基金${partialProfitNote}`
      : allLatestSameDate
        ? `净值日 ${latestDates[0]} · 已更新 ${latestPoints.length}/${fundRows.length} 只基金${partialProfitNote}`
        : latestDates.length > 0
          ? `按各基金最新净值日合计 · ${latestDates[0]} 至 ${latestDates[latestDates.length - 1]}${partialProfitNote}`
          : "暂无可用收益记录";
  const selectFund = (code: string): void => {
    setSelectedCode(code);
    try { window.localStorage.setItem("trader-selected-fund", code); } catch { /* ignore */ }
  };

  return (
    <div className="page">
      {header}
      {error && <div className="notice-banner error" role="alert"><span>收益数据刷新失败：{error}</span></div>}

      <PerformancePanel
        performance={data.performance}
        title="总收益曲线"
        subtitle={`全部基金合并 · 截至 ${data.asOf}`}
        totalReturnRate={data.total.totalReturn}
        dailyProfit={totalDailyProfit}
        dailyProfitLabel={dailyProfitLabel}
        dailyProfitNote={dailyProfitNote}
      />

      <div className="performance-layout">
        <aside className="panel performance-funds" aria-label="各基金收益">
          <div className="performance-funds-head">
            <strong>各基金收益</strong>
            <span>{fundRows.length} 只 · 按累计收益率排序</span>
          </div>
          <div className="performance-funds-list">
            {fundRows.map((row) => {
              const active = selectedRow?.fund.code === row.fund.code;
              const position = row.position;
              const hasPosition = Boolean(position && position.totalBuyCost > 0);
              const latest = row.performance?.points.at(-1) ?? null;
              const rowDailyProfit = latest?.dailyProfit ?? null;
              const rowIsToday = latest?.date === today;
              return (
                <button
                  type="button"
                  key={row.fund.code}
                  className={`tree-fund ${active ? "is-active" : ""}`}
                  aria-current={active ? "true" : undefined}
                  onClick={() => selectFund(row.fund.code)}
                >
                  <span className="tree-fund-main">
                    <strong>{row.fund.name}</strong>
                    <small>{row.fund.code}</small>
                  </span>
                  <span className="tree-fund-value">
                    <strong className={hasPosition && position ? toneClass(position.totalReturn) : ""}>
                      {hasPosition && position ? formatPercent(position.totalReturn) : "—"}
                    </strong>
                    <small className={hasPosition && position ? toneClass(position.totalPnl) : ""}>
                      {hasPosition && position ? formatSignedMoney(position.totalPnl) : "暂无持仓"}
                    </small>
                    <small className={`tree-fund-today ${rowDailyProfit == null ? "" : toneClass(rowDailyProfit)}`}>
                      {!latest
                        ? "暂无收益"
                        : rowIsToday
                          ? `今日 ${rowDailyProfit == null ? "—" : formatSignedMoney(rowDailyProfit)}`
                          : `净值日 ${latest.date} ${rowDailyProfit == null ? "—" : formatSignedMoney(rowDailyProfit)}`}
                    </small>
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        <div className="performance-fund-detail">
          {selectedRow ? (
            <PerformancePanel
              performance={selectedRow.performance ?? EMPTY_PERFORMANCE}
              title={selectedRow.fund.name}
              subtitle={`${selectedRow.fund.code} · 单只基金累计收益曲线`}
              totalReturnRate={selectedRow.position?.totalReturn}
              compact
            />
          ) : <div className="panel empty-panel">从左侧选择一只基金查看收益曲线</div>}
        </div>
      </div>
    </div>
  );
}

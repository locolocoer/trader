import { useMemo, useState, type JSX } from "react";
import type { FundPerformanceSeries } from "@trader/shared/contracts/fund";
import {
  buildFundMonthContributions, buildMonthCalendar, summarizeProfitMonths, type MonthProfitSummary,
} from "@trader/shared/monthly";
import { formatShortDate, formatSignedMoney, toneClass } from "../format";

const WEEKDAYS = ["一", "二", "三", "四", "五", "六", "日"];

function monthLabel(month: string): string {
  const [year, monthNumber] = month.split("-");
  return `${year}年${Number(monthNumber)}月`;
}

function compactProfit(profit: number): string {
  if (!Number.isFinite(profit)) return "—";
  const sign = profit > 0 ? "+" : profit < 0 ? "−" : "";
  return `${sign}${Math.round(Math.abs(profit)).toLocaleString("zh-CN")}`;
}

function cellToneClass(hasData: boolean, profit: number | null): string {
  if (!hasData) return "is-empty";
  if (profit === null) return "is-unknown";
  if (profit > 0) return "is-gain";
  if (profit < 0) return "is-loss";
  return "is-flat";
}

export function MonthlyReviewPanel({ performance, fundPerformance, funds, showIntro = true }: {
  performance: FundPerformanceSeries;
  fundPerformance: Record<string, FundPerformanceSeries>;
  funds: readonly { code: string; name: string }[];
  showIntro?: boolean;
}): JSX.Element {
  const [selectedMonth, setSelectedMonth] = useState("");
  const months = useMemo(() => summarizeProfitMonths(performance.points), [performance.points]);
  const activeMonth = months.some((month) => month.month === selectedMonth)
    ? selectedMonth
    : months.at(-1)?.month ?? "";
  const activeIndex = months.findIndex((month) => month.month === activeMonth);
  const activeSummary: MonthProfitSummary = months[activeIndex] ?? {
    month: activeMonth, totalProfit: 0, dayCount: 0, bestDay: null, worstDay: null,
  };
  const calendar = useMemo(() => buildMonthCalendar(activeMonth, performance.points), [activeMonth, performance.points]);
  const contributions = useMemo(
    () => buildFundMonthContributions(fundPerformance, funds, activeMonth),
    [fundPerformance, funds, activeMonth],
  );
  const gainers = contributions.filter((item) => item.profit > 0).slice(0, 4);
  const laggards = contributions.filter((item) => item.profit < 0)
    .sort((left, right) => left.profit - right.profit)
    .slice(0, 3);
  const scoredMonths = months.filter((month) => month.dayCount > 0);
  const bestMonth = scoredMonths.reduce<MonthProfitSummary | null>(
    (best, month) => !best || month.totalProfit > best.totalProfit ? month : best,
    null,
  );
  const worstMonth = scoredMonths.reduce<MonthProfitSummary | null>(
    (worst, month) => !worst || month.totalProfit < worst.totalProfit ? month : worst,
    null,
  );
  const olderMonth = months.at(activeIndex - 1)?.month;
  const newerMonth = months.at(activeIndex + 1)?.month;
  const coverageStart = performance.points[0]?.date;
  const coverageEnd = performance.points.at(-1)?.date;

  const header = (
    <div className={`panel-head monthly-review-head ${showIntro ? "" : "is-toolbar"}`}>
      {showIntro ? (
        <div>
          <h3 id="monthly-review-title">月度收益与收益日历</h3>
          <span className="muted">按账户日汇总正式净值，不含盘中预估</span>
        </div>
      ) : <span className="muted">按账户日汇总正式净值，不含盘中预估</span>}
      {months.length > 0 && (
        <div className="month-nav" role="group" aria-label="切换查看月份">
          <button
            type="button"
            className="icon-button"
            aria-label="上一月"
            disabled={!olderMonth}
            onClick={() => { if (olderMonth) setSelectedMonth(olderMonth); }}
          >
            ‹
          </button>
          <select aria-label="查看月份" value={activeMonth} onChange={(event) => setSelectedMonth(event.target.value)}>
            {[...months].reverse().map((month) => (
              <option key={month.month} value={month.month}>{monthLabel(month.month)} · {formatSignedMoney(month.totalProfit)}</option>
            ))}
          </select>
          <button
            type="button"
            className="icon-button"
            aria-label="下一月"
            disabled={!newerMonth}
            onClick={() => { if (newerMonth) setSelectedMonth(newerMonth); }}
          >
            ›
          </button>
        </div>
      )}
    </div>
  );

  if (months.length === 0) {
    return (
      <section className="panel monthly-review" aria-labelledby={showIntro ? "monthly-review-title" : undefined} aria-label={showIntro ? undefined : "月度收益与收益日历"}>
        {header}
        <div className="inline-empty">
          <strong>还没有可复盘的月度收益</strong>
          <span>首批正式净值更新后，这里会按账户日汇总月度收益和日历。</span>
        </div>
      </section>
    );
  }

  return (
    <section className="panel monthly-review" aria-labelledby={showIntro ? "monthly-review-title" : undefined} aria-label={showIntro ? undefined : "月度收益与收益日历"}>
      {header}

      <div className="monthly-summary">
        <div className="monthly-stat">
          <span>本月收益</span>
          <strong className={toneClass(activeSummary.totalProfit)}>{formatSignedMoney(activeSummary.totalProfit)}</strong>
          <small>{monthLabel(activeMonth)} · {activeSummary.dayCount} 个收益日</small>
        </div>
        <div className="monthly-stat">
          <span>最佳月份</span>
          <strong className={bestMonth ? toneClass(bestMonth.totalProfit) : ""}>{bestMonth ? formatSignedMoney(bestMonth.totalProfit) : "—"}</strong>
          <small>{bestMonth ? monthLabel(bestMonth.month) : "暂无正式收益记录"}</small>
        </div>
        <div className="monthly-stat">
          <span>最差月份</span>
          <strong className={worstMonth ? toneClass(worstMonth.totalProfit) : ""}>{worstMonth ? formatSignedMoney(worstMonth.totalProfit) : "—"}</strong>
          <small>{worstMonth ? monthLabel(worstMonth.month) : "暂无正式收益记录"}</small>
        </div>
      </div>

      <div className="monthly-body">
        <div className="monthly-calendar-wrap">
          <div className="calendar-weekdays" aria-hidden="true">
            {WEEKDAYS.map((weekday) => <span key={weekday}>{weekday}</span>)}
          </div>
          <div className="calendar-grid" role="group" aria-label={`${monthLabel(activeMonth)}收益日历`}>
            {calendar.map((cell, index) => cell ? (
              <div
                key={cell.date}
                className={`calendar-cell ${cellToneClass(cell.hasData, cell.dailyProfit)}`}
                title={cell.dailyProfit === null
                  ? `${cell.date} ${cell.hasData ? "暂无收益额" : "无账户日记录"}`
                  : `${cell.date} ${formatSignedMoney(cell.dailyProfit)}`}
              >
                <span className="calendar-day">{cell.day}</span>
                {cell.dailyProfit === null
                  ? cell.hasData ? <span className="calendar-dash">—</span> : null
                  : <strong className="calendar-profit">{compactProfit(cell.dailyProfit)}</strong>}
              </div>
            ) : <div key={`blank-${index}`} className="calendar-cell is-blank" aria-hidden="true" />)}
          </div>
          <div className="calendar-foot">
            {activeSummary.bestDay && (
              <span>最佳单日 {formatShortDate(activeSummary.bestDay.date)} <strong className={toneClass(activeSummary.bestDay.profit)}>{formatSignedMoney(activeSummary.bestDay.profit)}</strong></span>
            )}
            {activeSummary.worstDay && (
              <span>最差单日 {formatShortDate(activeSummary.worstDay.date)} <strong className={toneClass(activeSummary.worstDay.profit)}>{formatSignedMoney(activeSummary.worstDay.profit)}</strong></span>
            )}
            {activeSummary.dayCount === 0 && <span>本月暂无收益额记录</span>}
          </div>
        </div>

        <aside className="monthly-side" aria-label="本月基金贡献">
          <div className="monthly-section-head">
            <h4>基金贡献</h4>
            <span>{contributions.length} 只基金 · 按收益额拆分</span>
          </div>
          {contributions.length === 0 ? (
            <p className="monthly-empty-copy">本月暂无基金收益明细。</p>
          ) : (
            <>
              {gainers.length > 0 && (
                <div className="contribution-block">
                  <span className="contribution-caption">主要贡献</span>
                  {gainers.map((item) => (
                    <div className="contribution-row" key={item.code}>
                      <span className="contribution-name" title={`${item.name} · ${item.code}`}>{item.name}</span>
                      <strong className={toneClass(item.profit)}>{formatSignedMoney(item.profit)}</strong>
                    </div>
                  ))}
                </div>
              )}
              {laggards.length > 0 && (
                <div className="contribution-block">
                  <span className="contribution-caption">主要拖累</span>
                  {laggards.map((item) => (
                    <div className="contribution-row" key={item.code}>
                      <span className="contribution-name" title={`${item.name} · ${item.code}`}>{item.name}</span>
                      <strong className={toneClass(item.profit)}>{formatSignedMoney(item.profit)}</strong>
                    </div>
                  ))}
                </div>
              )}
              {gainers.length === 0 && laggards.length === 0 && <p className="monthly-empty-copy">本月基金贡献均为 0。</p>}
            </>
          )}
        </aside>
      </div>

      <div className="monthly-foot">
        <span>按账户日统计，仅正式净值；预估不会进入月度收益。</span>
        {coverageStart && coverageEnd && <span>收益记录覆盖 {coverageStart} 至 {coverageEnd}</span>}
      </div>
    </section>
  );
}

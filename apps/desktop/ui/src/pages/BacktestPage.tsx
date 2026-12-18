import { useEffect, useMemo, useState, type FormEvent, type JSX } from "react";
import type { FundBacktestFundOption, FundBacktestInput, FundBacktestResult } from "@trader/shared/contracts/backtest";
import { useAppNavigation, useTraderApi } from "../context";
import { PageHeader } from "../shell";
import { LineChart, type ChartSeries } from "../components/LineChart";
import { formatMoney, formatNumber, formatPercent, formatSignedMoney, toneClass } from "../format";

type BacktestFrequency = FundBacktestInput["frequency"];

const FREQUENCY_LABELS: Record<BacktestFrequency, string> = {
  daily: "每日",
  weekly: "每周",
  monthly: "每月",
};

const WEEKDAY_LABELS: Record<number, string> = {
  1: "周一",
  2: "周二",
  3: "周三",
  4: "周四",
  5: "周五",
  6: "周六",
  7: "周日",
};

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

function defaultStartDate(fund: FundBacktestFundOption): string {
  const end = new Date(`${fund.navEnd}T00:00:00Z`);
  end.setUTCFullYear(end.getUTCFullYear() - 5);
  const fiveYearsAgo = end.toISOString().slice(0, 10);
  return fiveYearsAgo < fund.navStart ? fund.navStart : fiveYearsAgo;
}

function scheduleLabel(result: FundBacktestResult): string {
  if (result.frequency === "daily") return "每日";
  if (result.frequency === "weekly") return result.weekday ? `每周${WEEKDAY_LABELS[result.weekday] ?? ""}` : "每周";
  return result.dayOfMonth ? `每月 ${result.dayOfMonth} 日` : "每月";
}

function basisLabel(result: FundBacktestResult): string {
  return result.navBasis === "cumulative" ? "累计净值（含分红）" : "单位净值";
}

function formatChartValue(value: number): string {
  if (Math.abs(value) >= 10000) return `${(value / 10000).toFixed(1)}万`;
  return value.toFixed(0);
}

function BacktestResultView({ result }: { result: FundBacktestResult }): JSX.Element {
  const series = useMemo<ChartSeries[]>(() => [
    {
      name: "定投市值",
      color: "var(--chart-price)",
      points: result.curve.map((point) => ({ label: point.date.slice(2, 7), value: point.marketValue })),
    },
    {
      name: "累计投入",
      color: "var(--chart-ma20)",
      points: result.curve.map((point) => ({ label: point.date.slice(2, 7), value: point.invested })),
    },
  ], [result]);
  const drawdownNote = result.maxDrawdown > 0 && result.maxDrawdownPeakDate && result.maxDrawdownTroughDate
    ? `${result.maxDrawdownPeakDate} → ${result.maxDrawdownTroughDate}`
    : "区间内无回撤";
  const basisShort = result.navBasis === "cumulative" ? "累计净值" : "单位净值";

  return (
    <>
      <section className="panel backtest-result-panel">
        <div className="backtest-result-head">
          <div>
            <h2>{result.fundName}</h2>
            <p>{result.fundCode} · {result.startDate} 至 {result.endDate} · {scheduleLabel(result)} · 每期 {formatMoney(result.amount)}</p>
          </div>
          <span className="tag">{basisLabel(result)}</span>
        </div>
        <div className="backtest-metrics">
          <div className="metric-card">
            <span>总投入</span>
            <strong>{formatMoney(result.totalInvested)}</strong>
            <small>共 {result.executionCount} 期</small>
          </div>
          <div className="metric-card">
            <span>期末市值</span>
            <strong>{formatMoney(result.endingValue)}</strong>
            <small>截至 {result.endingNavDate} · {basisShort} {formatNumber(result.endingNav, 4)}</small>
          </div>
          <div className="metric-card">
            <span>收益</span>
            <strong className={toneClass(result.profit)}>{formatSignedMoney(result.profit)}</strong>
            <small>收益率 {formatPercent(result.returnRate)}</small>
          </div>
          <div className="metric-card">
            <span>年化收益率（XIRR）</span>
            <strong className={result.annualizedReturn === null ? "" : toneClass(result.annualizedReturn)}>
              {result.annualizedReturn === null ? "—" : formatPercent(result.annualizedReturn)}
            </strong>
            <small>金额加权</small>
          </div>
          <div className="metric-card">
            <span>最大回撤</span>
            <strong className={result.maxDrawdown > 0 ? "is-negative" : ""}>
              {result.maxDrawdown > 0 ? formatPercent(-result.maxDrawdown) : "0.00%"}
            </strong>
            <small>{drawdownNote}</small>
          </div>
          <div className="metric-card">
            <span>期末份额</span>
            <strong>{formatNumber(result.endingShares, 4)}</strong>
            <small>{result.navBasis === "cumulative" ? "按累计净值折算" : "按单位净值"}</small>
          </div>
        </div>
      </section>

      <section className="panel backtest-chart-panel">
        <div className="panel-head">
          <div>
            <h3>定投收益曲线</h3>
            <p className="muted">定投市值与累计投入 · 截至 {result.endingNavDate}</p>
          </div>
          <div className="chart-legend">
            <span><i style={{ background: "var(--chart-price)" }} />定投市值</span>
            <span><i style={{ background: "var(--chart-ma20)" }} />累计投入</span>
          </div>
        </div>
        <LineChart series={series} height={340} formatValue={formatChartValue} />
        <div className="performance-foot">
          <span>{result.firstPurchaseDate} 至 {result.endingNavDate}</span>
          <span>{result.curve.length} 个净值日 · {basisLabel(result)}</span>
        </div>
      </section>

      {result.navBasis === "unit" && (
        <div className="notice-panel">
          <strong>净值口径提示</strong>
          <span>该基金缺少完整累计净值，本次按单位净值口径模拟。</span>
        </div>
      )}

      <div className="backtest-note">
        <strong>回测口径</strong>
        <span>
          按{basisLabel(result)}模拟；定投在计划日后的第一个可用净值日买入；期末份额和市值按同一净值口径折算，
          {result.navBasis === "cumulative" ? "累计净值口径的份额不等同于基金登记份额。" : "单位净值口径不代表分红再投资。"}
          未计申购费、赎回费和税费；最大回撤按首次买入至期末的净值序列计算，年化收益率按金额加权 XIRR 计算。历史回测不代表未来表现。
        </span>
      </div>
    </>
  );
}

export function BacktestPage(): JSX.Element {
  const api = useTraderApi();
  const navigate = useAppNavigation();
  const [funds, setFunds] = useState<FundBacktestFundOption[]>([]);
  const [loadingFunds, setLoadingFunds] = useState(true);
  const [fundsError, setFundsError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [fundCode, setFundCode] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [frequency, setFrequency] = useState<BacktestFrequency>("monthly");
  const [amount, setAmount] = useState("1000");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<FundBacktestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedFund = useMemo(() => funds.find((fund) => fund.code === fundCode) ?? null, [funds, fundCode]);

  useEffect(() => {
    let cancelled = false;
    setLoadingFunds(true);
    setFundsError(null);
    void api.getBacktestFunds()
      .then((list) => {
        if (cancelled) return;
        setFunds(list);
        setResult(null);
        setError(null);
        if (!list.length) {
          setFundCode("");
          setStartDate("");
          setEndDate("");
          return;
        }
        const remembered = readStored("trader-backtest-fund") ?? readStored("trader-selected-fund");
        const initial = list.find((fund) => fund.code === remembered) ?? list[0];
        setFundCode(initial.code);
        setStartDate(defaultStartDate(initial));
        setEndDate(initial.navEnd);
      })
      .catch((reason: unknown) => {
        if (!cancelled) setFundsError(reason instanceof Error ? reason.message : String(reason));
      })
      .finally(() => {
        if (!cancelled) setLoadingFunds(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, reloadToken]);

  const clearResult = (): void => {
    setResult(null);
    setError(null);
  };

  const handleFundChange = (nextCode: string): void => {
    const next = funds.find((fund) => fund.code === nextCode);
    setFundCode(nextCode);
    if (next) {
      setStartDate(defaultStartDate(next));
      setEndDate(next.navEnd);
    }
    writeStored("trader-backtest-fund", nextCode);
    clearResult();
  };

  const amountValue = Number(amount);
  const datesValid = Boolean(selectedFund && startDate && endDate
    && startDate <= endDate
    && startDate >= selectedFund.navStart
    && endDate <= selectedFund.navEnd);
  const canRun = Boolean(selectedFund && datesValid && Number.isFinite(amountValue) && amountValue >= 0.01 && !running);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!selectedFund || !canRun) return;
    setRunning(true);
    setResult(null);
    setError(null);
    try {
      const nextResult = await api.runFundBacktest({
        fundCode: selectedFund.code,
        startDate,
        endDate,
        frequency,
        amount: amountValue,
      });
      setResult(nextResult);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="page backtest-page">
      <PageHeader
        eyebrow="BACKTEST"
        title="定投回测"
        subtitle="用已保存的历史净值模拟单只基金的定投，不产生真实交易；优先按累计净值（含分红）计算。"
      />

      {loadingFunds ? (
        <section className="panel loading-panel"><span className="spinner" />正在读取基金历史净值…</section>
      ) : fundsError ? (
        <section className="panel empty-panel">
          <div className="empty-icon">!</div>
          <h2>无法加载基金</h2>
          <p>{fundsError}</p>
          <button type="button" className="btn" onClick={() => setReloadToken((value) => value + 1)}>重试</button>
        </section>
      ) : !funds.length ? (
        <section className="panel empty-panel">
          <div className="empty-icon">测</div>
          <h2>还没有已添加的基金</h2>
          <p>先在资产配置里添加基金并保存历史净值，再回来做定投回测。</p>
          <button type="button" className="btn primary" onClick={() => navigate("allocation")}>去资产配置</button>
        </section>
      ) : (
        <>
          <section className="panel backtest-panel">
            <div className="panel-head">
              <div>
                <h3>回测参数</h3>
                <p className="muted">从已添加基金中选择一只。每周/每月按开始日期的星期/日期对齐，遇到非净值日顺延到下一个可用净值日。</p>
              </div>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="backtest-controls">
                <div className="field backtest-fund-field">
                  <label htmlFor="backtest-fund">基金</label>
                  <select id="backtest-fund" value={fundCode} disabled={running} onChange={(event) => handleFundChange(event.target.value)}>
                    {funds.map((fund) => (
                      <option key={fund.code} value={fund.code}>{fund.name}（{fund.code}）</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="backtest-start">开始日期</label>
                  <input
                    id="backtest-start"
                    type="date"
                    min={selectedFund?.navStart}
                    max={endDate || selectedFund?.navEnd}
                    value={startDate}
                    disabled={running}
                    onChange={(event) => {
                      setStartDate(event.target.value);
                      clearResult();
                    }}
                  />
                </div>
                <div className="field">
                  <label htmlFor="backtest-end">结束日期</label>
                  <input
                    id="backtest-end"
                    type="date"
                    min={startDate || selectedFund?.navStart}
                    max={selectedFund?.navEnd}
                    value={endDate}
                    disabled={running}
                    onChange={(event) => {
                      setEndDate(event.target.value);
                      clearResult();
                    }}
                  />
                </div>
                <div className="field">
                  <label htmlFor="backtest-frequency">频率</label>
                  <select
                    id="backtest-frequency"
                    value={frequency}
                    disabled={running}
                    onChange={(event) => {
                      setFrequency(event.target.value as BacktestFrequency);
                      clearResult();
                    }}
                  >
                    <option value="daily">{FREQUENCY_LABELS.daily}</option>
                    <option value="weekly">{FREQUENCY_LABELS.weekly}</option>
                    <option value="monthly">{FREQUENCY_LABELS.monthly}</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="backtest-amount">每期金额</label>
                  <input
                    id="backtest-amount"
                    type="number"
                    inputMode="decimal"
                    min="0.01"
                    step="any"
                    value={amount}
                    disabled={running}
                    onChange={(event) => {
                      setAmount(event.target.value);
                      clearResult();
                    }}
                  />
                </div>
              </div>
              <div className="backtest-actions">
                {selectedFund && (
                  <div className="backtest-meta">
                    <span>{selectedFund.category} · {selectedFund.assetClassLabel}</span>
                    <span>可用净值 {selectedFund.navStart} 至 {selectedFund.navEnd} · {selectedFund.navCount} 个净值日</span>
                  </div>
                )}
                <button type="submit" className="btn primary" disabled={!canRun}>
                  {running ? "回测中…" : "开始回测"}
                </button>
              </div>
            </form>
          </section>

          {error && (
            <div className="notice-banner error"><span>{error}</span></div>
          )}

          {running ? (
            <section className="panel loading-panel"><span className="spinner" />正在回测…</section>
          ) : result ? (
            <BacktestResultView result={result} />
          ) : !error ? (
            <section className="panel empty-panel">
              <div className="empty-icon">测</div>
              <h2>开始一次定投回测</h2>
              <p>选择基金、起止日期、定投频率和每期金额后点击「开始回测」。回测只读取历史净值，不会创建计划或交易。</p>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

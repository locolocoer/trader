import { useEffect, useMemo, useState, type JSX } from "react";
import type {
  IntradayPayload, MarketHistory, MarketHistoryAsset, MarketIntradayAsset, MarketQuote, MarketQuotes,
} from "@trader/shared/contracts/market";
import { calculateIndicators, explainIndicators } from "@trader/shared/indicators";
import { useTraderApi } from "../context";
import { LineChart, type ChartPoint, type ChartSeries } from "../components/LineChart";
import { formatDateTime, formatNumber, formatPercentPoints } from "../format";
import { PageHeader } from "../shell";

const ASSETS: { key: MarketHistoryAsset; label: string; short: string; intraday: boolean }[] = [
  { key: "csi300", label: "沪深300", short: "沪深300", intraday: true },
  { key: "nasdaq", label: "纳指100", short: "QQQ", intraday: true },
  { key: "sp500", label: "标普500", short: "SPY", intraday: true },
  { key: "dividend", label: "标普红利低波50", short: "红利低波", intraday: true },
  { key: "vix", label: "标普500波动率", short: "VIX", intraday: false },
  { key: "vxn", label: "纳指100波动率", short: "VXN", intraday: false },
];

const RANGES: { key: string; label: string; days: number }[] = [
  { key: "1m", label: "1个月", days: 22 },
  { key: "3m", label: "3个月", days: 66 },
  { key: "1y", label: "1年", days: 250 },
  { key: "3y", label: "3年", days: 750 },
  { key: "5y", label: "5年", days: 1250 },
  { key: "10y", label: "10年", days: 2500 },
  { key: "all", label: "全部", days: Number.MAX_SAFE_INTEGER },
];

const COLORS = { price: "var(--chart-price)", ma20: "var(--chart-ma20)", ma50: "var(--chart-ma50)" };

type IntradayTick = { position: number; label: string };

const INTRADAY_TICKS: Record<"cn" | "us", IntradayTick[]> = {
  cn: [
    { position: 0, label: "09:30" },
    { position: 0.25, label: "10:30" },
    { position: 0.5, label: "11:30/13:00" },
    { position: 0.75, label: "14:00" },
    { position: 1, label: "15:00" },
  ],
  us: [
    { position: 0, label: "09:30" },
    { position: 90 / 390, label: "11:00" },
    { position: 180 / 390, label: "12:30" },
    { position: 270 / 390, label: "14:00" },
    { position: 360 / 390, label: "15:30" },
    { position: 1, label: "16:00" },
  ],
};

const intradayFormatters = new Map<string, Intl.DateTimeFormat>();

function isUsIntradayAsset(asset: MarketHistoryAsset): boolean {
  return asset === "nasdaq" || asset === "sp500";
}

function zonedMinutes(date: string, timeZone: string): number | null {
  const timestamp = new Date(date).getTime();
  if (!Number.isFinite(timestamp)) return null;
  let formatter = intradayFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    intradayFormatters.set(timeZone, formatter);
  }
  const parts = formatter.formatToParts(new Date(timestamp));
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const minute = Number(parts.find((part) => part.type === "minute")?.value);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  return hour * 60 + minute;
}

function intradayPosition(asset: MarketHistoryAsset, date: string): number | null {
  if (isUsIntradayAsset(asset)) {
    const minutes = zonedMinutes(date, "America/New_York");
    if (minutes === null) return null;
    const offset = minutes - 570;
    return offset >= 0 && offset <= 390 ? offset / 390 : null;
  }
  const minutes = zonedMinutes(date, "Asia/Shanghai");
  if (minutes === null) return null;
  if (minutes >= 570 && minutes <= 690) return (minutes - 570) / 240;
  if (minutes >= 780 && minutes <= 900) return (120 + minutes - 780) / 240;
  return null;
}

function intradayTicks(asset: MarketHistoryAsset): IntradayTick[] {
  return isUsIntradayAsset(asset) ? INTRADAY_TICKS.us : INTRADAY_TICKS.cn;
}

function intradayWindowLabel(asset: MarketHistoryAsset): string {
  return isUsIntradayAsset(asset) ? "09:30–16:00 ET" : "09:30–11:30 / 13:00–15:00";
}

const QUOTE_ASSETS: Partial<Record<string, MarketHistoryAsset>> = {
  csi300: "csi300",
  nasdaq: "nasdaq",
  sp500: "sp500",
  dividend: "dividend",
};

function chartLabel(date: string, long: boolean): string {
  if (date.includes(" ")) return date.slice(-5);
  if (date.includes("T")) return date.slice(11, 16);
  return long ? date.slice(0, 7) : date.slice(5).replace("-", "/");
}

export function MarketPage(): JSX.Element {
  const api = useTraderApi();
  const [quotes, setQuotes] = useState<MarketQuotes | null>(null);
  const [quotesError, setQuotesError] = useState("");
  const [asset, setAsset] = useState<MarketHistoryAsset>("nasdaq");
  const [mode, setMode] = useState<"daily" | "intraday">("daily");
  const [rangeKey, setRangeKey] = useState("1y");
  const [showMa, setShowMa] = useState(true);
  const [history, setHistory] = useState<MarketHistory | null>(null);
  const [intraday, setIntraday] = useState<IntradayPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const assetMeta = ASSETS.find((item) => item.key === asset) ?? ASSETS[0];
  const range = RANGES.find((item) => item.key === rangeKey) ?? RANGES[2];
  const canIntraday = assetMeta.intraday;

  useEffect(() => {
    let active = true;
    const loadQuotes = async (): Promise<void> => {
      try {
        const data = await api.getMarketQuotes();
        if (active) {
          setQuotes(data);
          setQuotesError("");
        }
      } catch (cause) {
        if (active) setQuotesError(cause instanceof Error ? cause.message : String(cause));
      }
    };
    void loadQuotes();
    const timer = window.setInterval(() => { void loadQuotes(); }, 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [api]);

  useEffect(() => {
    if (mode === "intraday" && !canIntraday) setMode("daily");
  }, [canIntraday, mode]);

  useEffect(() => {
    setHistory(null);
    setIntraday(null);
    setError("");
  }, [asset, mode]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    const load = async (): Promise<void> => {
      try {
        if (mode === "intraday") {
          const data = await api.getMarketIntraday(asset as MarketIntradayAsset);
          if (active) {
            setIntraday(data);
            setHistory(null);
          }
        } else {
          const data = await api.getMarketHistory(asset);
          if (active) {
            setHistory(data);
            setIntraday(null);
          }
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : String(cause));
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    if (mode !== "intraday") return () => { active = false; };
    const timer = window.setInterval(() => { void load(); }, 15_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [api, asset, mode]);

  const indicators = useMemo(() => (history ? calculateIndicators(history.history) : []), [history]);
  const explanation = useMemo(() => explainIndicators(indicators), [indicators]);

  const chartSeries = useMemo<ChartSeries[]>(() => {
    if (mode === "intraday" && intraday) {
      const points: ChartPoint[] = [];
      for (const point of intraday.intraday) {
        const position = intradayPosition(asset, point.date);
        if (position === null) continue;
        points.push({ label: chartLabel(point.date, false), value: point.value, position });
      }
      return [{
        name: "price",
        color: COLORS.price,
        points,
      }];
    }
    if (!history) return [];
    const start = Math.max(0, indicators.length - range.days);
    const sliced = indicators.slice(start);
    const long = sliced.length > 400;
    const series: ChartSeries[] = [{
      name: "price",
      color: COLORS.price,
      points: sliced.map((point) => ({ label: chartLabel(point.date, long), value: point.value })),
    }];
    if (showMa) {
      series.push(
        { name: "ma20", color: COLORS.ma20, points: sliced.filter((point) => point.ma20 !== null).map((point) => ({ label: chartLabel(point.date, long), value: point.ma20 as number })) },
        { name: "ma50", color: COLORS.ma50, points: sliced.filter((point) => point.ma50 !== null).map((point) => ({ label: chartLabel(point.date, long), value: point.ma50 as number })) },
      );
    }
    return series;
  }, [asset, history, indicators, intraday, mode, range.days, showMa]);

  const latest = history?.history.at(-1);
  const latestIndicator = indicators.at(-1);
  const intradayLast = intraday?.intraday.at(-1);
  const price = mode === "intraday" ? intraday?.price ?? 0 : history?.price ?? 0;
  const changePercent = mode === "intraday" ? intraday?.changePercent ?? 0 : history?.changePercent ?? 0;
  const quoteList = quotes
    ? Object.entries(quotes.quotes).filter((entry): entry is [string, MarketQuote] => Boolean(entry[1]))
    : [];

  const header = (
    <PageHeader
      eyebrow="MARKET"
      title="行情走势"
      subtitle="指数、ETF 与波动率走势；日内行情和日线历史只用于观察，不构成交易建议。"
      actions={<button type="button" className="btn" onClick={() => {
        void (mode === "intraday" ? api.getMarketIntraday(asset as MarketIntradayAsset) : api.getMarketHistory(asset))
          .then((data) => {
            if (mode === "intraday") setIntraday(data as IntradayPayload);
            else setHistory(data as MarketHistory);
          })
          .catch((cause) => setError(cause instanceof Error ? cause.message : String(cause)));
      }}>手动刷新</button>}
    />
  );

  return (
    <div className="page">
      {header}
      {quotesError && <div className="error-note">部分行情获取失败：{quotesError}</div>}
      {quotes && (
        <div className="quote-grid">
          {quoteList
            .filter(([, quote]) => Number.isFinite(quote.price))
            .map(([key, quote]) => {
              const chartAsset = QUOTE_ASSETS[key];
              const content = (
                <>
                  <span>{quote.label}</span>
                  <strong>{quote.price.toFixed(2)}</strong>
                  <small className={quote.changePercent > 0 ? "is-positive" : quote.changePercent < 0 ? "is-negative" : ""}>{formatPercentPoints(quote.changePercent)}</small>
                  <em className="quote-source">{quote.stale ? "缓存" : "实时"} · {quote.source}{chartAsset ? "" : " · 仅行情"}</em>
                </>
              );
              return chartAsset ? (
                <button
                  type="button"
                  key={key}
                  className={`quote-card is-clickable ${asset === chartAsset ? "is-active" : ""}`}
                  aria-pressed={asset === chartAsset}
                  title={`查看${quote.label}走势`}
                  onClick={() => setAsset(chartAsset)}
                >
                  {content}
                </button>
              ) : (
                <div className="quote-card is-static" key={key}>{content}</div>
              );
            })}
        </div>
      )}

      <section className="panel market-panel" aria-busy={loading}>
        <div className="market-toolbar">
          <div className="asset-tabs" role="tablist" aria-label="行情标的">
            {ASSETS.map((item) => (
              <button key={item.key} type="button" role="tab" aria-selected={item.key === asset} className={item.key === asset ? "active" : ""} onClick={() => setAsset(item.key)}>
                {item.short}
              </button>
            ))}
          </div>
          <div className="market-controls">
            <div className="segmented">
              <button type="button" className={mode === "daily" ? "active" : ""} onClick={() => setMode("daily")}>日线</button>
              <button type="button" className={mode === "intraday" ? "active" : ""} disabled={!canIntraday} onClick={() => { if (canIntraday) setMode("intraday"); }}>日内</button>
            </div>
            {mode === "daily" ? (
              <select value={rangeKey} aria-label="时间范围" onChange={(event) => setRangeKey(event.target.value)}>
                {RANGES.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
              </select>
            ) : <span className="market-live">每 15 秒刷新</span>}
            {mode === "daily" && (
              <label className="check compact"><input type="checkbox" role="switch" checked={showMa} onChange={(event) => setShowMa(event.target.checked)} />均线</label>
            )}
          </div>
        </div>

        <div className="market-title">
          <div>
            <h2>{assetMeta.label}</h2>
            <span>{mode === "intraday" ? `日内分时 · ${intradayWindowLabel(asset)}` : "日线历史"}{mode === "daily" && history ? ` · ${history.symbol} · ${history.source}` : ""}</span>
          </div>
          <div className="market-price">
            <strong>{price.toFixed(2)}</strong>
            <span className={changePercent > 0 ? "is-positive" : changePercent < 0 ? "is-negative" : ""}>{formatPercentPoints(changePercent)}</span>
          </div>
        </div>

        {loading && !history && !intraday ? <div className="chart-loading">正在加载行情…</div> : null}
        {error && <div className="error-note">{error}</div>}
        {mode === "daily" && history ? (
          <>
            <div className="market-metrics">
              <div><span>最新</span><strong>{formatNumber(history.price, 2)}</strong><small>{history.quoteTime}</small></div>
              <div><span>近一年</span><strong className={history.return1y > 0 ? "is-positive" : history.return1y < 0 ? "is-negative" : ""}>{formatPercentPoints(history.return1y)}</strong><small>涨跌幅</small></div>
              <div><span>回撤</span><strong>{formatPercentPoints(history.drawdown)}</strong><small>从阶段高点</small></div>
              <div><span>年线偏离</span><strong>{formatPercentPoints(history.ma200Deviation)}</strong><small>相对 200 日均线</small></div>
              <div><span>近一年区间</span><strong>{history.yearLow.toFixed(2)} – {history.yearHigh.toFixed(2)}</strong><small>低 / 高</small></div>
            </div>
            <div className="chart-legend">
              <span><i style={{ background: COLORS.price }} />价格</span>
              {showMa && <span><i style={{ background: COLORS.ma20 }} />MA20</span>}
              {showMa && <span><i style={{ background: COLORS.ma50 }} />MA50（按完整历史计算）</span>}
            </div>
            <LineChart series={chartSeries} height={320} formatValue={(value) => value >= 1000 ? value.toFixed(0) : value.toFixed(2)} />
            <div className="indicator-strip">
              <span>MA20 {formatNumber(latestIndicator?.ma20 ?? NaN, 2)}</span>
              <span>MA50 {formatNumber(latestIndicator?.ma50 ?? NaN, 2)}</span>
              <span>MA200 {formatNumber(latestIndicator?.ma200 ?? NaN, 2)}</span>
              <span>RSI14 {formatNumber(latestIndicator?.rsi14 ?? NaN, 2)}</span>
              <span>MACD {formatNumber(latestIndicator?.macd ?? NaN, 3)}</span>
              <span>{explanation.trend} · {explanation.rsi} · {explanation.momentum}</span>
            </div>
            <div className="market-foot">行情时间 {formatDateTime(history.fetchedAt)} · 最新数据 {latest?.date ?? "—"} · 来源：{history.source}</div>
          </>
        ) : null}
        {mode === "intraday" && intraday ? (
          <>
            <div className="market-metrics">
              <div><span>最新</span><strong>{formatNumber(intraday.price, 2)}</strong><small>{intraday.quoteTime}</small></div>
              <div><span>昨收</span><strong>{formatNumber(intraday.previousClose, 2)}</strong><small>日内涨跌基准</small></div>
              <div><span>日内涨跌</span><strong className={intraday.changePercent > 0 ? "is-positive" : intraday.changePercent < 0 ? "is-negative" : ""}>{formatPercentPoints(intraday.changePercent)}</strong><small>相对昨收</small></div>
              <div><span>最新数据点</span><strong>{intradayLast?.date ?? "—"}</strong><small>{intraday.source}</small></div>
            </div>
            <div className="chart-legend"><span><i style={{ background: COLORS.price }} />价格</span><span><i style={{ background: "var(--chart-prev)" }} />昨收</span></div>
            <LineChart series={chartSeries} height={320} formatValue={(value) => value.toFixed(2)} reference={{ value: intraday.previousClose, label: "昨收", color: "var(--chart-prev)" }} xTicks={intradayTicks(asset)} />
            <div className="market-foot">行情时间 {formatDateTime(intraday.fetchedAt)} · 来源：{intraday.source}</div>
          </>
        ) : null}
      </section>
    </div>
  );
}

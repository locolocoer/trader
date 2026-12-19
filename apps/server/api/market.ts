import { inArray } from "drizzle-orm";
import { getDb } from "./queries/connection";
import { marketSnapshots } from "../db/schema";
import { log } from "./lib/logger";

const FUNDS = [
  { code: "159941", symbol: "sz159941", name: "广发纳指ETF", fee: 1.0 },
  { code: "513100", symbol: "sh513100", name: "国泰纳指ETF", fee: 0.8 },
  { code: "513300", symbol: "sh513300", name: "华夏纳斯达克ETF", fee: 0.8 },
] as const;

type FundQuote = {
  code: string;
  name: string;
  price: number;
  changePercent: number;
  previousClose: number;
  amount: number;
  quoteTime: string;
  nav: number;
  navDate: string;
  premium: number;
  fee: number;
};

export type Csi300Penetration = {
  ratio: number;
  etfMarketValue: number;
  freeFloatMarketValue: number;
  etfCount: number;
  totalEtfCount?: number;
  topFunds?: { code: string; name: string; aum: number; marketValue?: number }[];
  tradeDate: string;
  indexTradeDate?: string;
  aligned?: boolean;
  source: string;
};

export type Csi300PenetrationPoint = Pick<
  Csi300Penetration,
  "ratio" | "etfMarketValue" | "freeFloatMarketValue" | "indexTradeDate" | "aligned"
> & { date: string };

type MarketSeries = {
  symbol: string;
  price: number;
  previousClose?: number;
  changePercent: number;
  quoteTime: string;
  return1y: number;
  drawdown: number;
  ma200Deviation: number;
  yearHigh: number;
  yearLow: number;
  history: { date: string; value: number }[];
  intraday: { date: string; value: number }[];
  source: string;
};

type MarketPayload = {
  fetchedAt: string;
  funds: FundQuote[];
  index: MarketSeries;
  sp500: MarketSeries;
  csi300: MarketSeries;
  dividend?: MarketSeries;
  valuations: {
    csi300: { pe: number; percentile: number; date: string; sampleSize: number; lookback: string; earningsYield: number; bondYield: number | null; equityRiskPremium: number | null; source: string };
    tech: { pe: number; percentile: number; date: string; sampleSize: number; lookback: string; source: string; proxy: string };
  };
  fx: { rate: number; quoteTime: string };
  assets: { key: string; code: string; name: string; price: number; changePercent: number; quoteTime: string; source: string }[];
  csi300Penetration?: Csi300Penetration;
  csi300PenetrationHistory?: Csi300PenetrationPoint[];
  sources: { name: string; status: "ok"; detail: string }[];
  hasStaleComponents?: boolean;
  staleComponents?: string[];
};

const ALLOCATION_ASSETS = [
  { key: "csi300", symbol: "sh510300", code: "510300", name: "沪深300ETF" },
  { key: "gold", symbol: "sh518880", code: "518880", name: "黄金ETF" },
  { key: "bond", symbol: "sh511010", code: "511010", name: "国债ETF" },
] as const;

const CACHE_MS = 60_000;
const INTRADAY_CACHE_MS = 4_000;
let memory: { at: number; payload: MarketPayload } | null = null;
let inflight: Promise<MarketPayload> | null = null;

export type IntradayAsset = "csi300" | "nasdaq" | "sp500" | "dividend";
export type HistoryAsset = IntradayAsset | "vix" | "vxn";
type UsTrendAsset = Exclude<IntradayAsset, "csi300" | "dividend">;
type VolatilityAsset = Exclude<HistoryAsset, IntradayAsset>;


const US_TREND_ASSETS = {
  nasdaq: { symbol: "QQQ", sinaSymbol: "qqq", tencentSymbol: "usQQQ", eastmoneySecid: "105.QQQ" },
  sp500: { symbol: "SPY", sinaSymbol: "spy", tencentSymbol: "usSPY", eastmoneySecid: "107.SPY" },
} as const;

const VOLATILITY_ASSETS = {
  vix: { symbol: "VIX", name: "标普500波动率指数" },
  vxn: { symbol: "VXN", name: "纳指100波动率指数" },
} as const;

export function preferNewerHistory<T extends { history: { date: string; value: number }[]; source: string }>(current: T, previous: T | undefined): T {
  const currentDate = current.history.at(-1)?.date ?? "";
  const previousDate = previous?.history.at(-1)?.date ?? "";
  if (previous && previousDate > currentDate) {
    return { ...current, history: previous.history, source: `${current.source}；保留较新历史快照` };
  }
  return current;
}

export function parseCboeVolatilityHistory(payload: string, asset: VolatilityAsset) {
  const { symbol } = VOLATILITY_ASSETS[asset];
  const lines = payload.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  if (lines[0]?.trim().toUpperCase() !== "DATE,OPEN,HIGH,LOW,CLOSE") {
    throw new Error(`${symbol} 官方历史数据格式不完整`);
  }
  const points = new Map<string, { date: string; value: number }>();
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const [rawDate, , , , rawClose] = line.split(",").map((value) => value.trim());
    const match = rawDate?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    const value = Number(rawClose);
    if (!match || !Number.isFinite(value) || value <= 0) {
      throw new Error(`${symbol} 官方历史数据包含无效记录`);
    }
    const date = `${match[3]}-${match[1]}-${match[2]}`;
    points.set(date, { date, value });
  }
  return [...points.values()].sort((a, b) => a.date.localeCompare(b.date));
}

async function fetchVolatilityIndex(asset: VolatilityAsset) {
  const { symbol, name } = VOLATILITY_ASSETS[asset];
  const response = await request(`https://cdn.cboe.com/api/global/us_indices/daily_prices/${symbol}_History.csv`, {
    Referer: "https://www.cboe.com/",
    Accept: "text/csv",
  });
  const history = parseCboeVolatilityHistory(await response.text(), asset);
  if (history.length < 200) throw new Error(`${symbol} 官方历史数据不足200条`);
  const latest = history.at(-1)!;
  const previous = history.at(-2)!;
  const latestTime = new Date(`${latest.date}T00:00:00Z`).getTime();
  const year = history.filter((point) => new Date(`${point.date}T00:00:00Z`).getTime() >= latestTime - 365 * 86_400_000);
  const yearHigh = Math.max(...year.map((point) => point.value));
  const yearLow = Math.min(...year.map((point) => point.value));
  const ma200 = history.slice(-200).reduce((sum, point) => sum + point.value, 0) / 200;
  return {
    symbol,
    price: latest.value,
    changePercent: (latest.value / previous.value - 1) * 100,
    quoteTime: `${latest.date} 官方收盘`,
    return1y: (latest.value / year[0].value - 1) * 100,
    drawdown: (1 - latest.value / yearHigh) * 100,
    ma200Deviation: (latest.value / ma200 - 1) * 100,
    yearHigh,
    yearLow,
    history,
    intraday: [],
    source: `CBOE官方历史日线 · ${name}`,
  };
}

export async function getMarketHistory(asset: HistoryAsset) {
  const data = asset === "csi300"
    ? await fetchCsi300()
    : asset === "dividend" ? await fetchDividend()
      : asset === "vix" || asset === "vxn" ? await fetchVolatilityIndex(asset)
        : await fetchUsIndex(asset);
  return {
    ...data,
    previousClose: "previousClose" in data && typeof data.previousClose === "number" ? data.previousClose : data.price,
    asset,
    fetchedAt: new Date().toISOString(),
  };
}

type IntradayPayload = {
  asset: IntradayAsset;
  price: number;
  /** 昨收：日内涨跌的基准 */
  previousClose: number;
  changePercent: number;
  quoteTime: string;
  intraday: { date: string; value: number }[];
  source: string;
  fetchedAt: string;
};
const intradayMemory = new Map<IntradayAsset, { at: number; payload: IntradayPayload }>();
const intradayInflight = new Map<IntradayAsset, Promise<IntradayPayload>>();

export type DashboardQuoteAsset = "csi300" | "nasdaq" | "sp500" | "dividend" | "bond" | "gold";
export type DashboardQuote = {
  label: string;
  price: number;
  previousClose?: number;
  changePercent: number;
  quoteTime: string;
  source: string;
  stale: boolean;
};
export type DashboardQuotesPayload = {
  fetchedAt: string;
  quotes: Partial<Record<DashboardQuoteAsset, DashboardQuote>>;
};
let dashboardQuotesMemory: { at: number; payload: DashboardQuotesPayload } | null = null;
let dashboardQuotesInflight: Promise<DashboardQuotesPayload> | null = null;

async function request(url: string, headers: Record<string, string> = {}) {
  const response = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0", ...headers },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`上游返回 ${response.status}`);
  return response;
}

async function fetchFunds(): Promise<FundQuote[]> {
  const symbols = FUNDS.map((fund) => fund.symbol).join(",");
  const [quoteResponse, navResponses] = await Promise.all([
    request(`https://hq.sinajs.cn/list=${symbols}`, { Referer: "https://finance.sina.com.cn/" }),
    Promise.all(
      FUNDS.map((fund) =>
        request(`https://api.fund.eastmoney.com/f10/lsjz?fundCode=${fund.code}&pageIndex=1&pageSize=1`, {
          Referer: "https://fundf10.eastmoney.com/",
        }),
      ),
    ),
  ]);
  const quoteText = new TextDecoder("gbk").decode(await quoteResponse.arrayBuffer());
  const quotes = new Map<string, string[]>();
  for (const match of quoteText.matchAll(/var hq_str_(\w+)="([^"]*)"/g)) {
    quotes.set(match[1], match[2].split(","));
  }
  const navs = await Promise.all(
    navResponses.map(async (response) => {
      const json = await response.json() as { ErrCode: number; Data?: { LSJZList?: { FSRQ: string; DWJZ: string }[] } };
      const nav = json.Data?.LSJZList?.[0];
      if (json.ErrCode !== 0 || !nav) throw new Error("净值数据为空");
      return nav;
    }),
  );
  return FUNDS.map((fund, index) => {
    const fields = quotes.get(fund.symbol);
    if (!fields || fields.length < 32 || !Number(fields[3])) throw new Error(`${fund.code} 行情为空`);
    const nav = Number(navs[index].DWJZ);
    const price = Number(fields[3]);
    const previousClose = Number(fields[2]);
    return {
      code: fund.code,
      name: fund.name,
      price,
      previousClose,
      changePercent: ((price / previousClose) - 1) * 100,
      amount: Number(fields[9]),
      quoteTime: `${fields[30]} ${fields[31]}`,
      nav,
      navDate: navs[index].FSRQ,
      premium: (price / nav - 1) * 100,
      fee: fund.fee,
    };
  });
}

function parseTencentQuoteTime(value: string | undefined) {
  const parts = value?.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  return parts ? `${parts[1]}-${parts[2]}-${parts[3]} ${parts[4]}:${parts[5]}:${parts[6]}` : null;
}

export function parseTencentAllocationAssets(payload: string) {
  const quotes = new Map<string, string[]>();
  for (const match of payload.matchAll(/v_(\w+)="([^"]*)"/g)) quotes.set(match[1], match[2].split("~"));
  return ALLOCATION_ASSETS.map((asset) => {
    const fields = quotes.get(asset.symbol);
    const price = Number(fields?.[3]);
    const previousClose = Number(fields?.[4]);
    const quoteTime = parseTencentQuoteTime(fields?.[30]);
    if (!fields || !Number.isFinite(price) || price <= 0 || !Number.isFinite(previousClose) || previousClose <= 0 || !quoteTime) {
      throw new Error(`${asset.code} 腾讯配置参考行情为空或格式不完整`);
    }
    return {
      key: asset.key,
      code: asset.code,
      name: asset.name,
      price,
      changePercent: (price / previousClose - 1) * 100,
      quoteTime,
      source: "腾讯证券公开行情",
    };
  });
}

async function fetchAllocationAssets() {
  const symbols = ALLOCATION_ASSETS.map((asset) => asset.symbol).join(",");
  const [sinaResponse, tencentResponse] = await Promise.allSettled([
    request(`https://hq.sinajs.cn/list=${symbols}`, { Referer: "https://finance.sina.com.cn/" }),
    request(`https://qt.gtimg.cn/q=${symbols}`, { Referer: "https://gu.qq.com/" }),
  ]);
  if (sinaResponse.status === "fulfilled") {
    try {
      const text = new TextDecoder("gbk").decode(await sinaResponse.value.arrayBuffer());
      const quotes = new Map<string, string[]>();
      for (const match of text.matchAll(/var hq_str_(\w+)="([^"]*)"/g)) quotes.set(match[1], match[2].split(","));
      return ALLOCATION_ASSETS.map((asset) => {
        const fields = quotes.get(asset.symbol);
        const price = Number(fields?.[3]);
        const previousClose = Number(fields?.[2]);
        if (!fields || !Number.isFinite(price) || price <= 0 || !Number.isFinite(previousClose) || previousClose <= 0 || !fields[30] || !fields[31]) {
          throw new Error(`${asset.code} 配置参考行情为空`);
        }
        return {
          key: asset.key,
          code: asset.code,
          name: asset.name,
          price,
          changePercent: (price / previousClose - 1) * 100,
          quoteTime: `${fields[30]} ${fields[31]}`,
          source: "新浪财经公开行情",
        };
      });
    } catch (error) {
      log.warn("新浪配置参考行情解析失败，使用腾讯备用行情", { error: String(error) });
    }
  }
  if (tencentResponse.status === "fulfilled") {
    const text = new TextDecoder("gbk").decode(await tencentResponse.value.arrayBuffer());
    return parseTencentAllocationAssets(text);
  }
  throw new Error("新浪与腾讯配置参考行情均不可用");
}

async function fetchIndexNasdaq(asset: UsTrendAsset) {
  const { symbol } = US_TREND_ASSETS[asset];
  const end = new Date();
  const start = new Date(end.getTime() - 20 * 366 * 86_400_000);
  const date = (value: Date) => value.toISOString().slice(0, 10);
  const [response, intradayResponse] = await Promise.all([
    request(`https://api.nasdaq.com/api/quote/${symbol}/chart?assetclass=etf&fromdate=${date(start)}&todate=${date(end)}`, { Referer: "https://www.nasdaq.com/", Accept: "application/json" }),
    request(`https://api.nasdaq.com/api/quote/${symbol}/chart?assetclass=etf`, { Referer: "https://www.nasdaq.com/", Accept: "application/json" }),
  ]);
  const json = await response.json() as {
    data?: {
      lastSalePrice: string;
      percentageChange: string;
      timeAsOf: string;
      chart: { x: number; z: { dateTime: string; close: string }; y: number }[];
    };
  };
  const intradayJson = await intradayResponse.json() as { data?: {
    lastSalePrice?: string;
    percentageChange?: string;
    timeAsOf?: string;
    chart?: { x: number; y: number }[];
  } };
  const intradayAll = (intradayJson.data?.chart ?? []).map((point) => ({ date: new Date(exchangeWallClockToUtc(point.x, "America/New_York")).toISOString(), value: Number(point.y) })).filter((point) => Number.isFinite(point.value));
  const intraday = intradayAll.filter((_, index) => index % 5 === 0 || index === intradayAll.length - 1);
  const data = json.data;
  if (!data?.chart?.length) throw new Error(`${symbol} 历史数据为空`);
  const all = data.chart.map((point) => ({
    date: new Date(point.x).toISOString().slice(0, 10),
    value: Number(point.z.close ?? point.y),
  })).filter((point) => Number.isFinite(point.value));
  const latestDate = new Date(all.at(-1)!.date);
  const year = all.filter((point) => new Date(point.date).getTime() >= latestDate.getTime() - 365 * 86_400_000);
  const price = Number((intradayJson.data?.lastSalePrice ?? data.lastSalePrice).replace(/[$,]/g, ""));
  const yearHigh = Math.max(...year.map((point) => point.value));
  const yearLow = Math.min(...year.map((point) => point.value));
  const ma200 = all.slice(-200).reduce((sum, point) => sum + point.value, 0) / Math.min(200, all.length);
  return {
    symbol,
    price,
    changePercent: Number((intradayJson.data?.percentageChange ?? data.percentageChange).replace("%", "")),
    quoteTime: intradayJson.data?.timeAsOf ?? data.timeAsOf,
    return1y: (price / year[0].value - 1) * 100,
    drawdown: (1 - price / yearHigh) * 100,
    ma200Deviation: (price / ma200 - 1) * 100,
    yearHigh,
    yearLow,
    history: all,
    intraday,
    source: "Nasdaq 公开数据",
  };
}

async function fetchIndexSina(asset: UsTrendAsset) {
  const { symbol, sinaSymbol } = US_TREND_ASSETS[asset];
  const [historyResponse, quoteResponse] = await Promise.all([
    request(`https://stock.finance.sina.com.cn/usstock/api/jsonp_v2.php/var%20_${sinaSymbol}=/US_MinKService.getDailyK?symbol=${sinaSymbol}`, { Referer: "https://finance.sina.com.cn/" }),
    request(`https://hq.sinajs.cn/list=gb_${sinaSymbol}`, { Referer: "https://finance.sina.com.cn/" }),
  ]);
  const historyText = await historyResponse.text();
  const raw = historyText.match(/=\((\[.*\])\)/s)?.[1];
  if (!raw) throw new Error(`${symbol} 备用历史数据为空`);
  const points = JSON.parse(raw) as { d: string; c: string }[];
  const all = points.map((point) => ({ date: point.d, value: Number(point.c) })).filter((point) => Number.isFinite(point.value));
  const quoteText = new TextDecoder("gbk").decode(await quoteResponse.arrayBuffer());
  const fields = quoteText.match(/="([^"]+)"/)?.[1]?.split(",");
  if (!fields || !Number(fields[1]) || !all.length) throw new Error(`${symbol} 备用行情为空`);
  const latestDate = new Date(all.at(-1)!.date);
  const year = all.filter((point) => new Date(point.date).getTime() >= latestDate.getTime() - 365 * 86_400_000);
  const price = Number(fields[1]);
  const yearHigh = Math.max(...year.map((point) => point.value));
  const yearLow = Math.min(...year.map((point) => point.value));
  const ma200 = all.slice(-200).reduce((sum, point) => sum + point.value, 0) / Math.min(200, all.length);
  return {
    symbol,
    price,
    changePercent: Number(fields[2]),
    quoteTime: fields[3],
    return1y: (price / year[0].value - 1) * 100,
    drawdown: (1 - price / yearHigh) * 100,
    ma200Deviation: (price / ma200 - 1) * 100,
    yearHigh,
    yearLow,
    history: all,
    intraday: [],
    source: "新浪财经公开行情（备用）",
  };
}

export function parseTencentUsDaily(payload: unknown, asset: UsTrendAsset) {
  const { tencentSymbol } = US_TREND_ASSETS[asset];
  const root = payload as {
    data?: Record<string, { day?: unknown; qt?: Record<string, unknown> } | undefined>;
  };
  const assetData = root.data?.[tencentSymbol];
  const rows = assetData?.day;
  const quote = assetData?.qt?.[tencentSymbol];
  if (!Array.isArray(rows) || !Array.isArray(quote)) return null;
  const quoteTime = quote[30];
  if (typeof quoteTime !== "string" || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(quoteTime)) return null;
  const latest = rows.map((row) => {
    if (!Array.isArray(row)) return null;
    const date = row[0];
    const value = Number(row[2]);
    return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(value) && value > 0
      ? { date, value }
      : null;
  }).filter((point): point is { date: string; value: number } => point !== null).at(-1);
  if (!latest || latest.date !== quoteTime.slice(0, 10) || quoteTime.slice(11) < "16:00:00") return null;
  return latest;
}

export function parseTencentQqqDaily(payload: unknown) {
  return parseTencentUsDaily(payload, "nasdaq");
}

export function mergeLatestUsDaily(
  history: { date: string; value: number }[],
  latest: { date: string; value: number } | null,
) {
  if (!latest || latest.date <= (history.at(-1)?.date ?? "")) return history;
  return [...history, latest];
}

async function fetchUsIndex(asset: UsTrendAsset) {
  const { symbol, tencentSymbol } = US_TREND_ASSETS[asset];
  let base: Awaited<ReturnType<typeof fetchIndexNasdaq>>;
  try {
    base = await fetchIndexNasdaq(asset);
  } catch (error) {
    log.warn(`${symbol} 主行情连接失败，切换备用源`, { error: String(error) });
    base = await fetchIndexSina(asset);
  }
  try {
    const response = await request(`https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${tencentSymbol},day,,,2,qfq`, { Referer: "https://gu.qq.com/" });
    const latest = parseTencentUsDaily(await response.json(), asset);
    const history = mergeLatestUsDaily(base.history, latest);
    if (history !== base.history) {
      return { ...base, history, source: `${base.source}；腾讯证券收盘补全` };
    }
  } catch (error) {
    log.warn(`腾讯 ${symbol} 收盘补全失败，保留主行情源`, { error: String(error) });
  }
  return base;
}

export function mergeCsi300DailyHistories(
  sina: { date: string; value: number }[],
  official: { date: string; value: number }[],
) {
  const points = new Map<string, { date: string; value: number }>();
  for (const point of [...sina, ...official]) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(point.date) && Number.isFinite(point.value) && point.value > 0) {
      points.set(point.date, point);
    }
  }
  return [...points.values()].sort((a, b) => a.date.localeCompare(b.date));
}

async function fetchCsi300History() {
  const endDate = new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10).replaceAll("-", "");
  const [officialResult, sinaResult] = await Promise.allSettled([
    request(`https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=000300&startDate=20050101&endDate=${endDate}`, { Referer: "https://www.csindex.com.cn/" }).then(async (response) => {
      const json = await response.json() as { code?: string; data?: { tradeDate: string; close: number }[] };
      if (json.code !== "200" || !json.data?.length) throw new Error("中证指数官网日线为空");
      return json.data.map((point) => ({
        date: `${point.tradeDate.slice(0, 4)}-${point.tradeDate.slice(4, 6)}-${point.tradeDate.slice(6, 8)}`,
        value: Number(point.close),
      }));
    }),
    request("https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=sh000300&scale=240&ma=no&datalen=6000", { Referer: "https://finance.sina.com.cn/" }).then(async (response) => {
      const points = await response.json() as { day: string; close: string }[];
      if (!points.length) throw new Error("新浪沪深300日线为空");
      return points.map((point) => ({ date: point.day, value: Number(point.close) }));
    }),
  ]);
  const official = officialResult.status === "fulfilled" ? officialResult.value : [];
  const sina = sinaResult.status === "fulfilled" ? sinaResult.value : [];
  const history = mergeCsi300DailyHistories(sina, official);
  if (!history.length) throw new Error("中证指数官网与新浪沪深300日线均不可用");
  const latestDate = history.at(-1)!.date;
  const officialIsLatest = official.at(-1)?.date === latestDate;
  const sinaIsLatest = sina.at(-1)?.date === latestDate;
  const source = officialIsLatest && sinaIsLatest
    ? "中证指数官网＋新浪财经日线"
    : officialIsLatest ? "中证指数官网日线" : "新浪财经公开日线";
  return { history, source };
}

export function validateCsi300DailyHistory(
  history: { date: string; value: number }[],
  quote: { date: string; price: number; previousClose: number },
) {
  const latest = history.at(-1);
  if (!latest) throw new Error("沪深300指数历史行情为空");
  if (!quote.date || !Number.isFinite(quote.price) || !Number.isFinite(quote.previousClose)) {
    throw new Error("沪深300指数实时行情不完整");
  }
  const matches = (expected: number) => Math.abs(latest.value - expected) <= Math.max(0.01, Math.abs(expected) * 1e-8);
  const isPreviousTradingDay = latest.date < quote.date && matches(quote.previousClose);
  const isQuoteDay = latest.date === quote.date && matches(quote.price);
  if (!isPreviousTradingDay && !isQuoteDay) {
    throw new Error(`沪深300日线停留在${latest.date}，与${quote.date}实时行情不一致`);
  }
  return history;
}

async function fetchCsi300() {
  const [daily, intradayResponse, quoteResponse] = await Promise.all([
    fetchCsi300History(),
    request("https://quotes.sina.cn/cn/api/openapi.php/CN_MinlineService.getMinlineData?symbol=sh000300", { Referer: "https://finance.sina.com.cn/" }),
    request("https://hq.sinajs.cn/list=sh000300", { Referer: "https://finance.sina.com.cn/" }),
  ]);
  const intradayJson = await intradayResponse.json() as { result?: { status?: { code?: number }; data?: { m: string; p: string }[] } };
  const all = daily.history;
  const cutoff = new Date(all.at(-1)?.date ?? Date.now()).getTime() - 20 * 366 * 86_400_000;
  const completedHistory = all.filter((point) => new Date(point.date).getTime() >= cutoff);
  const quoteText = new TextDecoder("gbk").decode(await quoteResponse.arrayBuffer());
  const fields = quoteText.match(/="([^"]+)"/)?.[1]?.split(",");
  if (!fields || completedHistory.length < 200 || !Number(fields[3])) throw new Error("沪深300指数历史或实时行情为空");
  const price = Number(fields[3]);
  validateCsi300DailyHistory(completedHistory, {
    date: fields[30],
    price,
    previousClose: Number(fields[2]),
  });
  const history = mergeCsi300DailyHistories(completedHistory, fields[30] > completedHistory.at(-1)!.date
    ? [{ date: fields[30], value: price }]
    : []);
  const year = history.filter((point) => new Date(point.date).getTime() >= new Date(history.at(-1)!.date).getTime() - 365 * 86_400_000);
  const intraday = (intradayJson.result?.data ?? [])
    .filter((point) => point.m >= "09:30:00")
    .map((point) => ({ date: `${fields[30]}T${point.m}+08:00`, value: Number(point.p) }))
    .filter((point) => Number.isFinite(point.value));
  const yearHigh = Math.max(...history.map((point) => point.value));
  const yearLow = Math.min(...history.map((point) => point.value));
  const ma200 = history.slice(-200).reduce((sum, point) => sum + point.value, 0) / 200;
  return {
    symbol: "000300.SH",
    price,
    changePercent: (price / Number(fields[2]) - 1) * 100,
    quoteTime: `${fields[30]} ${fields[31]}`,
    return1y: (price / year[0].value - 1) * 100,
    drawdown: (1 - price / yearHigh) * 100,
    ma200Deviation: (price / ma200 - 1) * 100,
    yearHigh,
    yearLow,
    history,
    intraday,
    source: `${daily.source}；新浪财经实时行情`,
  };
}

export function parseTencentDividendQuote(payload: string): DashboardQuote {
  const fields = payload.match(/v_sh515450="([^"]+)"/)?.[1]?.split("~");
  const price = Number(fields?.[3]);
  const previousClose = Number(fields?.[4]);
  const quoteTime = parseTencentQuoteTime(fields?.[30]);
  if (!fields || !Number.isFinite(price) || price <= 0 || !Number.isFinite(previousClose) || previousClose <= 0 || !quoteTime) {
    throw new Error("南方515450实时行情为空或格式不完整");
  }
  return {
    label: "南方515450",
    price,
    previousClose,
    changePercent: (price / previousClose - 1) * 100,
    quoteTime,
    source: "腾讯证券公开行情",
    stale: false,
  };
}

async function fetchDividend(): Promise<MarketSeries> {
  const [historyResponse, quoteResponse, minuteResponse] = await Promise.all([
    request("https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=sh515450&scale=240&ma=no&datalen=6000", { Referer: "https://finance.sina.com.cn/" }),
    request("https://qt.gtimg.cn/q=sh515450", { Referer: "https://gu.qq.com/" }),
    request("https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=sh515450", { Referer: "https://gu.qq.com/" }),
  ]);
  const dailyPoints = await historyResponse.json() as { day: string; close: string }[];
  const daily = mergeCsi300DailyHistories(dailyPoints.map((point) => ({ date: point.day, value: Number(point.close) })), []);
  if (daily.length < 200) throw new Error("南方515450日线历史不足");
  const quoteText = new TextDecoder("gbk").decode(await quoteResponse.arrayBuffer());
  const quote = parseTencentDividendQuote(quoteText);
  const quoteDate = quote.quoteTime.slice(0, 10);
  const history = mergeCsi300DailyHistories(daily, quoteDate > daily.at(-1)!.date
    ? [{ date: quoteDate, value: quote.price }]
    : []);
  let intraday: { date: string; value: number }[] = [];
  try {
    intraday = parseTencentDividendIntraday(await minuteResponse.json(), quoteDate);
  } catch (error) {
    log.warn("南方515450分钟行情解析失败，保留日线与实时报价", { error: String(error) });
  }
  const latestTime = new Date(`${history.at(-1)!.date}T00:00:00Z`).getTime();
  const year = history.filter((point) => new Date(`${point.date}T00:00:00Z`).getTime() >= latestTime - 365 * 86_400_000);
  const yearHigh = Math.max(...year.map((point) => point.value));
  const yearLow = Math.min(...year.map((point) => point.value));
  const ma200Points = history.slice(-200);
  const ma200 = ma200Points.reduce((sum, point) => sum + point.value, 0) / ma200Points.length;
  return {
    symbol: "515450.SH",
    price: quote.price,
    previousClose: quote.previousClose ?? quote.price,
    changePercent: quote.changePercent,
    quoteTime: quote.quoteTime,
    return1y: (quote.price / year[0].value - 1) * 100,
    drawdown: (1 - quote.price / yearHigh) * 100,
    ma200Deviation: (quote.price / ma200 - 1) * 100,
    yearHigh,
    yearLow,
    history,
    intraday,
    source: "新浪财经公开日线；腾讯证券实时与分钟行情",
  };
}

const marketZonedFormatters = new Map<string, Intl.DateTimeFormat>();
function marketZonedDateClock(timestamp: number, timeZone: string): { date: string; minutes: number } {
  let formatter = marketZonedFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
    marketZonedFormatters.set(timeZone, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(new Date(timestamp))
    .filter((part) => part.type !== "literal")
    .map((part) => [part.type, part.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

function exchangeWallClockToUtc(wallClock: number, timeZone: string) {
  let formatter = marketZonedFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
    marketZonedFormatters.set(timeZone, formatter);
  }
  const offsetAt = (timestamp: number) => {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(timestamp)).filter((part) => part.type !== "literal").map((part) => [part.type, Number(part.value)]));
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - timestamp;
  };
  const initial = wallClock - offsetAt(wallClock);
  return wallClock - offsetAt(initial);
}

/** 美股日内只保留最新一个常规交易时段（09:30–16:00 ET），剔除盘前、盘后和隔夜数据。 */
export function filterUsIntradayRegularSession<T extends { date: string; value: number }>(
  points: T[],
  timeZone = "America/New_York",
): T[] {
  const byDate = new Map<string, T[]>();
  for (const point of points) {
    const timestamp = new Date(point.date).getTime();
    if (!Number.isFinite(timestamp) || !Number.isFinite(point.value)) continue;
    const clock = marketZonedDateClock(timestamp, timeZone);
    if (clock.minutes < 570 || clock.minutes > 960) continue;
    const datePoints = byDate.get(clock.date);
    if (datePoints) datePoints.push(point);
    else byDate.set(clock.date, [point]);
  }
  const latestDate = [...byDate.keys()].sort().at(-1);
  return latestDate ? byDate.get(latestDate)! : [];
}

export function mergeLiveIntradayPoint(
  points: { date: string; value: number }[],
  live: { date: string; value: number },
) {
  if (!Number.isFinite(live.value) || !Number.isFinite(new Date(live.date).getTime())) return points;
  const last = points.at(-1);
  if (!last) return [live];
  const liveTime = new Date(live.date).getTime();
  const lastTime = new Date(last.date).getTime();
  const sameMinute = Math.floor(liveTime / 60_000) === Math.floor(lastTime / 60_000);
  if (sameMinute) return [...points.slice(0, -1), live];
  return liveTime > lastTime ? [...points, live] : points;
}

export function isCsi300IntradayForDate(quoteTime: string, now = new Date()) {
  const quoteDate = quoteTime.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  if (!quoteDate) return false;
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return quoteDate === `${parts.year}-${parts.month}-${parts.day}`;
}

export function parseTencentDividendIntraday(payload: unknown, quoteDate: string) {
  const root = payload as {
    code?: number;
    data?: { sh515450?: { data?: { date?: string; data?: unknown } } };
  };
  const minuteData = root.data?.sh515450?.data;
  if (root.code !== 0 || minuteData?.date !== quoteDate.replaceAll("-", "") || !Array.isArray(minuteData.data)) {
    throw new Error("南方515450分钟行情日期与实时报价不一致");
  }
  const points = minuteData.data.map((row) => {
    if (typeof row !== "string") return null;
    const [clock, rawPrice] = row.trim().split(/\s+/);
    if (!/^\d{4}$/.test(clock)) return null;
    const minutes = Number(clock.slice(0, 2)) * 60 + Number(clock.slice(2));
    const inSession = (minutes >= 570 && minutes <= 690) || (minutes >= 780 && minutes <= 900);
    const value = Number(rawPrice);
    if (!inSession || !Number.isFinite(value) || value <= 0) return null;
    return {
      date: `${quoteDate}T${clock.slice(0, 2)}:${clock.slice(2)}:00+08:00`,
      value,
    };
  }).filter((point): point is { date: string; value: number } => point !== null);
  if (!points.length) throw new Error("南方515450当日分钟行情为空");
  return points;
}

async function fetchDividendIntraday(): Promise<IntradayPayload> {
  const [minuteResponse, quoteResponse] = await Promise.all([
    request("https://web.ifzq.gtimg.cn/appstock/app/minute/query?code=sh515450", { Referer: "https://gu.qq.com/" }),
    request("https://qt.gtimg.cn/q=sh515450", { Referer: "https://gu.qq.com/" }),
  ]);
  const quoteText = new TextDecoder("gbk").decode(await quoteResponse.arrayBuffer());
  const quote = parseTencentDividendQuote(quoteText);
  if (!isCsi300IntradayForDate(quote.quoteTime)) {
    throw new Error(`南方515450日内行情日期已过期：${quote.quoteTime.slice(0, 10)}`);
  }
  const quoteDate = quote.quoteTime.slice(0, 10);
  const points = parseTencentDividendIntraday(await minuteResponse.json(), quoteDate);
  const quoteClock = quote.quoteTime.slice(11);
  const pointClock = quoteClock < "09:30:00" ? "09:30:00"
    : quoteClock > "11:30:00" && quoteClock < "13:00:00" ? "11:30:00"
      : quoteClock > "15:00:00" ? "15:00:00" : quoteClock;
  return {
    asset: "dividend",
    price: quote.price,
    previousClose: quote.previousClose ?? quote.price,
    changePercent: quote.changePercent,
    quoteTime: quote.quoteTime,
    intraday: mergeLiveIntradayPoint(points, { date: `${quoteDate}T${pointClock}+08:00`, value: quote.price }),
    source: "腾讯证券公开行情（1分钟）",
    fetchedAt: new Date().toISOString(),
  };
}

async function fetchCsi300Intraday(): Promise<IntradayPayload> {
  const [intradayResponse, quoteResponse] = await Promise.all([
    request("https://quotes.sina.cn/cn/api/openapi.php/CN_MinlineService.getMinlineData?symbol=sh000300", { Referer: "https://finance.sina.com.cn/" }),
    request("https://hq.sinajs.cn/list=sh000300", { Referer: "https://finance.sina.com.cn/" }),
  ]);
  const intradayJson = await intradayResponse.json() as { result?: { status?: { code?: number }; data?: { m: string; p: string }[] } };
  const quoteText = new TextDecoder("gbk").decode(await quoteResponse.arrayBuffer());
  const fields = quoteText.match(/="([^"]+)"/)?.[1]?.split(",");
  const price = Number(fields?.[3]);
  const previousClose = Number(fields?.[2]);
  if (!fields || !Number.isFinite(price) || price <= 0 || !Number.isFinite(previousClose) || previousClose <= 0) {
    throw new Error("沪深300日内实时行情为空");
  }
  const points = (intradayJson.result?.data ?? [])
    .filter((point) => (
      (point.m >= "09:30:00" && point.m <= "11:30:00")
      || (point.m >= "13:00:00" && point.m <= "15:00:00")
    ))
    .map((point) => ({ date: `${fields[30]}T${point.m}+08:00`, value: Number(point.p) }))
    .filter((point) => Number.isFinite(point.value));
  if (intradayJson.result?.status?.code !== 0 || !points.length) throw new Error("沪深300逐分钟行情为空");
  const quoteTime = `${fields[30]} ${fields[31]}`;
  if (!isCsi300IntradayForDate(quoteTime)) throw new Error(`沪深300日内行情日期已过期：${fields[30]}`);
  const quoteClock = fields[31];
  const pointClock = quoteClock < "09:30:00" ? "09:30:00"
    : quoteClock > "11:30:00" && quoteClock < "13:00:00" ? "11:30:00"
      : quoteClock > "15:00:00" ? "15:00:00" : quoteClock;
  return {
    asset: "csi300",
    price,
    previousClose,
    changePercent: (price / previousClose - 1) * 100,
    quoteTime,
    intraday: mergeLiveIntradayPoint(points, { date: `${fields[30]}T${pointClock}+08:00`, value: price }),
    source: "新浪财经公开行情",
    fetchedAt: new Date().toISOString(),
  };
}

export function parseEastmoneyUsIntraday(payload: unknown): {
  points: { date: string; value: number }[];
  previousClose: number;
} {
  const root = payload as {
    data?: {
      preClose?: unknown;
      prePrice?: unknown;
      trends?: unknown;
    };
  };
  const data = root.data;
  const points = (Array.isArray(data?.trends) ? data.trends : []).flatMap((row) => {
    if (typeof row !== "string") return [];
    const [clockText, , priceText] = row.split(",");
    const match = clockText ? /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})(?::(\d{2}))?$/.exec(clockText) : null;
    const value = Number(priceText);
    if (!match || !Number.isFinite(value) || value <= 0) return [];
    const date = new Date(`${match[1]}T${match[2]}:${match[3] ?? "00"}+08:00`);
    if (!Number.isFinite(date.getTime())) return [];
    return [{ date: date.toISOString(), value }];
  });
  return { points, previousClose: Number(data?.preClose ?? data?.prePrice) };
}

async function fetchUsIntradayEastmoney(asset: UsTrendAsset): Promise<IntradayPayload> {
  const { symbol, eastmoneySecid } = US_TREND_ASSETS[asset];
  const response = await request(
    `https://push2his.eastmoney.com/api/qt/stock/trends2/get?secid=${eastmoneySecid}&fields1=f1,f2,f3,f4,f5,f6,f7,f8,f9,f10,f11,f12,f13&fields2=f51,f52,f53,f54,f55,f56,f57,f58&ndays=1&iscr=0`,
    { Referer: "https://quote.eastmoney.com/", Accept: "application/json" },
  );
  const parsed = parseEastmoneyUsIntraday(await response.json());
  const points = filterUsIntradayRegularSession(parsed.points);
  const latest = points.at(-1);
  if (!latest || !Number.isFinite(parsed.previousClose) || parsed.previousClose <= 0) {
    throw new Error(`${symbol} 东方财富日内分钟行情为空`);
  }
  const quoteTime = `${new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(latest.date))} ET`;
  return {
    asset,
    price: latest.value,
    previousClose: parsed.previousClose,
    changePercent: (latest.value / parsed.previousClose - 1) * 100,
    quoteTime,
    intraday: points,
    source: "东方财富公开行情",
    fetchedAt: new Date().toISOString(),
  };
}

async function fetchUsIntradayNasdaq(asset: UsTrendAsset): Promise<IntradayPayload> {
  const { symbol } = US_TREND_ASSETS[asset];
  const response = await request(`https://api.nasdaq.com/api/quote/${symbol}/chart?assetclass=etf`, {
    Referer: "https://www.nasdaq.com/",
    Accept: "application/json",
  });
  const json = await response.json() as {
    data?: {
      timeAsOf: string;
      previousClose: string;
      chart?: { x: number; y: number; z?: { dateTime?: string } }[];
    };
  };
  const data = json.data;
  const points = (data?.chart ?? []).map((point) => ({
    date: new Date(exchangeWallClockToUtc(point.x, "America/New_York")).toISOString(),
    value: Number(point.y),
  })).filter((point) => Number.isFinite(point.value) && Number.isFinite(new Date(point.date).getTime()));
  const latest = points.at(-1);
  const latestRaw = data?.chart?.at(-1);
  const previousClose = Number(data?.previousClose.replace(/[$,]/g, ""));
  if (!data || !latest || !latestRaw || !Number.isFinite(previousClose) || previousClose <= 0) {
    throw new Error(`${symbol} 日内分钟行情为空`);
  }
  return {
    asset,
    price: latest.value,
    previousClose,
    changePercent: (latest.value / previousClose - 1) * 100,
    quoteTime: `${data.timeAsOf} · ${latestRaw.z?.dateTime ?? "最新分钟"}`,
    intraday: filterUsIntradayRegularSession(points),
    source: "Nasdaq 公开数据",
    fetchedAt: new Date().toISOString(),
  };
}

async function fetchUsIntraday(asset: UsTrendAsset): Promise<IntradayPayload> {
  try {
    return await fetchUsIntradayEastmoney(asset);
  } catch (error) {
    log.warn(`${US_TREND_ASSETS[asset].symbol} 东方财富日内行情失败，切换备用源`, { error: String(error) });
    return fetchUsIntradayNasdaq(asset);
  }
}

export async function getIntradaySnapshot(asset: IntradayAsset) {
  const now = Date.now();
  const cached = intradayMemory.get(asset);
  if (cached && now - cached.at < INTRADAY_CACHE_MS) return { ...cached.payload, stale: false };
  if (!intradayInflight.has(asset)) {
    const requestPromise = (asset === "csi300"
      ? fetchCsi300Intraday()
      : asset === "dividend" ? fetchDividendIntraday() : fetchUsIntraday(asset))
      .then((payload) => {
        intradayMemory.set(asset, { at: Date.now(), payload });
        return payload;
      })
      .finally(() => { intradayInflight.delete(asset); });
    intradayInflight.set(asset, requestPromise);
  }
  try {
    const payload = await intradayInflight.get(asset)!;
    return { ...payload, stale: false };
  } catch (error) {
    log.warn("日内实时行情刷新失败", { asset, error: String(error) });
    if (cached && ((asset !== "csi300" && asset !== "dividend") || isCsi300IntradayForDate(cached.payload.quoteTime))) {
      return { ...cached.payload, stale: true };
    }
    throw new Error("暂时无法获取当日日内行情，请稍后重试");
  }
}

const DASHBOARD_QUOTE_LABELS: Record<DashboardQuoteAsset, string> = {
  csi300: "沪深300指数",
  nasdaq: "QQQ",
  sp500: "SPY",
  dividend: "南方515450",
  bond: "国债ETF",
  gold: "黄金ETF",
};

export function parseTencentCsi300DashboardQuote(payload: string): DashboardQuote {
  const fields = payload.match(/="([^"]+)"/)?.[1]?.split("~");
  const price = Number(fields?.[3]);
  const previousClose = Number(fields?.[4]);
  const quoteTime = parseTencentQuoteTime(fields?.[30]);
  if (!fields || !Number.isFinite(price) || price <= 0 || !Number.isFinite(previousClose) || previousClose <= 0 || !quoteTime) {
    throw new Error("腾讯沪深300实时行情为空或格式不完整");
  }
  return {
    label: DASHBOARD_QUOTE_LABELS.csi300,
    price,
    previousClose,
    changePercent: (price / previousClose - 1) * 100,
    quoteTime,
    source: "腾讯证券公开行情",
    stale: false,
  };
}

async function fetchCsi300DashboardQuote(): Promise<DashboardQuote> {
  const [sinaResponse, tencentResponse] = await Promise.allSettled([
    request("https://hq.sinajs.cn/list=sh000300", { Referer: "https://finance.sina.com.cn/" }),
    request("https://qt.gtimg.cn/q=sh000300", { Referer: "https://gu.qq.com/" }),
  ]);
  if (sinaResponse.status === "fulfilled") {
    try {
      const text = new TextDecoder("gbk").decode(await sinaResponse.value.arrayBuffer());
      const fields = text.match(/="([^"]+)"/)?.[1]?.split(",");
      const price = Number(fields?.[3]);
      const previousClose = Number(fields?.[2]);
      if (fields && Number.isFinite(price) && price > 0 && Number.isFinite(previousClose) && previousClose > 0 && /^\d{4}-\d{2}-\d{2}$/.test(fields[30]) && /^\d{2}:\d{2}:\d{2}$/.test(fields[31])) {
        return {
          label: DASHBOARD_QUOTE_LABELS.csi300,
          price,
          previousClose,
          changePercent: (price / previousClose - 1) * 100,
          quoteTime: `${fields[30]} ${fields[31]}`,
          source: "新浪财经公开行情",
          stale: false,
        };
      }
    } catch (error) {
      log.warn("新浪沪深300看板行情解析失败，使用腾讯备用行情", { error: String(error) });
    }
  }
  if (tencentResponse.status === "fulfilled") {
    const text = new TextDecoder("gbk").decode(await tencentResponse.value.arrayBuffer());
    return parseTencentCsi300DashboardQuote(text);
  }
  throw new Error("新浪与腾讯沪深300实时行情均不可用");
}

async function fetchDividendDashboardQuote(): Promise<DashboardQuote> {
  const response = await request("https://qt.gtimg.cn/q=sh515450", { Referer: "https://gu.qq.com/" });
  const text = new TextDecoder("gbk").decode(await response.arrayBuffer());
  return parseTencentDividendQuote(text);
}

async function fetchDashboardQuotes(): Promise<DashboardQuotesPayload> {
  const previous = dashboardQuotesMemory?.payload;
  const quotes: DashboardQuotesPayload["quotes"] = {};
  const [csi300, nasdaq, sp500, dividend, allocation] = await Promise.allSettled([
    fetchCsi300DashboardQuote(),
    getIntradaySnapshot("nasdaq"),
    getIntradaySnapshot("sp500"),
    fetchDividendDashboardQuote(),
    fetchAllocationAssets(),
  ]);
  const intradayResults = { csi300, nasdaq, sp500, dividend } as const;
  for (const asset of ["csi300", "nasdaq", "sp500", "dividend"] as const) {
    const result = intradayResults[asset];
    if (result.status === "fulfilled") {
      quotes[asset] = {
        label: DASHBOARD_QUOTE_LABELS[asset],
        price: result.value.price,
        previousClose: result.value.previousClose,
        changePercent: result.value.changePercent,
        quoteTime: result.value.quoteTime,
        source: result.value.source,
        stale: result.value.stale,
      };
    } else if (previous?.quotes[asset]) {
      quotes[asset] = { ...previous.quotes[asset], stale: true };
    }
  }
  if (allocation.status === "fulfilled") {
    for (const asset of ["bond", "gold"] as const) {
      const quote = allocation.value.find((item) => item.key === asset);
      if (quote) {
        quotes[asset] = {
          label: `${DASHBOARD_QUOTE_LABELS[asset]} ${quote.code}`,
          price: quote.price,
          changePercent: quote.changePercent,
          quoteTime: quote.quoteTime,
          source: quote.source,
          stale: false,
        };
      } else if (previous?.quotes[asset]) {
        quotes[asset] = { ...previous.quotes[asset], stale: true };
      }
    }
  } else {
    log.warn("看板债券与黄金实时行情刷新失败", { error: String(allocation.reason) });
    for (const asset of ["bond", "gold"] as const) {
      if (previous?.quotes[asset]) quotes[asset] = { ...previous.quotes[asset], stale: true };
    }
  }
  return { fetchedAt: new Date().toISOString(), quotes };
}

/** 盘中收益预估只需要境内基准行情，避免等待美股日内接口。 */
export async function getDomesticEstimateQuotes(): Promise<Partial<Record<"csi300" | "dividend" | "bond" | "gold", { changePercent: number; quoteTime: string }>>> {
  const [csi300, dividend, allocation] = await Promise.allSettled([
    fetchCsi300DashboardQuote(),
    fetchDividendDashboardQuote(),
    fetchAllocationAssets(),
  ]);
  const quotes: Partial<Record<"csi300" | "dividend" | "bond" | "gold", { changePercent: number; quoteTime: string }>> = {};
  if (csi300.status === "fulfilled") {
    quotes.csi300 = { changePercent: csi300.value.changePercent, quoteTime: csi300.value.quoteTime };
  }
  if (dividend.status === "fulfilled") {
    quotes.dividend = { changePercent: dividend.value.changePercent, quoteTime: dividend.value.quoteTime };
  }
  if (allocation.status === "fulfilled") {
    for (const asset of allocation.value) {
      if (asset.key === "bond" || asset.key === "gold") {
        quotes[asset.key] = { changePercent: asset.changePercent, quoteTime: asset.quoteTime };
      }
    }
  }
  return quotes;
}

/** 盘中收益预估直接取新浪美股日线，避免等待较慢的主行情源。 */
export async function getEstimateUsHistory(asset: "nasdaq" | "sp500") {
  return fetchIndexSina(asset);
}

export async function getDashboardQuotes() {
  const now = Date.now();
  const cached = dashboardQuotesMemory;
  if (cached && now - cached.at < INTRADAY_CACHE_MS) return cached.payload;
  if (!dashboardQuotesInflight) {
    dashboardQuotesInflight = fetchDashboardQuotes()
      .then((payload) => {
        dashboardQuotesMemory = { at: Date.now(), payload };
        return payload;
      })
      .finally(() => { dashboardQuotesInflight = null; });
  }
  try {
    return await dashboardQuotesInflight;
  } catch (error) {
    if (cached) {
      return {
        fetchedAt: cached.payload.fetchedAt,
        quotes: Object.fromEntries(Object.entries(cached.payload.quotes).map(([asset, quote]) => [asset, { ...quote, stale: true }])),
      } as DashboardQuotesPayload;
    }
    throw error;
  }
}

async function fetchBondYield() {
  try {
    const response = await fetch("https://yield.chinabond.com.cn/cbweb-mn/yc/ycDetail?ycDefIds=2c9081e50a2f9606010a3068cae70001&&zblx=txy&&workTime=&&dxbj=&&qxlx=&&yqqxN=&&yqqxK=&&wrjxCBFlag=0&locale=zh_CN", {
      method: "POST",
      headers: { "User-Agent": "Mozilla/5.0", Referer: "https://yield.chinabond.com.cn/cbweb-mn/yield_main?locale=zh_CN" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`中债收益率返回 ${response.status}`);
    const text = await response.text();
    const match = text.match(/<td>10\.0y<\/td>[\s\S]*?<td>([\d.]+)<\/td>/);
    return match ? Number(match[1]) : null;
  } catch (error) {
    log.warn("十年期国债收益率获取失败，沪深300仅使用PE分位", { error: String(error) });
    return null;
  }
}

async function fetchIndexValuation(indexCode: string, startDate: string, endDate: string) {
  const response = await request(`https://www.csindex.com.cn/csindex-home/perf/index-perf?indexCode=${indexCode}&startDate=${startDate}&endDate=${endDate}`, { Referer: "https://www.csindex.com.cn/" });
  const json = await response.json() as { code: string; data?: { tradeDate: string; peg: number | null }[] };
  const points = (json.data ?? []).filter((point) => Number.isFinite(point.peg) && Number(point.peg) > 0);
  const latest = points.at(-1);
  if (json.code !== "200" || !latest || points.length < 100) throw new Error(`${indexCode} 官方估值历史不足`);
  const pe = Number(latest.peg);
  return { pe, percentile: points.filter((point) => Number(point.peg) <= pe).length / points.length * 100, date: `${latest.tradeDate.slice(0, 4)}-${latest.tradeDate.slice(4, 6)}-${latest.tradeDate.slice(6, 8)}`, sampleSize: points.length };
}

async function fetchValuations() {
  const end = new Date();
  const start = new Date(end.getTime() - 10 * 366 * 86_400_000);
  const date = (value: Date) => value.toISOString().slice(0, 10).replaceAll("-", "");
  const [csi300, tech, bondYield] = await Promise.all([
    fetchIndexValuation("000300", date(start), date(end)),
    fetchIndexValuation("000688", "20200101", date(end)),
    fetchBondYield(),
  ]);
  const earningsYield = 100 / csi300.pe;
  return {
    csi300: { ...csi300, lookback: "近10年", earningsYield, bondYield, equityRiskPremium: bondYield === null ? null : earningsYield - bondYield, source: "中证指数官网 PE-TTM；中债国债收益率" },
    tech: { ...tech, lookback: "指数发布以来", source: "中证指数官网 PE-TTM", proxy: "科创50仅作主动科技基金估值代理，不代表基金真实持仓估值" },
  };
}

async function fetchFx() {
  const response = await request("https://hq.sinajs.cn/list=fx_susdcny", { Referer: "https://finance.sina.com.cn/" });
  const text = new TextDecoder("gbk").decode(await response.arrayBuffer());
  const body = text.match(/="([^"]+)"/)?.[1]?.split(",");
  if (!body || !Number(body[1])) throw new Error("汇率数据为空");
  return { rate: Number(body[1]), quoteTime: `${body.at(-1)} ${body[0]}` };
}

export function parseCsi300EtfMarketValues(text: string) {
  return [...text.matchAll(/v_s[hz](\d{6})="([^"]*)"/g)].map((match) => {
    const fields = match[2].split("~");
    return {
      code: match[1],
      price: Number(fields[3]),
      marketValue: Number(fields[44]),
      tradeDate: fields[30]?.slice(0, 8) ?? "",
    };
  }).filter((point) => Number.isFinite(point.price) && point.price > 0 && Number.isFinite(point.marketValue) && point.marketValue > 0 && /^\d{8}$/.test(point.tradeDate));
}

export function resolvePenetrationQuoteDate(indexTradeDate: string, quoteDates: string[]) {
  const quoteDate = [...new Set(quoteDates.filter((date) => /^\d{8}$/.test(date)))].sort().at(-1) ?? "";
  return { quoteDate, aligned: Boolean(quoteDate) && quoteDate === indexTradeDate };
}

async function fetchCsi300Penetration() {
  const headers = { Referer: "https://www.csindex.com.cn/" };
  const [featureResponse, productsResponse] = await Promise.all([
    request("https://www.csindex.com.cn/csindex-home/indexInfo/index-feature/000300", headers),
    request("https://www.csindex.com.cn/csindex-home/index-list/queryByIndexCode/000300?indexCode=000300", headers),
  ]);
  const featureJson = await featureResponse.json() as {
    code: string;
    data?: { tradeDate?: string; calMkvSum?: string };
  };
  const productsJson = await productsResponse.json() as {
    code: string;
    data?: { productCode?: string; fundName?: string; fundType?: string; exchange?: string; aum?: string }[];
  };
  const freeFloatMarketValue = Number(featureJson.data?.calMkvSum);
  const tradeDate = featureJson.data?.tradeDate ?? "";
  const etfs = (productsJson.data ?? []).filter((product) =>
    product.fundType === "ETF" && ["上海证券交易所", "深圳证券交易所"].includes(product.exchange ?? "")
  ).map((product) => ({
    code: product.productCode ?? "",
    symbol: `${product.exchange === "上海证券交易所" ? "sh" : "sz"}${product.productCode ?? ""}`,
    name: product.fundName ?? "",
    aum: Number(product.aum || 0),
  })).filter((product) => /^\d{6}$/.test(product.code) && Number.isFinite(product.aum) && product.aum >= 0);
  if (!etfs.length) throw new Error("沪深300ETF官方产品目录为空");
  const quotesResponse = await request(`https://qt.gtimg.cn/q=${etfs.map((product) => product.symbol).join(",")}`, { Referer: "https://gu.qq.com/" });
  const quoteText = new TextDecoder("gbk").decode(await quotesResponse.arrayBuffer());
  const quotes = new Map(parseCsi300EtfMarketValues(quoteText).map((quote) => [quote.code, quote]));
  const { quoteDate, aligned } = resolvePenetrationQuoteDate(tradeDate, [...quotes.values()].map((quote) => quote.tradeDate));
  const quotedEtfs = etfs.map((product) => ({ ...product, ...quotes.get(product.code) })).filter((product) =>
    Number.isFinite(Number(product.marketValue)) && Number(product.marketValue) > 0 && product.tradeDate === quoteDate
  );
  const headEtfs = [...quotedEtfs].sort((a, b) => Number(b.marketValue) - Number(a.marketValue)).slice(0, 4);
  const etfMarketValue = headEtfs.reduce((sum, product) => sum + Number(product.marketValue), 0);
  if (featureJson.code !== "200" || productsJson.code !== "200" || !/^\d{8}$/.test(tradeDate) || !/^\d{8}$/.test(quoteDate) || !Number.isFinite(freeFloatMarketValue) || freeFloatMarketValue <= 0 || headEtfs.length !== 4 || !Number.isFinite(etfMarketValue) || etfMarketValue <= 0) {
    throw new Error("头部沪深300ETF总市值或指数特征数据不完整");
  }
  return {
    ratio: etfMarketValue / freeFloatMarketValue * 100,
    etfMarketValue,
    freeFloatMarketValue,
    etfCount: headEtfs.length,
    totalEtfCount: quotedEtfs.length,
    topFunds: headEtfs.map((product) => ({
      code: product.code,
      name: product.name,
      aum: product.aum,
      marketValue: Number(product.marketValue),
    })),
    tradeDate: `${quoteDate.slice(0, 4)}-${quoteDate.slice(4, 6)}-${quoteDate.slice(6, 8)}`,
    indexTradeDate: `${tradeDate.slice(0, 4)}-${tradeDate.slice(4, 6)}-${tradeDate.slice(6, 8)}`,
    aligned,
    source: `ETF总市值取腾讯行情最新价×总份额，按总市值选前4只；指数自由流通市值取中证指数官网；${aligned ? "两项日期一致" : "当前为跨日参考，不写入正式历史"}；AUM仅作参考`, 
  };
}

function normalizePenetrationPoint(value: unknown): Csi300PenetrationPoint | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  const date = typeof candidate.date === "string"
    ? candidate.date
    : typeof candidate.tradeDate === "string" ? candidate.tradeDate : "";
  const ratio = Number(candidate.ratio);
  const etfMarketValue = Number(candidate.etfMarketValue);
  const freeFloatMarketValue = Number(candidate.freeFloatMarketValue);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsedDate = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) return null;
  if (![ratio, etfMarketValue, freeFloatMarketValue].every(Number.isFinite)) return null;
  if (ratio < 0 || etfMarketValue <= 0 || freeFloatMarketValue <= 0) return null;
  return {
    date,
    ratio,
    etfMarketValue,
    freeFloatMarketValue,
    indexTradeDate: typeof candidate.indexTradeDate === "string" ? candidate.indexTradeDate : undefined,
    aligned: typeof candidate.aligned === "boolean" ? candidate.aligned : undefined,
  };
}

export function mergePenetrationHistory(
  stored: unknown,
  current?: Csi300Penetration | Csi300PenetrationPoint,
): Csi300PenetrationPoint[] {
  const points = new Map<string, Csi300PenetrationPoint>();
  const candidates = [
    ...(Array.isArray(stored) ? stored : []),
    ...(current ? [current] : []),
  ];
  candidates.forEach((candidate) => {
    const point = normalizePenetrationPoint(candidate);
    if (point) points.set(point.date, point);
  });
  return [...points.values()].sort((a, b) => a.date.localeCompare(b.date));
}

// 静态AUM与实时总市值不是同一口径；保留旧记录，但用新序列避免拼接出虚假的历史跳变。
// market_snapshots.snapshot_key 为 varchar(32)，存储键必须控制在字段长度内。
export const PENETRATION_HISTORY_KEY = "csi300-etf-penetration-mv-v2";
const LEGACY_PENETRATION_HISTORY_KEY = "csi300-penetration-history-market-value-v2";

async function syncPenetrationHistory(
  current: Csi300Penetration | undefined,
  previousHistory: Csi300PenetrationPoint[],
) {
  let stored: unknown = [];
  try {
    const rows = await getDb().select({ payload: marketSnapshots.payload }).from(marketSnapshots)
      .where(inArray(marketSnapshots.snapshotKey, [PENETRATION_HISTORY_KEY, LEGACY_PENETRATION_HISTORY_KEY]));
    stored = rows.flatMap((row) => {
      const parsed = JSON.parse(row.payload) as unknown;
      return Array.isArray(parsed) ? parsed : [parsed];
    });
  } catch (error) {
    log.warn("ETF穿透率历史读取失败，保留内存中的真实快照", { error: String(error) });
    return mergePenetrationHistory(previousHistory, current);
  }
  const storedHistory = mergePenetrationHistory(stored);
  const history = mergePenetrationHistory(
    [...storedHistory, ...previousHistory],
    current,
  );
  if (current && JSON.stringify(history) !== JSON.stringify(storedHistory)) {
    try {
      await getDb().insert(marketSnapshots).values({
        snapshotKey: PENETRATION_HISTORY_KEY,
        payload: JSON.stringify(history),
        fetchedAt: new Date(),
      }).onDuplicateKeyUpdate({
        set: { payload: JSON.stringify(history), fetchedAt: new Date() },
      });
    } catch (error) {
      log.warn("ETF穿透率历史保存失败，本次仍展示已核验快照", { error: String(error) });
    }
  }
  return history;
}

async function fetchFresh(previous: MarketPayload | null = null): Promise<MarketPayload> {
  const results = await Promise.allSettled([
    fetchFunds(), fetchUsIndex("nasdaq"), fetchUsIndex("sp500"), fetchCsi300(), fetchValuations(), fetchFx(), fetchAllocationAssets(), fetchCsi300Penetration(), fetchDividend(),
  ]);
  const names = ["ETF与基金净值", "QQQ行情", "SPY行情", "沪深300行情", "指数估值", "汇率", "配置参考行情", "ETF穿透率", "南方515450行情"];
  let hasStaleComponents = false;
  const staleComponents: string[] = [];
  const resolve = <T,>(index: number, fallback: T | undefined): T => {
    const result = results[index];
    if (result.status === "fulfilled") return result.value as T;
    log.warn(`${names[index]}刷新失败${fallback ? "，保留该模块最近快照" : ""}`, { error: String(result.reason) });
    if (fallback !== undefined) {
      hasStaleComponents = true;
      staleComponents.push(names[index]);
      return fallback;
    }
    throw result.reason;
  };
  const funds = resolve(0, previous?.funds);
  const index = preferNewerHistory(resolve(1, previous?.index), previous?.index);
  const sp500 = preferNewerHistory(resolve(2, previous?.sp500), previous?.sp500);
  const csi300 = preferNewerHistory(resolve(3, previous?.csi300), previous?.csi300);
  const valuations = resolve(4, previous?.valuations);
  const fx = resolve(5, previous?.fx);
  const assets = resolve(6, previous?.assets);
  const penetrationResult = results[7];
  let csi300Penetration = previous?.csi300Penetration;
  if (penetrationResult.status === "fulfilled") {
    csi300Penetration = penetrationResult.value;
  } else {
    log.warn(`ETF穿透率刷新失败${csi300Penetration ? "，保留该模块最近快照" : "，本次不展示"}`, { error: String(penetrationResult.reason) });
    if (csi300Penetration) {
      hasStaleComponents = true;
      staleComponents.push(names[7]);
    }
  }
  const csi300PenetrationHistory = await syncPenetrationHistory(
    penetrationResult.status === "fulfilled" && penetrationResult.value.aligned !== false ? penetrationResult.value : undefined,
    previous?.csi300PenetrationHistory ?? [],
  );
  const dividendResult = results[8];
  let dividend = previous?.dividend;
  if (dividendResult.status === "fulfilled") {
    dividend = preferNewerHistory(dividendResult.value, previous?.dividend);
  } else {
    log.warn(`南方515450行情刷新失败${dividend ? "，保留该模块最近快照" : "，本次不展示；其他资产继续更新"}`, { error: String(dividendResult.reason) });
    if (dividend) {
      hasStaleComponents = true;
      staleComponents.push(names[8]);
    }
  }
  const fetchedAt = new Date().toISOString();
  return {
    fetchedAt,
    funds,
    index,
    sp500,
    csi300,
    dividend,
    valuations,
    fx,
    assets,
    csi300Penetration,
    csi300PenetrationHistory,
    sources: [
      { name: "ETF 场内行情", status: "ok", detail: "新浪财经公开行情" },
      { name: "基金单位净值", status: "ok", detail: "东方财富基金公开数据" },
      { name: "QQQ 日线与行情", status: "ok", detail: index.source },
      { name: "SPY 日线与行情", status: "ok", detail: sp500.source },
      { name: "沪深300指数日线", status: "ok", detail: csi300.source },
      ...(dividend ? [{ name: "南方红利低波50ETF", status: "ok" as const, detail: dividend.source }] : []),
      { name: "估值与股债收益差", status: "ok", detail: "中证指数 PE-TTM；中债10年期国债收益率" },
      { name: "美元兑人民币", status: "ok", detail: "新浪财经公开行情" },
      { name: "多资产配置参考", status: "ok", detail: "沪深300ETF、黄金ETF、国债ETF" },
      { name: "头部沪深300ETF穿透率", status: "ok", detail: "总市值前4只ETF合计市值与指数自由流通市值；逐日真实行情快照积累" },
    ],
    hasStaleComponents,
    staleComponents,
  };
}

async function saveSnapshot(payload: MarketPayload) {
  try {
    await getDb().insert(marketSnapshots).values({
      snapshotKey: "latest",
      payload: JSON.stringify(payload),
      fetchedAt: new Date(payload.fetchedAt),
    }).onDuplicateKeyUpdate({
      set: { payload: JSON.stringify(payload), fetchedAt: new Date(payload.fetchedAt) },
    });
  } catch (error) {
    log.warn("市场快照保存失败", { error: String(error) });
  }
}

async function readSnapshot(): Promise<MarketPayload | null> {
  try {
    const row = await getDb().query.marketSnapshots.findFirst({
      where: (table, { eq }) => eq(table.snapshotKey, "latest"),
    });
    return row ? JSON.parse(row.payload) as MarketPayload : null;
  } catch (error) {
    log.warn("市场快照读取失败", { error: String(error) });
    return null;
  }
}

export async function getPenetrationSnapshot() {
  const cached = memory?.payload ?? await readSnapshot();
  const history = await syncPenetrationHistory(undefined, cached?.csi300PenetrationHistory ?? []);
  if (cached || history.length > 0) {
    return { current: cached?.csi300Penetration, history };
  }
  const fresh = await getMarketSnapshot();
  return {
    current: fresh.csi300Penetration,
    history: fresh.csi300PenetrationHistory,
  };
}

export async function getMarketSnapshot(force = false) {
  const now = Date.now();
  if (!force && memory && now - memory.at < CACHE_MS) return { ...memory.payload, stale: Boolean(memory.payload.hasStaleComponents) };
  if (force && memory && now - memory.at < 10_000) return { ...memory.payload, stale: Boolean(memory.payload.hasStaleComponents) };
  const previous = memory?.payload ?? await readSnapshot();
  if (!inflight) {
    inflight = fetchFresh(previous)
      .then(async (payload) => {
        memory = { at: Date.now(), payload };
        await saveSnapshot(payload);
        return payload;
      })
      .finally(() => { inflight = null; });
  }
  try {
    const payload = await inflight;
    return { ...payload, stale: Boolean(payload.hasStaleComponents) };
  } catch (error) {
    log.error("市场数据刷新失败", { error: String(error) });
    const cached = memory?.payload ?? await readSnapshot();
    if (cached) return { ...cached, stale: true };
    throw new Error("暂时无法获取市场数据，请稍后重试");
  }
}

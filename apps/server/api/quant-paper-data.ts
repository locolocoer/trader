import { QUANT_ASSETS, type QuantAssetCode, type QuantHistory, type QuantValues } from "@trader/shared/contracts/quant-paper";
import { shanghaiDay } from "./quant-paper-engine";

interface DailyBar {
  date: string;
  close: number;
  high: number;
  low: number;
}

interface CachedQuantHistory {
  value: QuantHistory;
  raw: Record<QuantAssetCode, DailyBar[]>;
  savedAt: number;
}

let cache: CachedQuantHistory | null = null;
let inFlight: Promise<CachedQuantHistory> | null = null;
const CACHE_MS = 10 * 60 * 1000;
const MIN_BARS = 800;
const HISTORY_START = "2014-01-01";

async function requestJson(url: string, referer: string) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36",
      Referer: referer,
      Accept: "application/json,text/plain,*/*",
    },
    signal: AbortSignal.timeout(18_000),
  });
  if (!response.ok) throw new Error(`行情源返回 ${response.status}`);
  return response.json() as Promise<unknown>;
}

function validBars(bars: DailyBar[]) {
  const unique = new Map<string, DailyBar>();
  for (const bar of bars) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(bar.date) && [bar.close, bar.high, bar.low].every((value) => Number.isFinite(value) && value > 0)) {
      unique.set(bar.date, bar);
    }
  }
  return [...unique.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function previousCalendarDay(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day - 1)).toISOString().slice(0, 10);
}

async function fetchTencent(symbol: string): Promise<DailyBar[]> {
  const collected: DailyBar[] = [];
  let end = shanghaiDay();
  // 腾讯单次最多返回约640根；向前翻页以覆盖m11所需756日窗口及此前状态。
  for (let page = 0; page < 5; page += 1) {
    const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${symbol},day,${HISTORY_START},${end},640,qfq`;
    const payload = await requestJson(url, "https://gu.qq.com/") as {
      data?: Record<string, { qfqday?: unknown[][]; day?: unknown[][] }>;
    };
    const node = payload?.data?.[symbol];
    const rows = node?.qfqday ?? node?.day;
    if (!Array.isArray(rows) || !rows.length) {
      if (page === 0) throw new Error(`${symbol} 腾讯前复权日线为空`);
      break;
    }
    collected.push(...rows.map((row: unknown[]) => ({
      date: String(row[0]),
      close: Number(row[2]),
      high: Number(row[3]),
      low: Number(row[4]),
    })));
    const earliest = String(rows[0][0]);
    if (earliest <= HISTORY_START || rows.length < 640) break;
    end = previousCalendarDay(earliest);
  }
  return validBars(collected);
}

async function fetchSina(symbol: string): Promise<DailyBar[]> {
  const url = `https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=${symbol}&scale=240&ma=no&datalen=2000`;
  const payload = await requestJson(url, "https://finance.sina.com.cn/");
  if (!Array.isArray(payload)) throw new Error(`${symbol} 新浪备用日线为空`);
  return validBars(payload.map((row) => ({
    date: String(row.day).slice(0, 10),
    close: Number(row.close),
    high: Number(row.high),
    low: Number(row.low),
  })));
}

async function fetchAsset(symbol: string) {
  try {
    const bars = await fetchTencent(symbol);
    if (bars.length < MIN_BARS) throw new Error(`${symbol} 有效日线不足${MIN_BARS}根`);
    return { bars, source: "腾讯前复权日线" };
  } catch (tencentError) {
    const bars = await fetchSina(symbol);
    if (bars.length < MIN_BARS) throw tencentError;
    return { bars, source: "新浪备用日线" };
  }
}

function alignHistory(raw: Record<QuantAssetCode, DailyBar[]>, source: string, fetchedAt: string): QuantHistory {
  const dates = [...new Set(QUANT_ASSETS.flatMap((asset) => raw[asset.code].map((bar) => bar.date)))].sort();
  const maps = Object.fromEntries(QUANT_ASSETS.map((asset) => [asset.code, new Map(raw[asset.code].map((bar) => [bar.date, bar]))])) as Record<QuantAssetCode, Map<string, DailyBar>>;
  const lastClose = Object.fromEntries(QUANT_ASSETS.map((asset) => [asset.code, Number.NaN])) as QuantValues;
  const lastHigh = { ...lastClose };
  const lastLow = { ...lastClose };
  const alignedDates: string[] = [];
  const close: QuantValues[] = [];
  const high: QuantValues[] = [];
  const low: QuantValues[] = [];
  for (const date of dates) {
    for (const asset of QUANT_ASSETS) {
      const bar = maps[asset.code].get(date);
      if (bar) {
        lastClose[asset.code] = bar.close;
        lastHigh[asset.code] = bar.high;
        lastLow[asset.code] = bar.low;
      }
    }
    if (QUANT_ASSETS.every((asset) => Number.isFinite(lastClose[asset.code]) && Number.isFinite(lastHigh[asset.code]) && Number.isFinite(lastLow[asset.code]))) {
      alignedDates.push(date);
      close.push({ ...lastClose });
      high.push({ ...lastHigh });
      low.push({ ...lastLow });
    }
  }
  if (alignedDates.length < MIN_BARS) throw new Error(`六只ETF对齐后的有效日线不足${MIN_BARS}根，暂不运行双轨模型`);
  return { dates: alignedDates, close, high, low, source, fetchedAt };
}

async function downloadHistory(): Promise<CachedQuantHistory> {
  const results = await Promise.all(QUANT_ASSETS.map(async (asset) => ({ asset, result: await fetchAsset(asset.symbol) })));
  const raw = Object.fromEntries(results.map(({ asset, result }) => [asset.code, result.bars])) as Record<QuantAssetCode, DailyBar[]>;
  const sources = [...new Set(results.map(({ result }) => result.source))];
  const fetchedAt = new Date().toISOString();
  const value = alignHistory(raw, sources.join("＋"), fetchedAt);
  return { value, raw, savedAt: Date.now() };
}

export async function getQuantHistory(force = false): Promise<CachedQuantHistory> {
  if (!force && cache && Date.now() - cache.savedAt < CACHE_MS) return cache;
  if (!force && inFlight) return inFlight;
  inFlight = downloadHistory()
    .then((result) => {
      cache = result;
      return result;
    })
    .catch((error) => {
      if (cache) return cache;
      throw error;
    })
    .finally(() => { inFlight = null; });
  return inFlight;
}

import type {
  FundDashboard,
  FundEstimateBenchmark,
  FundEstimateConfidence,
  FundEstimateItem,
  FundEstimatesPayload,
  FundInfo,
} from "@trader/shared/contracts/fund";
import type { MarketHistory } from "@trader/shared/contracts/market";
import { getFundDashboard } from "./fund-service";
import { getDomesticEstimateQuotes, getEstimateUsHistory } from "./market";

export type FundEstimateBenchmarkQuote = {
  changePercent: number;
  quoteTime: string;
};

type EstimateBenchmarkSpec = {
  benchmark: FundEstimateBenchmark;
  benchmarkLabel: string;
  confidence: FundEstimateConfidence;
};

const BENCHMARK_LABELS: Record<FundEstimateBenchmark, string> = {
  nasdaq: "QQQ（纳指100）",
  sp500: "SPY（标普500）",
  csi300: "沪深300",
  chip: "芯片ETF 159995",
  dividend: "南方515450",
  bond: "国债ETF 511010",
  gold: "黄金ETF 518880",
};

const US_BENCHMARKS = ["nasdaq", "sp500"] as const;
const DOMESTIC_QUOTE_BENCHMARKS = ["csi300", "dividend", "bond", "gold"] as const;

/** 把基金映射到盘中行情代理；只有名称/分类能明确对应基准时才标记为指数预估。 */
export function resolveFundEstimateBenchmark(fund: Pick<FundInfo, "name" | "category" | "allocationKey">): EstimateBenchmarkSpec | null {
  const name = fund.name;
  const text = `${name} ${fund.category}`;
  const spec = (benchmark: FundEstimateBenchmark, confidence: FundEstimateConfidence): EstimateBenchmarkSpec => ({
    benchmark,
    benchmarkLabel: BENCHMARK_LABELS[benchmark],
    confidence,
  });

  if (/纳斯达克科技|纳指科技/.test(name)) return spec("nasdaq", "reference");
  if (/纳斯达克100|纳指100/.test(name)) return spec("nasdaq", "index");
  if (/标普500/.test(name)) return spec("sp500", /等权/.test(name) ? "reference" : "index");
  if (/沪深300/.test(name)) return spec("csi300", "index");
  if (/半导体芯片|国证半导体/.test(name)) return spec("chip", "index");
  if (/红利.*低波|低波.*红利/.test(name)) return spec("dividend", "index");
  if (/黄金/.test(name)) return spec("gold", "index");
  if (/债券|稳悦/.test(text) || fund.allocationKey === "bond") return spec("bond", "reference");
  if (/全球精选|全球/.test(name)) return spec("nasdaq", "reference");
  if (/互联科技|成长优选|科技/.test(name)) return spec("csi300", "reference");

  switch (fund.allocationKey) {
    case "nasdaq": return spec("nasdaq", "reference");
    case "sp500": return spec("sp500", "reference");
    case "csi300": return spec("csi300", "reference");
    case "dividend": return spec("dividend", "reference");
    case "gold": return spec("gold", "reference");
    case "tech": return spec("csi300", "reference");
    default: return null;
  }
}

/**
 * 生成每只基金的盘中预估收益。这里不按正式收益筛选：客户端会按
 * fundDashboard 的最新账户日覆盖，保证页面缓存与预估快照来自同一视图。
 */
export function buildFundEstimatesPayload(
  dashboard: FundDashboard,
  benchmarkQuotes: Partial<Record<FundEstimateBenchmark, FundEstimateBenchmarkQuote>>,
): FundEstimatesPayload {
  const items: Record<string, FundEstimateItem> = {};
  let totalEstimatedProfit = 0;
  for (const position of dashboard.positions) {
    if (!(position.shares > 0) || !(position.marketValue > 0)) continue;
    const fund = dashboard.funds.find((item) => item.code === position.code);
    if (!fund) continue;
    const latestPoint = dashboard.fundPerformance[position.code]?.points.at(-1) ?? null;
    if (!latestPoint) continue;
    const spec = resolveFundEstimateBenchmark(fund);
    if (!spec) continue;
    const quote = benchmarkQuotes[spec.benchmark];
    if (!quote || !Number.isFinite(quote.changePercent)) continue;
    const estimatedProfit = position.marketValue * quote.changePercent / 100;
    items[position.code] = {
      code: position.code,
      accountDate: dashboard.asOf,
      estimatedProfit,
      estimatedReturn: quote.changePercent / 100,
      benchmark: spec.benchmark,
      benchmarkLabel: spec.benchmarkLabel,
      confidence: spec.confidence,
      quoteTime: quote.quoteTime,
    };
    totalEstimatedProfit += estimatedProfit;
  }
  return {
    asOf: dashboard.asOf,
    generatedAt: new Date().toISOString(),
    items,
    estimatedCount: Object.keys(items).length,
    totalEstimatedProfit,
  };
}

function previousWeekday(date: string): string {
  const ms = Date.parse(`${date}T00:00:00Z`);
  let cursor = ms - 86_400_000;
  while (true) {
    const weekday = new Date(cursor).getUTCDay();
    if (weekday !== 0 && weekday !== 6) return new Date(cursor).toISOString().slice(0, 10);
    cursor -= 86_400_000;
  }
}

function isWeekend(date: string): boolean {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return weekday === 0 || weekday === 6;
}

function nextWeekday(date: string): string {
  let cursor = Date.parse(`${date}T00:00:00Z`);
  while (true) {
    cursor += 86_400_000;
    const weekday = new Date(cursor).getUTCDay();
    if (weekday !== 0 && weekday !== 6) return new Date(cursor).toISOString().slice(0, 10);
  }
}

export function lastCompletedUsSession(history: Pick<MarketHistory, "history">, today: string): { date: string; changePercent: number } | null {
  const points = [...history.history].sort((left, right) => left.date.localeCompare(right.date));
  let index = points.length - 1;
  while (index >= 0 && points[index].date >= today) index -= 1;
  if (index < 1) return null;
  const latest = points[index];
  if (latest.date !== previousWeekday(today)) return null;
  const previous = points[index - 1];
  if (!(previous.value > 0)) return null;
  return { date: latest.date, changePercent: (latest.value / previous.value - 1) * 100 };
}

export function latestUsSessionBefore(history: Pick<MarketHistory, "history">, today: string): { date: string; changePercent: number } | null {
  const points = [...history.history].sort((left, right) => left.date.localeCompare(right.date));
  let index = points.length - 1;
  while (index >= 0 && points[index].date >= today) index -= 1;
  if (index < 1) return null;
  const latest = points[index];
  const gapDays = (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${latest.date}T00:00:00Z`)) / 86_400_000;
  if (!(gapDays > 0) || gapDays > 4) return null;
  const previous = points[index - 1];
  if (!(previous.value > 0)) return null;
  return { date: latest.date, changePercent: (latest.value / previous.value - 1) * 100 };
}

let chipQuoteMemory: { at: number; quote: FundEstimateBenchmarkQuote | null } | null = null;

async function getChipBenchmarkQuote(): Promise<FundEstimateBenchmarkQuote | null> {
  if (chipQuoteMemory && Date.now() - chipQuoteMemory.at < 15_000) return chipQuoteMemory.quote;
  let quote: FundEstimateBenchmarkQuote | null = null;
  try {
    const response = await fetch("https://qt.gtimg.cn/q=sz159995", {
      headers: { Referer: "https://gu.qq.com/", "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = new TextDecoder("gbk").decode(await response.arrayBuffer());
    const fields = text.match(/v_sz159995="([^"]+)"/)?.[1]?.split("~");
    const price = Number(fields?.[3]);
    const previousClose = Number(fields?.[4]);
    const match = fields?.[30]?.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
    if (!match || !Number.isFinite(price) || price <= 0 || !Number.isFinite(previousClose) || previousClose <= 0) {
      throw new Error("芯片ETF行情为空");
    }
    quote = {
      changePercent: (price / previousClose - 1) * 100,
      quoteTime: `${match[1]}-${match[2]}-${match[3]} ${match[4]}:${match[5]}:${match[6]}`,
    };
  } catch {
    quote = null;
  }
  chipQuoteMemory = { at: Date.now(), quote };
  return quote;
}

function quoteDate(quote: { quoteTime: string } | undefined): string | null {
  return quote?.quoteTime.slice(0, 10) || null;
}

/**
 * 盘中预估只在 A 股交易日、对应基准行情可用时生成。
 * - 境内基准必须是当日行情；
 * - 美股基准取“今天之前最近一个交易日”的完整收盘涨跌（对应 QDII 的下一账户日）。
 * 休市、行情缺失或没有可靠基准时不返回该基金的预估。
 */
export async function getFundEstimates(userId: number): Promise<FundEstimatesPayload> {
  const [dashboard, domesticQuotesResult] = await Promise.allSettled([
    getFundDashboard(userId),
    getDomesticEstimateQuotes(),
  ]);
  if (dashboard.status !== "fulfilled") throw dashboard.reason;
  const data = dashboard.value;
  const today = data.asOf;
  const domesticQuotes = domesticQuotesResult.status === "fulfilled" ? domesticQuotesResult.value : null;
  const benchmarkQuotes: Partial<Record<FundEstimateBenchmark, FundEstimateBenchmarkQuote>> = {};
  const empty = { asOf: today, generatedAt: new Date().toISOString(), items: {}, estimatedCount: 0, totalEstimatedProfit: 0 };
  const pendingSpecs = data.positions
    .filter((position) => position.shares > 0 && position.marketValue > 0)
    .map((position) => {
      const fund = data.funds.find((item) => item.code === position.code);
      return fund ? resolveFundEstimateBenchmark(fund) : null;
    })
    .filter((spec): spec is EstimateBenchmarkSpec => spec !== null);
  const needed = new Set(pendingSpecs.map((spec) => spec.benchmark));

  const domesticQuoteToday = DOMESTIC_QUOTE_BENCHMARKS.some((key) => quoteDate(domesticQuotes?.[key]) === today);
  if (!domesticQuoteToday) {
    if (!isWeekend(today)) return empty;
    const nextDate = nextWeekday(today);
    const nextQuotes: Partial<Record<FundEstimateBenchmark, FundEstimateBenchmarkQuote>> = {};
    let nextQuoteTime = "";
    await Promise.all(US_BENCHMARKS.filter((key) => needed.has(key)).map((key) => getEstimateUsHistory(key).then((history) => {
      const session = latestUsSessionBefore(history, today);
      if (!session) return;
      const quote = { changePercent: session.changePercent, quoteTime: `${session.date} 美股收盘` };
      nextQuotes[key] = quote;
      if (!nextQuoteTime) nextQuoteTime = quote.quoteTime;
    }).catch(() => undefined)));
    if (!nextQuoteTime) return empty;
    const next = buildFundEstimatesPayload({ ...data, asOf: nextDate }, nextQuotes);
    if (next.estimatedCount === 0) return empty;
    return {
      ...empty,
      nextTradingDay: {
        accountDate: nextDate,
        quoteTime: nextQuoteTime,
        items: next.items,
        estimatedCount: next.estimatedCount,
        totalEstimatedProfit: next.totalEstimatedProfit,
      },
    };
  }

  for (const key of DOMESTIC_QUOTE_BENCHMARKS) {
    const quote = domesticQuotes?.[key];
    if (quote && quoteDate(quote) === today && Number.isFinite(quote.changePercent)) {
      benchmarkQuotes[key] = { changePercent: quote.changePercent, quoteTime: quote.quoteTime };
    }
  }

  const tasks: Promise<void>[] = [];
  if (needed.has("chip")) {
    tasks.push(getChipBenchmarkQuote().then((quote) => {
      if (quote && quoteDate(quote) === today) benchmarkQuotes.chip = quote;
    }).catch(() => undefined));
  }
  for (const key of US_BENCHMARKS) {
    if (!needed.has(key)) continue;
    tasks.push(getEstimateUsHistory(key).then((history) => {
      const session = lastCompletedUsSession(history, today);
      if (session) {
        benchmarkQuotes[key] = {
          changePercent: session.changePercent,
          quoteTime: `${session.date} 美股收盘`,
        };
      }
    }).catch(() => undefined));
  }
  await Promise.all(tasks);

  return buildFundEstimatesPayload(data, benchmarkQuotes);
}

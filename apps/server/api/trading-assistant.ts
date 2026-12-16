import { generateObject } from "ai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { z } from "zod";
import { getMarketSnapshot } from "./market";
import { getIntelligence } from "./news";
import { classifyAiError, listModels } from "./ai/client";
import { log } from "./lib/logger";
import { buildQuantForecast, type AssistantAssetKey, type PricePoint, type QuantForecast } from "./trading-model";

type AssistantNews = {
  id: string;
  title: string;
  summary: string;
  url: string;
  publishedAt: string;
  source: string;
  topic: "csi300" | "nasdaq" | "tech" | "macro";
};

type AssetResult = ({ status: "ok" } & QuantForecast) | {
  status: "unavailable";
  key: AssistantAssetKey;
  name: string;
  proxy: string;
  message: string;
};

type AiAssetView = {
  key: AssistantAssetKey;
  action: "add" | "hold" | "reduce" | "wait";
  thesis: string;
  risk: string;
  confidence: "low" | "medium" | "high";
  newsIds: string[];
};

type AiReview = {
  overallStance: "supportive" | "neutral" | "cautious";
  marketSummary: string;
  risks: string[];
  nextReview: string;
  assetViews: AiAssetView[];
};

export type TradingAssistantPayload = {
  fetchedAt: string;
  modelVersion: "knn-analog-v1";
  horizonDays: 20;
  assets: AssetResult[];
  news: AssistantNews[];
  newsStatus: { topic: string; status: "ok" | "error"; detail: string }[];
  ai: ({ status: "ok"; analyzedAt: string; model: string } & AiReview) | {
    status: "unavailable";
    analyzedAt: null;
    message: string;
  };
  disclaimer: string;
};

const ASSETS: { key: AssistantAssetKey; name: string; proxy: string }[] = [
  { key: "csi300", name: "沪深300", proxy: "沪深300指数" },
  { key: "nasdaq", name: "纳指100", proxy: "QQQ（纳指100参考）" },
  { key: "tech", name: "其他科技", proxy: "嘉实科技创新007343净值" },
  { key: "bond", name: "债券基金", proxy: "国债ETF 511010" },
  { key: "gold", name: "黄金", proxy: "黄金ETF 518880" },
];
const CACHE_MS = 5 * 60_000;
const MANUAL_CACHE_MS = 10 * 60_000;
let memory: { at: number; payload: TradingAssistantPayload } | null = null;
let inflight: Promise<TradingAssistantPayload> | null = null;

async function request(url: string, referer: string) {
  const response = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0", Referer: referer },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`历史行情源返回 ${response.status}`);
  return response;
}

async function fetchEtfHistory(symbol: string, name: string): Promise<{ history: PricePoint[]; source: string }> {
  const response = await request(`https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=${symbol}&scale=240&ma=no&datalen=1500`, "https://finance.sina.com.cn/");
  const points = await response.json() as { day: string; close: string }[];
  const history = points.map((point) => ({ date: point.day, value: Number(point.close) })).filter((point) => Number.isFinite(point.value));
  if (!history.length) throw new Error(`${name}历史行情为空`);
  return { history, source: "新浪财经公开日线" };
}

export function parseTechFundHistory(source: string): PricePoint[] {
  const match = source.match(/var\s+Data_netWorthTrend\s*=\s*(\[[\s\S]*?\]);/);
  if (!match) return [];
  try {
    const points = JSON.parse(match[1]) as { x: number; y: number }[];
    const dateFormatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    return points.map((point) => ({
      date: dateFormatter.format(new Date(point.x)),
      value: Number(point.y),
    })).filter((point) => Number.isFinite(point.value) && point.value > 0);
  } catch {
    return [];
  }
}

async function fetchTechFundHistory(): Promise<{ history: PricePoint[]; source: string }> {
  const response = await request("https://fund.eastmoney.com/pingzhongdata/007343.js", "https://fund.eastmoney.com/007343.html");
  const history = parseTechFundHistory(await response.text());
  if (!history.length) throw new Error("科技基金历史净值不足");
  return { history, source: "东方财富基金历史净值" };
}

const reviewSchema = z.object({
  overallStance: z.enum(["supportive", "neutral", "cautious"]),
  marketSummary: z.string(),
  risks: z.array(z.string()).min(2).max(4),
  nextReview: z.string(),
  assetViews: z.array(z.object({
    key: z.enum(["csi300", "nasdaq", "tech", "bond", "gold"]),
    action: z.enum(["add", "hold", "reduce", "wait"]),
    thesis: z.string(),
    risk: z.string(),
    confidence: z.enum(["low", "medium", "high"]),
    newsIds: z.array(z.string()).max(4),
  })).min(1).max(5),
});

export async function analyzeTradingAssistant(input: {
  forecasts: QuantForecast[];
  news: AssistantNews[];
  valuations: unknown;
}) {
  const { defaultModelId } = await listModels();
  const kimiGw = createOpenAICompatible({
    name: "kimi-gw",
    baseURL: process.env.KIMI_AGENTGW_BASE_URL!,
    apiKey: process.env.KIMI_AGENTGW_API_KEY!,
    supportsStructuredOutputs: true,
  });
  const { object } = await generateObject({
    model: kimiGw(defaultModelId),
    schema: reviewSchema,
    system: "你是审慎的多资产交易研究助手。输入包含真实历史相似路径模型的20交易日统计与实时新闻。AI负责复核和解释，不得把概率说成确定涨跌，不得承诺收益，不得给出具体买卖金额或目标价，不得建议满仓、清仓或自动下单。只分析输入中实际出现的资产，不得补造缺失资产的数据。add表示可研究分批增配，hold表示维持观察，reduce表示可研究降低风险敞口，wait表示证据冲突暂缓。必须说明主要反例，区分量化结果和新闻推断。newsIds只能使用输入中的真实新闻id；没有新闻依据时返回空数组。所有输出使用简洁中文，不夹带英文。",
    prompt: JSON.stringify({
      asOf: new Date().toISOString(),
      method: "历史相似路径模型；概率、收益区间和滚动回测均来自真实历史，不是未来价格曲线",
      forecasts: input.forecasts,
      valuations: input.valuations,
      news: input.news.slice(0, 18),
    }),
    abortSignal: AbortSignal.timeout(60_000),
  });
  return { review: object, model: defaultModelId };
}

export function tradingAssistantAiErrorMessage(error: unknown) {
  const classified = classifyAiError(error);
  if (classified.name === "AiUnavailable") return "AI额度或会员权益不可用，请管理员充值；量化预测和交易规则仍可使用";
  if (classified.name === "AiMisconfigured") return "AI配置异常，需重新部署；量化预测和交易规则仍可使用";
  if (classified.name === "ContentRejected") return "本次研究内容无法由AI复核，已保留量化预测";
  if (classified.name === "AiInvalidRequest") return "AI请求参数异常，已保留量化预测";
  return "AI服务暂时不可用，请稍后手动重试；不会自动重复计费，量化预测仍可使用";
}

async function fetchFreshAssistant(): Promise<TradingAssistantPayload> {
  const [market, intelligence, techHistory, bondHistory, goldHistory] = await Promise.all([
    getMarketSnapshot(false),
    getIntelligence(false),
    fetchTechFundHistory().catch(() => ({ history: [], source: "科技基金历史净值暂不可用" })),
    fetchEtfHistory("sh511010", "国债ETF").catch(() => ({ history: [], source: "国债ETF历史行情暂不可用" })),
    fetchEtfHistory("sh518880", "黄金ETF").catch(() => ({ history: [], source: "黄金ETF历史行情暂不可用" })),
  ]);
  const histories: Record<AssistantAssetKey, { history: PricePoint[]; source: string }> = {
    csi300: { history: market.csi300.history, source: market.csi300.source },
    nasdaq: { history: market.index.history, source: market.index.source },
    tech: techHistory,
    bond: bondHistory,
    gold: goldHistory,
  };
  const assets: AssetResult[] = ASSETS.map((asset) => {
    try {
      return {
        status: "ok",
        ...buildQuantForecast(asset.key, asset.name, asset.proxy, histories[asset.key].source, histories[asset.key].history),
      };
    } catch (error) {
      log.warn("资产量化预测不可用", { asset: asset.key, error: String(error) });
      return { status: "unavailable", ...asset, message: "真实历史数据不足，未生成预测" };
    }
  });
  const forecasts = assets.filter((asset): asset is { status: "ok" } & QuantForecast => asset.status === "ok");
  const news = intelligence.news.slice(0, 24);
  let ai: TradingAssistantPayload["ai"];
  if (!forecasts.length) {
    ai = { status: "unavailable", analyzedAt: null, message: "真实历史数据不足，未发起AI复核" };
  } else {
    try {
      const { review, model } = await analyzeTradingAssistant({ forecasts, news, valuations: market.valuations });
      ai = { status: "ok", analyzedAt: new Date().toISOString(), model, ...review };
    } catch (error) {
      log.warn("AI交易研究失败，保留量化预测", { error: String(error) });
      ai = { status: "unavailable", analyzedAt: null, message: tradingAssistantAiErrorMessage(error) };
    }
  }
  return {
    fetchedAt: new Date().toISOString(),
    modelVersion: "knn-analog-v1",
    horizonDays: 20,
    assets,
    news,
    newsStatus: intelligence.newsStatus,
    ai,
    disclaimer: "预测基于历史相似路径和条件性AI研究，不代表确定涨跌或收益保证；不包含个人适当性评估，不自动下单。",
  };
}

export async function getTradingAssistant(force = false) {
  const now = Date.now();
  if (memory && now - memory.at < (force ? MANUAL_CACHE_MS : CACHE_MS)) return memory.payload;
  if (!inflight) inflight = fetchFreshAssistant().then((payload) => {
    memory = { at: Date.now(), payload };
    return payload;
  }).finally(() => { inflight = null; });
  return inflight;
}

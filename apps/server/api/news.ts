import { generateObject } from "ai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { z } from "zod";
import { getMarketSnapshot } from "./market";
import { classifyAiError, listModels } from "./ai/client";
import { log } from "./lib/logger";

type NewsItem = { id: string; title: string; summary: string; url: string; publishedAt: string; source: string; topic: "csi300" | "nasdaq" | "tech" | "macro" };
type AiAnalysis = {
  marketBias: "supportive" | "neutral" | "cautious";
  summary: string;
  outlook: string;
  risks: string[];
  assetViews: { key: "csi300" | "nasdaq" | "tech" | "bond" | "gold"; view: "supportive" | "neutral" | "cautious"; reason: string }[];
  confidence: "low" | "medium" | "high";
  newsIds: string[];
};
type IntelligencePayload = {
  fetchedAt: string;
  news: NewsItem[];
  newsStatus: { topic: string; status: "ok" | "error"; detail: string }[];
  ai: ({ status: "ok"; analyzedAt: string; model: string } & AiAnalysis) | { status: "pending" | "unavailable"; analyzedAt: string | null; message: string };
  stale: boolean;
};

const FEEDS = [
  { topic: "csi300", lid: 2509, name: "A股与市场" },
  { topic: "nasdaq", lid: 2516, name: "美股与全球宏观" },
  { topic: "tech", lid: 2515, name: "科技产业" },
] as const;
const NEWS_CACHE_MS = 5 * 60_000;
const AI_CACHE_MS = 30 * 60_000;
const MANUAL_CACHE_MS = 10 * 60_000;
let memory: { at: number; aiAt: number; payload: IntelligencePayload } | null = null;
let inflight: Promise<IntelligencePayload> | null = null;
let aiInflight: Promise<void> | null = null;

function decodeText(value: string) {
  return value.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").trim();
}

async function fetchFeed(feed: typeof FEEDS[number]): Promise<NewsItem[]> {
  const response = await fetch(`https://feed.mix.sina.com.cn/api/roll/get?pageid=153&lid=${feed.lid}&num=40&page=1`, {
    headers: { "User-Agent": "Mozilla/5.0", Referer: "https://finance.sina.com.cn/" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`新闻源返回 ${response.status}`);
  const json = await response.json() as { result?: { status?: { code?: number }; data?: { docid: string; title: string; intro?: string; url: string; ctime: string; media_name?: string }[] } };
  if (json.result?.status?.code !== 0) throw new Error("新闻源格式异常");
  const cutoff = Date.now() - 3 * 86_400_000;
  return (json.result.data ?? []).filter((item) => Number(item.ctime) * 1000 >= cutoff).map((item) => ({
    id: item.docid,
    title: decodeText(item.title),
    summary: decodeText(item.intro ?? "").slice(0, 350),
    url: item.url,
    publishedAt: new Date(Number(item.ctime) * 1000).toISOString(),
    source: item.media_name || "新浪财经",
    topic: feed.topic,
  }));
}

const analysisSchema = z.object({
  marketBias: z.enum(["supportive", "neutral", "cautious"]),
  summary: z.string(),
  outlook: z.string(),
  risks: z.array(z.string()).min(2).max(4),
  assetViews: z.array(z.object({ key: z.enum(["csi300", "nasdaq", "tech", "bond", "gold"]), view: z.enum(["supportive", "neutral", "cautious"]), reason: z.string() })).length(5),
  confidence: z.enum(["low", "medium", "high"]),
  newsIds: z.array(z.string()).max(12),
});

async function analyzeNews(news: NewsItem[]): Promise<{ analysis: AiAnalysis; model: string }> {
  const { defaultModelId } = await listModels();
  const kimiGw = createOpenAICompatible({
    name: "kimi-gw",
    baseURL: process.env.KIMI_AGENTGW_BASE_URL!,
    apiKey: process.env.KIMI_AGENTGW_API_KEY!,
    supportsStructuredOutputs: true,
  });
  const market = await getMarketSnapshot(false);
  const modelInput = {
    asOf: new Date().toISOString(),
    market: { funds: market.funds, valuations: market.valuations, index: { price: market.index.price, drawdown: market.index.drawdown, return1y: market.index.return1y }, csi300: { price: market.csi300.price, drawdown: market.csi300.drawdown, return1y: market.csi300.return1y } },
    news: news.slice(0, 24).map((item) => ({ id: item.id, topic: item.topic, title: item.title, summary: item.summary, source: item.source, publishedAt: item.publishedAt })),
  };
  const { object } = await generateObject({
    model: kimiGw(defaultModelId),
    schema: analysisSchema,
    system: "你是审慎的多资产研究助手。根据提供的实时行情和新闻分析未来1—3个月的条件性趋势，不预测确定涨跌，不编造新闻或数据。金融规则优先：AI不得给出定投金额，不得建议因单条新闻清仓或满仓。区分事实与推断，指出主要反例和风险。股债收益差已经是盈利收益率减国债收益率，不得再把它与国债收益率直接比较或重复相减。所有输出使用简洁中文，不夹带英文。marketBias仅表示新闻环境：supportive支持、neutral中性、cautious谨慎。五类资产必须各有一条观点。newsIds只列实际参考的新闻id。",
    prompt: JSON.stringify(modelInput),
    abortSignal: AbortSignal.timeout(60_000),
  });
  return { analysis: object, model: defaultModelId };
}

function aiErrorMessage(error: unknown) {
  const classified = classifyAiError(error);
  if (classified.name === "AiUnavailable") return "AI额度或会员权益不可用，请管理员充值；新闻与金融模型仍正常运行";
  if (classified.name === "AiMisconfigured") return "AI配置异常，需重新部署；新闻与金融模型仍正常运行";
  if (classified.name === "ContentRejected") return "本次新闻内容无法分析，请稍后重试";
  if (classified.name === "AiInvalidRequest") return "AI请求参数异常，已保留新闻与金融模型";
  return "AI服务暂时不可用，请稍后手动重试；不会自动重复计费";
}

function startAiAnalysis(news: NewsItem[]) {
  if (aiInflight) return;
  const previousAnalyzedAt = memory?.payload.ai.analyzedAt ?? null;
  if (memory) memory.aiAt = Date.now();
  aiInflight = analyzeNews(news).then(({ analysis, model }) => {
    if (!memory) return;
    const ai: IntelligencePayload["ai"] = { status: "ok", analyzedAt: new Date().toISOString(), model, ...analysis };
    memory = { ...memory, aiAt: Date.now(), payload: { ...memory.payload, ai } };
  }).catch((error) => {
    log.warn("AI新闻分析失败，保留实时新闻与金融模型", { error: String(error) });
    if (!memory) return;
    const ai: IntelligencePayload["ai"] = {
      status: "unavailable",
      analyzedAt: previousAnalyzedAt,
      message: `${previousAnalyzedAt ? "AI暂未更新：" : ""}${aiErrorMessage(error)}`,
    };
    memory = { ...memory, payload: { ...memory.payload, ai } };
  }).finally(() => { aiInflight = null; });
}

async function fetchFreshIntelligence(): Promise<IntelligencePayload> {
  const results = await Promise.allSettled(FEEDS.map(fetchFeed));
  const newsStatus = results.map((result, index) => ({ topic: FEEDS[index].name, status: result.status === "fulfilled" ? "ok" as const : "error" as const, detail: result.status === "fulfilled" ? `${result.value.length}条近三日新闻` : String(result.reason) }));
  const collected = results.flatMap((result) => result.status === "fulfilled" ? result.value : []).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  // 同一篇新闻可能同时出现在多个分类源中，只保留一条并保留其首次分类。
  const news = [...new Map(collected.map((item) => [item.id, item])).values()];
  if (!news.length && memory?.payload.news.length) return { ...memory.payload, newsStatus, stale: true };
  if (!news.length) return {
    fetchedAt: new Date().toISOString(),
    news: [],
    newsStatus,
    ai: { status: "unavailable", analyzedAt: null, message: "三个实时新闻源暂时均不可用，未发起AI分析；行情、估值和定投规则继续运行" },
    stale: true,
  };
  const now = Date.now();
  const canReuseAi = memory && now - memory.aiAt < AI_CACHE_MS;
  if (canReuseAi && memory) return { fetchedAt: new Date().toISOString(), news, newsStatus, ai: memory.payload.ai, stale: false };
  startAiAnalysis(news);
  return {
    fetchedAt: new Date().toISOString(),
    news,
    newsStatus,
    ai: { status: "pending", analyzedAt: memory?.payload.ai.analyzedAt ?? null, message: "实时新闻已更新，AI正在后台分析；结果会自动接回，不会重复发起计费请求" },
    stale: false,
  };
}

export async function getIntelligence(force = false) {
  const now = Date.now();
  if (memory && now - memory.at < (force ? MANUAL_CACHE_MS : NEWS_CACHE_MS)) return memory.payload;
  if (!inflight) inflight = fetchFreshIntelligence().then((payload) => {
    memory = { at: Date.now(), aiAt: memory?.aiAt ?? (payload.ai.status === "pending" ? Date.now() : 0), payload };
    return payload;
  }).finally(() => { inflight = null; });
  return inflight;
}

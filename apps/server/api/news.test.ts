import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { generateObject } from "ai";
import { classifyAiError, listModels } from "./ai/client";

vi.mock("ai", () => ({ generateObject: vi.fn() }));
vi.mock("@ai-sdk/openai-compatible", () => ({ createOpenAICompatible: () => () => ({}) }));
vi.mock("./market", () => ({
  getMarketSnapshot: vi.fn().mockResolvedValue({
    funds: [],
    valuations: {},
    index: { price: 1, drawdown: 0, return1y: 0 },
    csi300: { price: 1, drawdown: 0, return1y: 0 },
  }),
}));
vi.mock("./ai/client", () => ({ listModels: vi.fn(), classifyAiError: vi.fn() }));
vi.mock("./lib/logger", () => ({ log: { warn: vi.fn() } }));

const generateObjectMock = vi.mocked(generateObject);
const listModelsMock = vi.mocked(listModels);
const classifyAiErrorMock = vi.mocked(classifyAiError);
const analysis = {
  marketBias: "neutral",
  summary: "市场中性",
  outlook: "继续观察",
  risks: ["风险一", "风险二"],
  assetViews: ["csi300", "nasdaq", "tech", "bond", "gold"].map((key) => ({ key, view: "neutral", reason: "保持观察" })),
  confidence: "medium",
  newsIds: ["news-2509"],
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function feedResponse(lid: string) {
  return new Response(JSON.stringify({
    result: {
      status: { code: 0 },
      data: [{
        docid: `news-${lid}`,
        title: `实时新闻${lid}`,
        intro: "新闻摘要",
        url: `https://example.com/${lid}`,
        ctime: String(Math.floor(Date.now() / 1000)),
        media_name: "测试来源",
      }],
    },
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

function stubFeeds(failures: string[] = []) {
  const fetchMock = vi.fn((input: string | URL | Request) => {
    const lid = String(input).match(/lid=(\d+)/)?.[1] ?? "unknown";
    return failures.includes(lid) ? Promise.reject(new Error(`源${lid}连接失败`)) : Promise.resolve(feedResponse(lid));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function loadIntelligence() {
  return (await import("./news")).getIntelligence;
}

async function waitForAi(getIntelligence: (force?: boolean) => Promise<any>, status: string) {
  for (let index = 0; index < 30; index += 1) {
    await Promise.resolve();
    const payload = await getIntelligence();
    if (payload.ai.status === status) return payload;
  }
  throw new Error(`AI状态未变为${status}`);
}

describe("实时新闻与AI降级", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    listModelsMock.mockResolvedValue({ models: [], defaultModelId: "dynamic-model" });
    classifyAiErrorMock.mockImplementation((error) => error as Error);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("新闻先返回，AI后台完成后自动接回", async () => {
    stubFeeds();
    const pendingAi = deferred<any>();
    generateObjectMock.mockReturnValue(pendingAi.promise);
    const getIntelligence = await loadIntelligence();

    const first = await getIntelligence();
    expect(first.news).toHaveLength(3);
    expect(first.ai).toMatchObject({ status: "pending" });
    expect(listModelsMock).toHaveBeenCalledTimes(1);

    pendingAi.resolve({ object: analysis });
    const completed = await waitForAi(getIntelligence, "ok");
    expect(completed.ai).toMatchObject({ status: "ok", model: "dynamic-model", summary: "市场中性" });
    expect(generateObjectMock).toHaveBeenCalledTimes(1);
  });

  it("三个新闻源全部失败时正常返回降级，不让整个查询报错", async () => {
    stubFeeds(["2509", "2516", "2515"]);
    const getIntelligence = await loadIntelligence();

    const payload = await getIntelligence();
    expect(payload).toMatchObject({ stale: true, news: [] });
    expect(payload.newsStatus.every((source: any) => source.status === "error")).toBe(true);
    expect(payload.ai).toMatchObject({ status: "unavailable" });
    expect(payload.ai.status === "unavailable" && payload.ai.message).toContain("未发起AI分析");
    expect(generateObjectMock).not.toHaveBeenCalled();
  });

  it("部分新闻源失败时保留其余实时新闻并标明故障来源", async () => {
    stubFeeds(["2516"]);
    const pendingAi = deferred<any>();
    generateObjectMock.mockReturnValue(pendingAi.promise);
    const getIntelligence = await loadIntelligence();

    const payload = await getIntelligence();
    expect(payload.news).toHaveLength(2);
    expect(payload.newsStatus.map((source: any) => source.status)).toEqual(["ok", "error", "ok"]);
    expect(payload.ai.status).toBe("pending");
    pendingAi.resolve({ object: analysis });
    await waitForAi(getIntelligence, "ok");
  });

  it("AI额度不可用时保留新闻，且缓存期内不重复发起计费请求", async () => {
    stubFeeds();
    generateObjectMock.mockRejectedValue(new Error("quota"));
    classifyAiErrorMock.mockReturnValue(Object.assign(new Error("额度耗尽"), { name: "AiUnavailable" }));
    const getIntelligence = await loadIntelligence();

    expect((await getIntelligence()).ai.status).toBe("pending");
    const failed = await waitForAi(getIntelligence, "unavailable");
    expect(failed.news).toHaveLength(3);
    expect(failed.ai.message).toContain("AI额度或会员权益不可用");
    await getIntelligence(true);
    await getIntelligence();
    expect(generateObjectMock).toHaveBeenCalledTimes(1);
  });

  it("全部新闻故障后可恢复，不用静态内容冒充实时结果", async () => {
    vi.useFakeTimers();
    const failures = ["2509", "2516", "2515"];
    stubFeeds(failures);
    const getIntelligence = await loadIntelligence();
    expect((await getIntelligence()).stale).toBe(true);

    failures.length = 0;
    const pendingAi = deferred<any>();
    generateObjectMock.mockReturnValue(pendingAi.promise);
    await vi.advanceTimersByTimeAsync(10 * 60_000 + 1);
    const recovered = await getIntelligence(true);
    expect(recovered).toMatchObject({ stale: false });
    expect(recovered.news).toHaveLength(3);
    expect(recovered.ai.status).toBe("pending");
    pendingAi.resolve({ object: analysis });
    expect((await waitForAi(getIntelligence, "ok")).ai.status).toBe("ok");
  });
});

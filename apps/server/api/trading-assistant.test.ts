import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateObject } from "ai";
import { listModels } from "./ai/client";
import { buildQuantForecast } from "./trading-model";
import { mergeCsi300DailyHistories, parseCsi300EtfMarketValues, preferNewerHistory, validateCsi300DailyHistory } from "./market";
import { analyzeTradingAssistant, parseTechFundHistory, tradingAssistantAiErrorMessage } from "./trading-assistant";

vi.mock("ai", () => ({ generateObject: vi.fn() }));
vi.mock("@ai-sdk/openai-compatible", () => ({ createOpenAICompatible: () => () => ({}) }));
vi.mock("./ai/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./ai/client")>();
  return { ...actual, listModels: vi.fn() };
});

const generateObjectMock = vi.mocked(generateObject);
const listModelsMock = vi.mocked(listModels);
const history = Array.from({ length: 520 }, (_, index) => ({
  date: new Date(Date.UTC(2022, 0, 1 + index)).toISOString().slice(0, 10),
  value: 100 * Math.exp(index * 0.00045 + Math.sin(index / 17) * 0.055 + Math.sin(index / 41) * 0.025),
}));

describe("历史相似路径交易预测模型", () => {
  it("输出真实样本概率、有序收益区间和滚动回测", () => {
    const forecast = buildQuantForecast("csi300", "沪深300", "沪深300指数", "测试历史", history);
    expect(forecast.horizonDays).toBe(20);
    expect(forecast.sampleSize).toBeGreaterThanOrEqual(10);
    expect(forecast.probabilityUp).toBeGreaterThanOrEqual(0);
    expect(forecast.probabilityUp).toBeLessThanOrEqual(1);
    expect(forecast.lowerReturn).toBeLessThanOrEqual(forecast.medianReturn);
    expect(forecast.medianReturn).toBeLessThanOrEqual(forecast.upperReturn);
    expect(forecast.hitRateSamples).toBeGreaterThanOrEqual(10);
    expect(forecast.hitRate).not.toBeNull();
    expect(forecast.momentum20).toBeCloseTo(history.at(-1)!.value / history.at(-21)!.value - 1, 10);
  });

  it("历史不足时明确拒绝生成预测", () => {
    expect(() => buildQuantForecast("gold", "黄金", "黄金ETF", "测试历史", history.slice(0, 100))).toThrow("有效历史不足");
  });

  it("从基金公开净值序列提取真实日期和净值", () => {
    const source = `var Data_netWorthTrend = [{"x":1557158400000,"y":1},{"x":1557244800000,"y":1.0123}];`;
    expect(parseTechFundHistory(source)).toEqual([
      { date: "2019-05-07", value: 1 },
      { date: "2019-05-08", value: 1.0123 },
    ]);
    expect(parseTechFundHistory("var unrelated = [];")).toEqual([]);
  });
});

describe("沪深300日线新鲜度", () => {
  const daily = [
    { date: "2026-10-28", value: 4083.87 },
    { date: "2026-10-29", value: 4041.838 },
  ];

  it("接受与实时行情一致的最新日线", () => {
    expect(validateCsi300DailyHistory(daily, {
      date: "2026-10-30",
      price: 4045.12,
      previousClose: 4041.838,
    })).toBe(daily);
    expect(validateCsi300DailyHistory(daily, {
      date: "2026-10-29",
      price: 4041.838,
      previousClose: 4083.87,
    })).toBe(daily);
  });

  it("拒绝把10月23日旧日线当作10月30日最新数据", () => {
    expect(() => validateCsi300DailyHistory([{ date: "2026-10-23", value: 4105.329 }], {
      date: "2026-10-30",
      price: 4045.12,
      previousClose: 4041.838,
    })).toThrow("日线停留在2026-10-23");
  });

  it("新浪停在23日时由中证官网补齐至29日", () => {
    const merged = mergeCsi300DailyHistories(
      [{ date: "2026-10-23", value: 4105.329 }],
      [
        { date: "2026-10-23", value: 4105.33 },
        { date: "2026-10-26", value: 4103.54 },
        { date: "2026-10-27", value: 4049.55 },
        { date: "2026-10-28", value: 4083.87 },
        { date: "2026-10-29", value: 4041.84 },
      ],
    );
    expect(merged.at(-1)).toEqual({ date: "2026-10-29", value: 4041.84 });
    expect(merged.find((point) => point.date === "2026-10-23")?.value).toBe(4105.33);
    expect(() => validateCsi300DailyHistory(merged, {
      date: "2026-10-30",
      price: 4025.53,
      previousClose: 4041.838,
    })).not.toThrow();
    const withLiveQuote = mergeCsi300DailyHistories(merged, [{ date: "2026-10-30", value: 4025.53 }]);
    expect(withLiveQuote.at(-1)).toEqual({ date: "2026-10-30", value: 4025.53 });
    expect(withLiveQuote.at(-2)).toEqual({ date: "2026-10-29", value: 4041.84 });
  });

  it("旧快照不能把30日历史回退到23日", () => {
    const oldSnapshot = { source: "旧源", history: [{ date: "2026-10-23", value: 704.4 }] };
    const newSnapshot = { source: "新源", history: [{ date: "2026-10-30", value: 690.49 }] };
    expect(preferNewerHistory(oldSnapshot, newSnapshot).history).toBe(newSnapshot.history);
    expect(preferNewerHistory(newSnapshot, oldSnapshot).history).toBe(newSnapshot.history);
  });
});

describe("头部ETF真实总市值", () => {
  it("从行情快照读取价格、总市值和交易日期，而非沿用静态AUM", () => {
    const fields = Array(45).fill("");
    fields[1] = "沪深300ETF华泰柏瑞";
    fields[3] = "4.065";
    fields[30] = "20261030161447";
    fields[44] = "1523.38";
    const result = parseCsi300EtfMarketValues(`v_sh510300="${fields.join("~")}";`);
    expect(result).toEqual([{
      code: "510300",
      price: 4.065,
      marketValue: 1523.38,
      tradeDate: "20261030",
    }]);
  });
});

describe("AI交易研究与降级", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listModelsMock.mockResolvedValue({ models: [], defaultModelId: "dynamic-model" });
  });

  it("使用运行时模型并返回结构化资产研究", async () => {
    const review = {
      overallStance: "neutral",
      marketSummary: "量化信号与新闻环境总体中性",
      risks: ["历史相似关系可能失效", "外部事件可能改变风险定价"],
      nextReview: "下一交易日复核",
      assetViews: [{ key: "csi300", action: "hold", thesis: "维持观察", risk: "回撤扩大", confidence: "medium", newsIds: ["news-1"] }],
    };
    generateObjectMock.mockResolvedValue({ object: review } as any);
    const forecast = buildQuantForecast("csi300", "沪深300", "沪深300指数", "测试历史", history);
    const result = await analyzeTradingAssistant({
      forecasts: [forecast],
      news: [{ id: "news-1", title: "真实新闻", summary: "摘要", url: "https://example.com/1", publishedAt: new Date().toISOString(), source: "测试来源", topic: "csi300" }],
      valuations: {},
    });
    expect(result.model).toBe("dynamic-model");
    expect(result.review.assetViews[0]).toMatchObject({ key: "csi300", action: "hold", newsIds: ["news-1"] });
    expect(generateObjectMock).toHaveBeenCalledTimes(1);
  });

  it("额度耗尽时保留量化结果并给出明确降级说明", () => {
    const error = Object.assign(new Error("quota"), {
      status: 403,
      responseBody: JSON.stringify({ error: { type: "access_terminated_error" } }),
    });
    expect(tradingAssistantAiErrorMessage(error)).toContain("量化预测和交易规则仍可使用");
  });
});

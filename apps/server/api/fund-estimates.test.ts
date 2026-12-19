import { describe, expect, it } from "vitest";
import type { FundAllocationKey, FundDashboard } from "@trader/shared/contracts/fund";
import { buildFundEstimatesPayload, lastCompletedUsSession, latestUsSessionBefore, resolveFundEstimateBenchmark } from "./fund-estimates";
import type { MarketHistory } from "@trader/shared/contracts/market";

function allocationKey(value: string): FundAllocationKey {
  return value as FundAllocationKey;
}

describe("盘中预估收益", () => {
  it("指数/ETF 基金使用直接基准，主动和近似基金标记为参考预估", () => {
    const resolve = (name: string, category: string, allocation: string) =>
      resolveFundEstimateBenchmark({ name, category, allocationKey: allocationKey(allocation) });
    expect(resolve("南方纳斯达克100指数发起(QDII)I", "指数型-海外股票", "nasdaq")).toMatchObject({ benchmark: "nasdaq", confidence: "index" });
    expect(resolve("国泰纳斯达克100指数", "指数型-海外股票", "nasdaq")).toMatchObject({ benchmark: "nasdaq", confidence: "index" });
    expect(resolve("摩根标普500指数(QDII)人民币A", "指数型-海外股票", "sp500")).toMatchObject({ benchmark: "sp500", confidence: "index" });
    expect(resolve("大成标普500等权重指数(QDII)C人民币", "指数型-海外股票", "sp500")).toMatchObject({ benchmark: "sp500", confidence: "reference" });
    expect(resolve("景顺长城纳斯达克科技ETF联接(QDII)A人民币", "指数型-海外股票", "nasdaq")).toMatchObject({ benchmark: "nasdaq", confidence: "reference" });
    expect(resolve("华夏国证半导体芯片ETF联接C", "指数型-股票", "tech")).toMatchObject({ benchmark: "chip", confidence: "index" });
    expect(resolve("华泰柏瑞沪深300ETF联接A", "指数型-股票", "csi300")).toMatchObject({ benchmark: "csi300", confidence: "index" });
    expect(resolve("南方标普红利低波50ETF联接A", "指数型-股票", "dividend")).toMatchObject({ benchmark: "dividend", confidence: "index" });
    expect(resolve("博时黄金ETF联接C", "指数型-其他", "gold")).toMatchObject({ benchmark: "gold", confidence: "index" });
    expect(resolve("信澳稳悦60天滚动持有债券A", "债券型-中短债", "tech")).toMatchObject({ benchmark: "bond", confidence: "reference" });
    expect(resolve("财通成长优选混合A", "混合型-灵活", "tech")).toMatchObject({ benchmark: "csi300", confidence: "reference" });
    expect(resolve("富国互联科技股票A", "股票型", "tech")).toMatchObject({ benchmark: "csi300", confidence: "reference" });
    expect(resolve("广发全球精选股票(QDII)人民币A", "QDII-普通股票", "nasdaq")).toMatchObject({ benchmark: "nasdaq", confidence: "reference" });
    expect(resolve("未知主题混合", "混合型", "other")).toBeNull();
  });

  it("按当前持仓市值和基准涨跌幅计算预估收益", () => {
    const dashboard = {
      asOf: "2026-12-21",
      funds: [
        { code: "A", name: "南方纳斯达克100指数发起(QDII)I", category: "指数型-海外股票", allocationKey: "nasdaq" },
        { code: "B", name: "财通成长优选混合A", category: "混合型-灵活", allocationKey: "tech" },
        { code: "C", name: "未知主题混合", category: "混合型", allocationKey: "other" },
      ],
      positions: [
        { code: "A", shares: 100, marketValue: 1000 },
        { code: "B", shares: 100, marketValue: 500 },
        { code: "C", shares: 100, marketValue: 300 },
      ],
      fundPerformance: {
        A: { points: [{ date: "2026-12-18" }], summary: {} },
        B: { points: [{ date: "2026-12-18" }], summary: {} },
        C: { points: [{ date: "2026-12-18" }], summary: {} },
      },
    } as unknown as FundDashboard;

    const payload = buildFundEstimatesPayload(dashboard, {
      nasdaq: { changePercent: 2, quoteTime: "2026-12-18 美股收盘" },
      csi300: { changePercent: -1, quoteTime: "2026-12-21 14:30:00" },
    });

    expect(payload.asOf).toBe("2026-12-21");
    expect(payload.estimatedCount).toBe(2);
    expect(payload.totalEstimatedProfit).toBeCloseTo(15, 8);
    expect(payload.items.A).toMatchObject({
      accountDate: "2026-12-21",
      benchmark: "nasdaq",
      benchmarkLabel: "QQQ（纳指100）",
      confidence: "index",
      quoteTime: "2026-12-18 美股收盘",
    });
    expect(payload.items.A.estimatedProfit).toBeCloseTo(20, 8);
    expect(payload.items.A.estimatedReturn).toBeCloseTo(0.02, 8);
    expect(payload.items.B).toMatchObject({ benchmark: "csi300", confidence: "reference" });
    expect(payload.items.B.estimatedProfit).toBeCloseTo(-5, 8);
    expect(payload.items.C).toBeUndefined();
  });

  it("QDII 基准取今天之前最近一个完整美股交易日", () => {
    const history = {
      history: [
        { date: "2026-12-16", value: 100 },
        { date: "2026-12-17", value: 110 },
        { date: "2026-12-18", value: 121 },
      ],
    } as MarketHistory;
    expect(lastCompletedUsSession(history, "2026-12-21")?.date).toBe("2026-12-18");
    expect(lastCompletedUsSession(history, "2026-12-21")?.changePercent).toBeCloseTo(10, 8);
    expect(lastCompletedUsSession(history, "2026-12-19")?.date).toBe("2026-12-18");
    expect(lastCompletedUsSession(history, "2026-12-22")).toBeNull();
  });

  it("周末预览使用最近一个完整美股交易日，且不采用过期行情", () => {
    const history = {
      history: [
        { date: "2026-12-16", value: 100 },
        { date: "2026-12-17", value: 110 },
        { date: "2026-12-18", value: 121 },
      ],
    } as MarketHistory;
    expect(latestUsSessionBefore(history, "2026-12-19")).toEqual({ date: "2026-12-18", changePercent: expect.closeTo(10, 8) });
    expect(latestUsSessionBefore(history, "2026-12-20")?.date).toBe("2026-12-18");
    expect(latestUsSessionBefore(history, "2026-12-25")).toBeNull();
  });
});

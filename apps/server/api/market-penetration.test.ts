import { describe, expect, it } from "vitest";
import { mergePenetrationHistory, PENETRATION_HISTORY_KEY, resolvePenetrationQuoteDate } from "./market";

const point = (date: string, ratio: number) => ({
  date,
  ratio,
  etfMarketValue: 5000 + ratio,
  freeFloatMarketValue: 50000,
});

describe("头部沪深300ETF穿透率历史", () => {
  it("持久化键名不超过数据库32字符上限", () => {
    expect(PENETRATION_HISTORY_KEY.length).toBeLessThanOrEqual(32);
  });

  it("跨刷新按交易日保留并合并真实快照", () => {
    const first = mergePenetrationHistory([], point("2026-10-30", 10.1));
    const second = mergePenetrationHistory(first, point("2026-11-02", 10.2));
    const restarted = mergePenetrationHistory(second, point("2026-11-03", 10.15));
    expect(restarted.map((item) => item.date)).toEqual(["2026-10-30", "2026-11-02", "2026-11-03"]);
  });

  it("同一交易日只更新当日快照，不产生重复点", () => {
    const result = mergePenetrationHistory(
      [point("2026-11-02", 10.2)],
      point("2026-11-02", 10.25),
    );
    expect(result).toHaveLength(1);
    expect(result[0].ratio).toBe(10.25);
  });

  it("指数特征滞后时使用最新ETF日期并标记跨日参考", () => {
    expect(resolvePenetrationQuoteDate("20261111", ["20261113", "20261113", "20261111"])).toEqual({
      quoteDate: "20261113",
      aligned: false,
    });
  });

  it("两个数据源日期一致时才标记为正式对齐快照", () => {
    expect(resolvePenetrationQuoteDate("20261113", ["20261113", "20261112"])).toEqual({
      quoteDate: "20261113",
      aligned: true,
    });
    expect(resolvePenetrationQuoteDate("20261113", [])).toEqual({ quoteDate: "", aligned: false });
  });

  it("合并当前点时保留跨日参考标记与分母日期", () => {
    const result = mergePenetrationHistory([], {
      ...point("2026-11-13", 10.3),
      aligned: false,
      indexTradeDate: "2026-11-11",
    });
    expect(result[0]).toMatchObject({ aligned: false, indexTradeDate: "2026-11-11" });
  });
});

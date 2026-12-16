import { describe, expect, it } from "vitest";
import { calculateAssetPerformance, calculatePerformance } from "@trader/shared/performance";

describe("收益跟踪计算", () => {
  it("首条记录仅作基准，不误算为收益", () => {
    const result = calculatePerformance([{ date: "2026-01-01", totalValue: 10000, netFlow: 10000 }]);
    expect(result.points[0]).toMatchObject({ profit: null, dailyReturn: null, cumulativeProfit: 0, cumulativeReturn: 0 });
    expect(result.targetStatus).toBe("baseline");
  });

  it("定投入金不计为盈利，取出也不计为亏损", () => {
    const result = calculatePerformance([
      { date: "2026-01-01", totalValue: 10000, netFlow: 0 },
      { date: "2026-01-02", totalValue: 11000, netFlow: 1000 },
      { date: "2026-01-03", totalValue: 10000, netFlow: -1000 },
    ]);
    expect(result.points[1]).toMatchObject({ profit: 0, dailyReturn: 0, cumulativeProfit: 0 });
    expect(result.points[2]).toMatchObject({ profit: 0, dailyReturn: 0, cumulativeProfit: 0 });
  });

  it("每日收益与累计复利按现金流调整后的序列计算", () => {
    const result = calculatePerformance([
      { date: "2026-01-03", totalValue: 12100, netFlow: 0 },
      { date: "2026-01-01", totalValue: 10000, netFlow: 0 },
      { date: "2026-01-02", totalValue: 11000, netFlow: 0 },
    ]);
    expect(result.points.map((point) => point.profit)).toEqual([null, 1000, 1100]);
    expect(result.cumulativeProfit).toBe(2100);
    expect(result.cumulativeReturn).toBeCloseTo(0.21);
    expect(result.annualizedReturn).toBeNull();
    expect(result.targetStatus).toBe("insufficient");
  });

  it("满一年10%时间加权收益恰好达到目标", () => {
    const result = calculatePerformance([
      { date: "2025-01-01", totalValue: 10000, netFlow: 0 },
      { date: "2026-01-01", totalValue: 11000, netFlow: 0 },
    ]);
    expect(result.elapsedDays).toBe(365);
    expect(result.cumulativeReturn).toBeCloseTo(0.1);
    expect(result.targetCumulativeReturn).toBeCloseTo(0.1);
    expect(result.annualizedReturn).toBeCloseTo(0.1);
    expect(result.targetStatus).toBe("on-track");
  });

  it("低于年化目标时明确标记，30天前不显示折算年化", () => {
    const short = calculatePerformance([
      { date: "2026-01-01", totalValue: 10000, netFlow: 0 },
      { date: "2026-01-30", totalValue: 11000, netFlow: 0 },
    ]);
    expect(short.elapsedDays).toBe(29);
    expect(short.annualizedReturn).toBeNull();

    const result = calculatePerformance([
      { date: "2025-01-01", totalValue: 10000, netFlow: 0 },
      { date: "2026-01-01", totalValue: 10500, netFlow: 0 },
    ]);
    expect(result.annualizedReturn).toBeCloseTo(0.05);
    expect(result.targetStatus).toBe("behind");
  });

  it("首条已登记的分项收益立即计入当日和累计收益", () => {
    const result = calculatePerformance([{
      date: "2026-01-01",
      totalValue: 9885.62,
      netFlow: 10000,
      assetEarnings: { csi300: -114.38, nasdaq: 0, nasdaqOtc: 0, sp500: 0, dividend: 0, cash: 0, tech: 0, bond: 0, gold: 0 },
    }]);
    expect(result.points[0].profit).toBe(-114.38);
    expect(result.points[0].dailyReturn).toBeNull();
    expect(result.latestProfit).toBe(-114.38);
    expect(result.latestDailyReturn).toBeNull();
    expect(result.cumulativeProfit).toBe(-114.38);
    expect(result.cumulativeReturn).toBe(0);
    expect(result.targetStatus).toBe("insufficient");
  });

  it("首条分项收益也会计入后续累计收益", () => {
    const result = calculatePerformance([
      {
        date: "2026-01-01", totalValue: 9885.62, netFlow: 10000,
        assetEarnings: { csi300: -114.38, nasdaq: 0, nasdaqOtc: 0, sp500: 0, dividend: 0, cash: 0, tech: 0, bond: 0, gold: 0 },
      },
      { date: "2026-01-02", totalValue: 10085.62, netFlow: 100 },
    ]);
    expect(result.points[1].profit).toBe(100);
    expect(result.cumulativeProfit).toBeCloseTo(-14.38);
  });
});


describe("分资产收益曲线", () => {
  const zero = { csi300: 0, nasdaq: 0, nasdaqOtc: 0, sp500: 0, dividend: 0, cash: 0, tech: 0, bond: 0, gold: 0 };

  it("标普500独立累计每日收益与外部净出入", () => {
    const result = calculateAssetPerformance([
      { date: "2026-01-02", totalValue: 10907, netFlow: -100, assetFlows: { ...zero, sp500: -100 }, assetEarnings: { ...zero, sp500: -3 } },
      { date: "2026-01-01", totalValue: 10510, netFlow: 500, assetFlows: { ...zero, sp500: 500 }, assetEarnings: { ...zero, sp500: 10 } },
    ], "sp500");
    expect(result.map((point) => point.profit)).toEqual([10, -3]);
    expect(result.at(-1)?.cumulativeProfit).toBe(7);
    expect(result.map((point) => point.netFlow)).toEqual([500, -100]);
  });

  it("标普红利低波50独立累计收益和净出入", () => {
    const result = calculateAssetPerformance([
      { date: "2026-01-01", totalValue: 10505, netFlow: 500, assetFlows: { ...zero, dividend: 500 }, assetEarnings: { ...zero, dividend: 5 } },
      { date: "2026-01-02", totalValue: 10708, netFlow: 200, assetFlows: { ...zero, dividend: 200 }, assetEarnings: { ...zero, dividend: 3 } },
    ], "dividend");
    expect(result.map((point) => point.profit)).toEqual([5, 3]);
    expect(result.at(-1)?.cumulativeProfit).toBe(8);
    expect(result.map((point) => point.netFlow)).toEqual([500, 200]);
  });

  it("现金独立累计登记收益和外部净出入", () => {
    const result = calculateAssetPerformance([
      { date: "2026-01-01", totalValue: 10000, netFlow: 10000, assetFlows: { ...zero, cash: 10000 }, assetEarnings: { ...zero, cash: 0 } },
      { date: "2026-01-02", totalValue: 10001.25, netFlow: 0, assetFlows: zero, assetEarnings: { ...zero, cash: 1.25 } },
    ], "cash");
    expect(result.map((point) => point.profit)).toEqual([0, 1.25]);
    expect(result.at(-1)?.cumulativeProfit).toBe(1.25);
    expect(result.map((point) => point.netFlow)).toEqual([10000, 0]);
  });

  it("按日期累计指定资产收益，并保留该资产净出入", () => {
    const result = calculateAssetPerformance([
      {
        date: "2026-01-02", totalValue: 12000, netFlow: 1000,
        assetFlows: { csi300: 0, nasdaq: 1000, nasdaqOtc: 0, sp500: 0, dividend: 0, cash: 0, tech: 0, bond: 0, gold: 0 },
        assetEarnings: { csi300: 0, nasdaq: -100, nasdaqOtc: 0, sp500: 0, dividend: 0, cash: 0, tech: 0, bond: 0, gold: 0 },
      },
      {
        date: "2026-01-01", totalValue: 10000, netFlow: 10000,
        assetFlows: { csi300: 0, nasdaq: 10000, nasdaqOtc: 0, sp500: 0, dividend: 0, cash: 0, tech: 0, bond: 0, gold: 0 },
        assetEarnings: { csi300: 0, nasdaq: 200, nasdaqOtc: 0, sp500: 0, dividend: 0, cash: 0, tech: 0, bond: 0, gold: 0 },
      },
    ], "nasdaq");
    expect(result.map((point) => point.profit)).toEqual([200, -100]);
    expect(result.map((point) => point.cumulativeProfit)).toEqual([200, 100]);
    expect(result.map((point) => point.netFlow)).toEqual([10000, 1000]);
  });

  it("不拿纯汇总记录或其他资产收益补点", () => {
    const result = calculateAssetPerformance([
      { date: "2026-01-01", totalValue: 10000, netFlow: 10000 },
      {
        date: "2026-01-02", totalValue: 10100, netFlow: 0,
        assetEarnings: { csi300: 100, nasdaq: 0, nasdaqOtc: 0, sp500: 0, dividend: 0, cash: 0, tech: 0, bond: 0, gold: 0 },
      },
    ], "nasdaqOtc");
    expect(result).toEqual([]);
  });
});

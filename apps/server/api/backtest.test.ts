import { describe, expect, it } from "vitest";
import type { FundBacktestInput } from "@trader/shared/contracts/backtest";
import { calculateFundDcaBacktest, calculateXirr } from "@trader/shared/backtest";

const dailyInput: FundBacktestInput = {
  fundCode: "021000",
  startDate: "2026-01-01",
  endDate: "2026-01-04",
  frequency: "daily",
  amount: 100,
};

const dailyPoints = [
  { date: "2026-01-01", unitNav: 1, cumulativeNav: 1 },
  { date: "2026-01-02", unitNav: 1.1, cumulativeNav: 1.1 },
  { date: "2026-01-03", unitNav: 0.9, cumulativeNav: 0.9 },
  { date: "2026-01-04", unitNav: 1.2, cumulativeNav: 1.2 },
];

describe("定投回测", () => {
  it("按累计净值逐日定投并计算收益、回撤和 XIRR", () => {
    const result = calculateFundDcaBacktest(dailyInput, dailyPoints);
    const shares = 100 + 100 / 1.1 + 100 / 0.9 + 100 / 1.2;
    const endingValue = shares * 1.2;
    expect(result.navBasis).toBe("cumulative");
    expect(result.executionCount).toBe(4);
    expect(result.totalInvested).toBe(400);
    expect(result.endingShares).toBeCloseTo(shares, 8);
    expect(result.endingValue).toBeCloseTo(endingValue, 8);
    expect(result.profit).toBeCloseTo(endingValue - 400, 8);
    expect(result.returnRate).toBeCloseTo((endingValue - 400) / 400, 8);
    expect(result.maxDrawdown).toBeCloseTo((1.1 - 0.9) / 1.1, 8);
    expect(result.maxDrawdownPeakDate).toBe("2026-01-02");
    expect(result.maxDrawdownTroughDate).toBe("2026-01-03");
    expect(result.annualizedReturn).not.toBeNull();
    expect(result.curve).toHaveLength(4);
    expect(result.curve[0]).toMatchObject({ date: "2026-01-01", invested: 100, marketValue: 100, profit: 0 });
    expect(result.endingNavDate).toBe("2026-01-04");
  });

  it("没有累计净值时退回单位净值口径", () => {
    const result = calculateFundDcaBacktest(dailyInput, dailyPoints.map((point) => ({ ...point, cumulativeNav: null })));
    expect(result.navBasis).toBe("unit");
    expect(result.endingValue).toBeCloseTo(100 * (1 + 1 / 1.1 + 1 / 0.9 + 1 / 1.2) * 1.2, 8);
  });

  it("按月按开始日期的日期对齐，并在非净值日顺延", () => {
    const result = calculateFundDcaBacktest({
      fundCode: "021000",
      startDate: "2026-01-15",
      endDate: "2026-03-20",
      frequency: "monthly",
      amount: 100,
    }, [
      { date: "2026-01-15", unitNav: 1, cumulativeNav: 1 },
      { date: "2026-02-14", unitNav: 1.1, cumulativeNav: 1.1 },
      { date: "2026-02-16", unitNav: 1.2, cumulativeNav: 1.2 },
      { date: "2026-03-16", unitNav: 1.3, cumulativeNav: 1.3 },
      { date: "2026-03-20", unitNav: 1.4, cumulativeNav: 1.4 },
    ]);
    const shares = 100 + 100 / 1.2 + 100 / 1.3;
    expect(result.dayOfMonth).toBe(15);
    expect(result.executionCount).toBe(3);
    expect(result.firstPurchaseDate).toBe("2026-01-15");
    expect(result.lastPurchaseDate).toBe("2026-03-16");
    expect(result.endingShares).toBeCloseTo(shares, 8);
    expect(result.endingValue).toBeCloseTo(shares * 1.4, 8);
    expect(result.maxDrawdown).toBe(0);
  });

  it("XIRR 能求解一年期正负现金流", () => {
    expect(calculateXirr([
      { date: "2025-01-01", amount: -100 },
      { date: "2026-01-01", amount: 110 },
    ])).toBeCloseTo(0.1, 6);
  });
});

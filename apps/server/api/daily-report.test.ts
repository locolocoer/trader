import { describe, expect, it } from "vitest";
import type { CashAccount } from "@trader/shared/contracts/cash";
import type { FundDashboard } from "@trader/shared/contracts/fund";
import type { MarketQuotes } from "@trader/shared/contracts/market";
import {
  buildDailyReportEmail,
  getShanghaiReportDate,
  isDailyReportDue,
} from "./daily-report";

function dashboardFixture(): FundDashboard {
  return {
    asOf: "2026-12-17",
    funds: [{
      code: "021000",
      name: "南方纳斯达克100指数发起(QDII)I",
      assetClass: "us_equity_broad",
      allocationKey: "nasdaq",
      category: "指数型-海外股票",
      company: "南方基金",
      latestNav: 2.0286,
      navDate: "2026-12-17",
      navSource: "eastmoney",
    }],
    positions: [{
      code: "021000",
      name: "南方纳斯达克100指数发起(QDII)I",
      assetClass: "us_equity_broad",
      assetClassLabel: "美股宽基",
      allocationKey: "nasdaq",
      category: "指数型-海外股票",
      company: "南方基金",
      shares: 4125.6862,
      costBasis: 8800,
      avgCost: 2.1329785,
      latestNav: 2.0286,
      navDate: "2026-12-17",
      marketValue: 8369.37,
      holdingPnl: -430.63,
      holdingReturn: -0.0489355,
      realizedPnl: 0,
      totalPnl: -430.63,
      totalReturn: -0.0489355,
      totalBuyCost: 8800,
      weight: 1,
    }],
    plans: [{
      id: 4,
      fundCode: "021000",
      amount: 200,
      frequency: "daily",
      weekday: null,
      dayOfMonth: null,
      startDate: "2026-10-14",
      endDate: null,
      enabled: true,
      autoExecute: true,
      platform: null,
      note: null,
      createdAt: "2026-10-14T00:00:00.000Z",
      updatedAt: "2026-10-14T00:00:00.000Z",
      fundName: "南方纳斯达克100指数发起(QDII)I",
      assetClass: "us_equity_broad",
      pendingCount: 0,
      lastExecutedDate: "2026-12-15",
      nextExecutionDate: "2026-12-18",
      history: [{
        scheduledDate: "2026-12-16",
        status: "confirming",
        amount: 200,
        shares: 98.5902,
        nav: 2.0286,
        date: "2026-12-16",
        transactionId: 125,
      }],
      historySummary: {
        total: 1,
        executedCount: 0,
        executedAmount: 0,
        confirmingCount: 1,
        confirmingAmount: 200,
        investedAmount: 200,
        pendingCount: 0,
        skippedCount: 0,
        revokedCount: 0,
        truncated: false,
      },
    }],
    pendingOrders: [{
      id: 5,
      planId: 4,
      fundCode: "021000",
      scheduledDate: "2026-12-17",
      amount: 200,
      platform: null,
      note: null,
      createdAt: "2026-12-16T16:54:22.000Z",
    }],
    confirmingAmount: 200,
    confirmingCount: 1,
    dcaInvestedAmount: 9000,
    transactions: [],
    total: {
      marketValue: 8369.37,
      costBasis: 8800,
      holdingPnl: -430.63,
      holdingReturn: -0.0489355,
      realizedPnl: 0,
      totalPnl: -430.63,
      totalReturn: -0.0489355,
      totalBuyCost: 8800,
    },
    categories: [],
    performance: {
      points: [{
        date: "2026-12-17",
        totalValue: 8369.37,
        netFlow: 0,
        cumulativeProfit: -430.63,
        cumulativeReturn: -0.0489355,
        dailyProfit: 159.66,
        dailyReturn: 0.0194,
        cumulativeBuyCost: 8800,
        costReturn: -0.0489355,
        targetCumulativeReturn: 0,
      }],
      summary: {
        elapsedDays: 0,
        cumulativeProfit: 0,
        cumulativeReturn: 0,
        annualizedReturn: null,
        targetStatus: "empty",
        latestDailyReturn: null,
      },
    },
    fundPerformance: {
      "021000": {
        points: [{
          date: "2026-12-17",
          totalValue: 8369.37,
          netFlow: 0,
          cumulativeProfit: -430.63,
          cumulativeReturn: -0.0489355,
          dailyProfit: 159.66,
          dailyReturn: 0.0194,
          cumulativeBuyCost: 8800,
          costReturn: -0.0489355,
          targetCumulativeReturn: 0,
        }],
        summary: {
          elapsedDays: 0,
          cumulativeProfit: 0,
          cumulativeReturn: 0,
          annualizedReturn: null,
          targetStatus: "empty",
          latestDailyReturn: null,
        },
      },
    },
    navUpdatedAt: "2026-12-16T12:00:00.000Z",
  } as FundDashboard;
}

const cash: CashAccount = { balance: 1000, calibratedAt: null, updatedAt: null };
const quotes: MarketQuotes = {
  fetchedAt: "2026-12-17T14:25:00.000Z",
  quotes: {
    csi300: { label: "沪深300指数", price: 3992.54, changePercent: -0.07, quoteTime: "2026-12-17 15:30:00", source: "test" },
    nasdaq: { label: "QQQ", price: 659.1, changePercent: 3.15, quoteTime: "2026-12-17 22:25:00", source: "test" },
  },
};

describe("每日报告", () => {
  it("北京时间 22:30 才进入发送时间窗", () => {
    expect(isDailyReportDue(new Date("2026-12-17T14:29:00.000Z"), "22:30")).toBe(false);
    expect(isDailyReportDue(new Date("2026-12-17T14:30:00.000Z"), "22:30")).toBe(true);
    expect(isDailyReportDue(new Date("2026-12-17T16:30:00.000Z"), "22:30")).toBe(false);
    expect(getShanghaiReportDate(new Date("2026-12-17T16:30:00.000Z"))).toBe("2026-12-18");
  });

  it("汇总组合、持仓、待确认和市场快照", () => {
    const email = buildDailyReportEmail({
      reportDate: "2026-12-17",
      generatedAt: new Date("2026-12-17T14:30:00.000Z"),
      dashboard: dashboardFixture(),
      cash,
      quotes,
    });
    expect(email.subject).toContain("2026-12-17");
    expect(email.summary.totalAssets).toBeCloseTo(8369.37 + 200 + 200 + 1000);
    expect(email.summary.totalDailyProfit).toBeCloseTo(159.66);
    expect(email.summary.totalPendingAmount).toBeCloseTo(400);
    expect(email.summary.totalPendingCount).toBe(2);
    expect(email.html).toContain("南方纳斯达克100指数发起(QDII)I");
    expect(email.html).toContain("净值待公布");
    expect(email.html).toContain("已成交待确认");
    expect(email.html).toContain("沪深300指数");
    expect(email.html).not.toContain("overflow-x:auto");
    expect(email.html).toContain("table-layout:fixed");
    expect(email.html).toContain("width:54%");
    expect(email.text).toContain("当日总收益：+¥159.66");
    expect(email.text).toContain("份额待确认：共 2 期，¥400.00");
  });

  it("当日没有新账户日收益时不显示金额，但提示最近账户日", () => {
    const email = buildDailyReportEmail({
      reportDate: "2026-12-18",
      generatedAt: new Date("2026-12-18T14:30:00.000Z"),
      dashboard: dashboardFixture(),
      cash,
      quotes,
    });
    expect(email.summary.totalDailyProfit).toBeNull();
    expect(email.text).toContain("当日总收益：—（今日暂无新净值 · 最近账户日 2026-12-17（1/1 只基金）：+¥159.66）");
    expect(email.text).toContain("今日收益 —");
  });
});

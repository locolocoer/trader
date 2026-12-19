import { describe, expect, it } from "vitest";
import type { FundDashboard } from "@trader/shared/contracts/fund";
import {
  buildCsv, buildHoldingsCsv, buildMonthlySummaryCsv, buildPerformanceCsv,
  buildPlanHistoryCsv, buildPlansCsv, buildTransactionsCsv, csvCell,
} from "@trader/shared/ledger-export";

function fixture(): FundDashboard {
  return {
    asOf: "2026-12-19",
    funds: [
      { code: "000001", name: "测试基金,甲", assetClass: "csi300", allocationKey: "csi300", category: "指数型", latestNav: 1.2345, navDate: "2026-12-18", navSource: "test" },
    ],
    positions: [{
      code: "000001", name: "测试基金,甲", assetClass: "csi300", assetClassLabel: "沪深300", allocationKey: "csi300",
      category: "指数型", company: null, shares: 1000, costBasis: 1100, avgCost: 1.1, latestNav: 1.2345,
      navDate: "2026-12-18", marketValue: 1234.5, holdingPnl: 134.5, holdingReturn: 0.1222727,
      realizedPnl: 0, totalPnl: 134.5, totalReturn: 0.1222727, totalBuyCost: 1100, weight: 1,
    }],
    transactions: [{
      id: 7, fundCode: "000001", planId: 3, scheduledDate: "2026-12-01", date: "2026-12-02",
      kind: "buy", amount: 200, shares: 162.7, nav: 1.229, fee: 0, platform: "=危险平台", note: "含,逗号和\"引号\"", source: "plan", createdAt: "2026-12-02T10:00:00.000Z",
    }],
    pendingOrders: [{
      id: 8, planId: 3, fundCode: "000001", scheduledDate: "2026-12-18", amount: 200, platform: "平台", note: "待确认", createdAt: "2026-12-18T10:00:00.000Z",
    }],
    plans: [{
      id: 3, fundCode: "000001", amount: 200, frequency: "daily", weekday: null, dayOfMonth: null,
      startDate: "2026-12-01", endDate: null, enabled: true, autoExecute: true, platform: "平台", note: "定投",
      createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-18T00:00:00.000Z", fundName: "测试基金,甲",
      assetClass: "csi300", pendingCount: 1, lastExecutedDate: "2026-12-02", nextExecutionDate: "2026-12-21",
      history: [
        { scheduledDate: "2026-12-18", status: "confirming", amount: 200, shares: null, nav: null, date: null, transactionId: null },
        { scheduledDate: "2026-12-01", status: "executed", amount: 200, shares: 162.7, nav: 1.229, date: "2026-12-02", transactionId: 7 },
      ],
      historySummary: {
        total: 2, executedCount: 1, executedAmount: 200, confirmingCount: 1, confirmingAmount: 200,
        investedAmount: 400, pendingCount: 1, skippedCount: 0, revokedCount: 0, truncated: false,
      },
    }],
    performance: {
      points: [
        { date: "2026-11-30", totalValue: 1000, netFlow: 100, cumulativeProfit: 0, cumulativeReturn: 0, dailyProfit: null, dailyReturn: null, cumulativeBuyCost: 1000, costReturn: null, targetCumulativeReturn: 0 },
        { date: "2026-12-01", totalValue: 1200, netFlow: 100, cumulativeProfit: 50, cumulativeReturn: 0.05, dailyProfit: 50, dailyReturn: 0.05, cumulativeBuyCost: 1100, costReturn: 0.04545, targetCumulativeReturn: 0.01 },
      ],
      summary: { elapsedDays: 1, cumulativeProfit: 50, cumulativeReturn: 0.05, annualizedReturn: null, targetStatus: "on-track", latestDailyReturn: 0.05 },
    },
    fundPerformance: {}, categories: [], confirmingAmount: 0, confirmingCount: 0, dcaInvestedAmount: 400,
    total: { marketValue: 1234.5, costBasis: 1100, holdingPnl: 134.5, holdingReturn: 0.1222727, realizedPnl: 0, totalPnl: 134.5, totalReturn: 0.1222727, totalBuyCost: 1100 },
    navUpdatedAt: null,
  } as unknown as FundDashboard;
}

describe("账本 CSV 导出", () => {
  it("转义引号、逗号，并阻止字符串被 Excel 当成公式", () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell("含,逗号\n和换行")).toBe('"含,逗号\n和换行"');
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell(-12.5)).toBe("-12.5");
    expect(csvCell(null)).toBe("");
    const csv = buildCsv(["名称", "金额"], [["甲", 12.5]]);
    expect(csv.startsWith("\uFEFF名称,金额\r\n甲,12.5\r\n")).toBe(true);
  });

  it("持仓、交易流水、计划和定投历史包含完整可读字段", () => {
    const dashboard = fixture();
    const holdings = buildHoldingsCsv(dashboard);
    expect(holdings).toContain('"测试基金,甲"');
    expect(holdings).toContain("持仓收益率(%)");
    expect(holdings).toContain("12.23");
    expect(holdings).toContain("100.00");

    const transactions = buildTransactionsCsv(dashboard);
    expect(transactions).toContain("份额待确认");
    expect(transactions).toContain("'=危险平台");
    expect(transactions).toContain('"含,逗号和""引号"""');
    expect(transactions.indexOf("2026-12-18")).toBeLessThan(transactions.indexOf("2026-12-02"));

    const plans = buildPlansCsv(dashboard);
    expect(plans).toContain("每日");
    expect(plans).toContain("2026-12-21");
    expect(plans).toContain("历史是否截断");
    expect(plans).toContain("待确认期数");

    const history = buildPlanHistoryCsv(dashboard);
    expect(history).toContain("份额待确认");
    expect(history).toContain("已执行");
    expect(history.indexOf("2026-12-18")).toBeLessThan(history.indexOf("2026-12-01"));
  });

  it("收益记录和月度汇总按账户日输出正式数据", () => {
    const dashboard = fixture();
    const performance = buildPerformanceCsv(dashboard);
    expect(performance).toContain("时间加权累计收益率(%)");
    expect(performance).toContain("2026-11-30,1000.00,100.00,,0.00");
    expect(performance).toContain("2026-12-01,1200.00,100.00,50.00,50.00,5.00");

    const monthly = buildMonthlySummaryCsv(dashboard);
    expect(monthly).toContain("月份,月收益,收益日数");
    expect(monthly).toContain("2026-11,0.00,0,,,,");
    expect(monthly).toContain("2026-12,50.00,1,2026-12-01,50.00,2026-12-01,50.00");
  });
});

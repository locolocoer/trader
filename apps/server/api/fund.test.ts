import { describe, expect, it } from "vitest";
import {
  calculateAccountDayPerformance,
  calculateFundPerformance,
  computeFundPositions,
  inferFundAllocationKey,
  inferFundAssetClass,
  isQdiiFund,
  isUsMarketHoliday,
  listPlanScheduledDates,
  planBuyIsConfirming,
  planBuyConfirmationDate,
  resolvePlanExecutions,
  resolvePendingPlanDates,
  type FundTransactionLike,
} from "@trader/shared/fund";
import { parsePingzhongData } from "./fund-source";
import { fundOpeningPositionInputSchema, fundOpeningPositionsInputSchema } from "@trader/shared/contracts/fund";

describe("基金分类识别", () => {
  it("按名称和天天基金类型细分资产", () => {
    expect(inferFundAssetClass("华安纳斯达克100ETF联接(QDII)A", "指数型-海外股票")).toBe("us_equity_broad");
    expect(inferFundAssetClass("沪深300ETF华泰柏瑞", "指数型-股票")).toBe("cn_equity_broad");
    expect(inferFundAssetClass("易方达中债7-10年期国开行债券指数", "债券型-长债")).toBe("bond_cn");
    expect(inferFundAssetClass("易方达黄金ETF联接A", "商品（不含QDII）")).toBe("gold");
    expect(inferFundAssetClass("易方达天天理财货币A", "货币型-普通货币")).toBe("cash");
    expect(inferFundAssetClass("恒生科技ETF", "指数型-海外股票")).toBe("hk_equity");
  });

  it("归入现有资产配置分类", () => {
    expect(inferFundAllocationKey("华安纳斯达克100ETF联接(QDII)A", "us_equity_broad")).toBe("nasdaq");
    expect(inferFundAllocationKey("沪深300ETF华泰柏瑞", "cn_equity_broad")).toBe("csi300");
    expect(inferFundAllocationKey("标普500ETF", "us_equity_broad")).toBe("sp500");
    expect(inferFundAllocationKey("南方标普红利低波50ETF", "cn_equity_sector")).toBe("dividend");
    expect(inferFundAllocationKey("易方达黄金ETF联接A", "gold")).toBe("gold");
    expect(inferFundAllocationKey("易方达中债7-10年期国开行债券指数", "bond_cn")).toBe("bond");
    expect(inferFundAllocationKey("易方达天天理财货币A", "cash")).toBe("cash");
    expect(inferFundAllocationKey("某科技主题混合", "cn_equity_sector")).toBe("tech");
  });
});

describe("QDII 定投交易日与确认日", () => {
  it("识别美股全天休市日", () => {
    expect(isUsMarketHoliday("2026-11-26")).toBe(true);
    expect(isUsMarketHoliday("2026-11-27")).toBe(false);
    expect(isUsMarketHoliday("2026-12-25")).toBe(true);
    expect(isUsMarketHoliday("2028-01-01")).toBe(false);
  });

  it("QDII 定投按 T+2 交易日确认，非 QDII 不走 T+2", () => {
    expect(planBuyConfirmationDate("us_equity_broad", "2026-12-15")).toBe("2026-12-17");
    expect(planBuyConfirmationDate("us_equity_broad", "2026-12-16")).toBe("2026-12-18");
    expect(planBuyConfirmationDate("us_equity_broad", "2026-12-24")).toBe("2026-12-29");
    expect(planBuyConfirmationDate("cn_equity_broad", "2026-12-15")).toBeNull();
  });

  it("T+1 境内基金在下一净值日前仍按确认中处理", () => {
    expect(isQdiiFund("南方标普红利低波50ETF联接A", "指数型-股票")).toBe(false);
    expect(isQdiiFund("博时黄金ETF联接C", "指数型-其他")).toBe(false);
    expect(isQdiiFund("富国互联科技股票A", "股票型")).toBe(false);
    expect(isQdiiFund("南方纳斯达克100指数发起(QDII)I", "指数型-海外股票")).toBe(true);
    expect(planBuyIsConfirming({
      fundName: "南方标普红利低波50ETF联接A",
      fundCategory: "指数型-股票",
      assetClass: "cn_equity_sector",
      transactionDate: "2026-12-17",
      navPoints: [{ date: "2026-12-16", nav: 1 }, { date: "2026-12-17", nav: 1.1 }],
      today: "2026-12-17",
    })).toBe(true);
    expect(planBuyIsConfirming({
      fundName: "南方标普红利低波50ETF联接A",
      fundCategory: "指数型-股票",
      assetClass: "cn_equity_sector",
      transactionDate: "2026-12-17",
      navPoints: [{ date: "2026-12-18", nav: 1.2 }],
      today: "2026-12-18",
    })).toBe(false);
  });

  it("QDII 仍按交易日 T+2，产品分类不只看资产类别", () => {
    expect(planBuyIsConfirming({
      fundName: "南方纳斯达克100指数发起(QDII)I",
      fundCategory: "指数型-海外股票",
      assetClass: "us_equity_broad",
      transactionDate: "2026-12-16",
      navPoints: [{ date: "2026-12-16", nav: 1 }],
      today: "2026-12-17",
    })).toBe(true);
    expect(planBuyIsConfirming({
      fundName: "南方纳斯达克100指数发起(QDII)I",
      fundCategory: "指数型-海外股票",
      assetClass: "us_equity_broad",
      transactionDate: "2026-12-15",
      navPoints: [{ date: "2026-12-16", nav: 1 }],
      today: "2026-12-17",
    })).toBe(false);
  });
});

describe("定投计划日期解析", () => {
  it("每月1日遇到周末顺延到下一交易日", () => {
    const navByDate = { "2026-11-02": 7.6887, "2026-12-01": 7.5499 };
    const executions = resolvePlanExecutions({
      id: 1, frequency: "monthly", startDate: "2026-11-01", endDate: null, weekday: null, dayOfMonth: 1,
    }, navByDate, "2026-12-16");
    expect(executions).toEqual([
      { planId: 1, scheduledDate: "2026-11-01", date: "2026-11-02", nav: 7.6887 },
      { planId: 1, scheduledDate: "2026-12-01", date: "2026-12-01", nav: 7.5499 },
    ]);
  });

  it("未来计划不提前买入；每周只在指定星期", () => {
    const executions = resolvePlanExecutions({
      id: 2, frequency: "weekly", startDate: "2026-12-14", endDate: null, weekday: 1, dayOfMonth: null,
    }, { "2026-12-14": 1, "2026-12-21": 2 }, "2026-12-20");
    expect(executions).toEqual([{ planId: 2, scheduledDate: "2026-12-14", date: "2026-12-14", nav: 1 }]);
    expect(listPlanScheduledDates({ frequency: "weekly", weekday: 1, dayOfMonth: null, startDate: "2026-12-14", endDate: null }, "2026-12-28"))
      .toEqual(["2026-12-14", "2026-12-21", "2026-12-28"]);
  });

  it("每个交易日计划直接使用实际公布净值的日期", () => {
    const executions = resolvePlanExecutions({
      id: 3, frequency: "daily", startDate: "2026-12-14", endDate: null, weekday: null, dayOfMonth: null,
    }, { "2026-12-11": 1, "2026-12-14": 2, "2026-12-15": 3 }, "2026-12-15");
    expect(executions.map((item) => item.date)).toEqual(["2026-12-14", "2026-12-15"]);
  });

  it("到期但净值未公布的期次进入份额待确认", () => {
    const monthly = resolvePendingPlanDates({
      frequency: "monthly", startDate: "2026-12-01", endDate: null, weekday: null, dayOfMonth: 17,
    }, { "2026-12-16": 1 }, "2026-12-17");
    expect(monthly).toEqual(["2026-12-17"]);

    const weekly = resolvePendingPlanDates({
      frequency: "weekly", startDate: "2026-12-14", endDate: null, weekday: 1, dayOfMonth: null,
    }, { "2026-12-14": 1 }, "2026-12-21");
    expect(weekly).toEqual(["2026-12-21"]);
  });

  it("每日计划只按工作日生成待确认期次，周末不算", () => {
    const plan = {
      frequency: "daily" as const, startDate: "2026-12-14", endDate: null, weekday: null, dayOfMonth: null,
    };
    expect(resolvePendingPlanDates(plan, { "2026-12-15": 1 }, "2026-12-18"))
      .toEqual(["2026-12-16", "2026-12-17", "2026-12-18"]);
    expect(resolvePendingPlanDates(plan, { "2026-12-15": 1 }, "2026-12-19"))
      .toEqual(["2026-12-16", "2026-12-17", "2026-12-18"]);
  });
});

describe("基金持仓与收益计算", () => {
  const funds = [{ code: "510300", name: "沪深300ETF", assetClass: "cn_equity_broad" as const, category: "指数型-股票" }];
  const transactions: FundTransactionLike[] = [
    { id: 1, fundCode: "510300", date: "2026-11-02", kind: "buy", amount: 999, shares: 100, nav: 9.99, fee: 1 },
    { id: 2, fundCode: "510300", date: "2026-12-01", kind: "buy", amount: 1000, shares: 100, nav: 10, fee: 0 },
    { id: 3, fundCode: "510300", date: "2026-12-10", kind: "sell", amount: 550, shares: 50, nav: 11, fee: 0 },
  ];

  it("按移动加权平均成本算持仓和已实现收益", () => {
    const positions = computeFundPositions(transactions, funds, { "510300": [{ date: "2026-12-15", nav: 12 }] });
    const position = positions[0];
    expect(position.shares).toBeCloseTo(150, 8);
    expect(position.costBasis).toBeCloseTo(1500, 8);
    expect(position.realizedPnl).toBeCloseTo(50, 8);
    expect(position.marketValue).toBeCloseTo(1800, 8);
    expect(position.holdingPnl).toBeCloseTo(300, 8);
    expect(position.totalPnl).toBeCloseTo(350, 8);
    expect(position.totalReturn).toBeCloseTo(350 / 2000, 8);
  });

  it("自动生成逐日市值并得到 TWR 收益", () => {
    const navByFund = { "510300": [{ date: "2026-11-02", nav: 9.99 }, { date: "2026-12-01", nav: 10 }, { date: "2026-12-10", nav: 11 }, { date: "2026-12-15", nav: 12 }] };
    const result = calculateFundPerformance(transactions, navByFund);
    expect(result.points.length).toBe(5);
    expect(result.points.at(-1)?.cumulativeProfit).toBeCloseTo(350, 8);
    expect(result.points.at(-1)?.dailyProfit).toBeCloseTo(150, 8);
    expect(result.points.at(-1)?.cumulativeBuyCost).toBeCloseTo(2000, 8);
    expect(result.points.at(-1)?.costReturn).toBeCloseTo(350 / 2000, 8);
    expect(result.summary.cumulativeReturn).toBeGreaterThan(0.1);
    expect(result.summary.targetStatus).toBe("on-track");
  });

  it("QDII 净值归到下一交易日，账户日总收益与曲线一致", () => {
    const mixedFunds = [
      { code: "510300", name: "沪深300ETF", category: "指数型-股票" },
      { code: "160213", name: "国泰纳斯达克100指数", category: "指数型-海外股票" },
    ];
    const mixedTransactions: FundTransactionLike[] = [
      { id: 1, fundCode: "510300", date: "2026-12-16", kind: "buy", amount: 100, shares: 100, nav: 1, fee: 0 },
      { id: 2, fundCode: "160213", date: "2026-12-16", kind: "buy", amount: 100, shares: 100, nav: 1, fee: 0 },
    ];
    const mixedNavByFund = {
      "510300": [{ date: "2026-12-16", nav: 1 }, { date: "2026-12-17", nav: 1 }, { date: "2026-12-18", nav: 1.1 }],
      "160213": [{ date: "2026-12-16", nav: 1 }, { date: "2026-12-17", nav: 2 }],
    };
    const raw = calculateFundPerformance(mixedTransactions, mixedNavByFund);
    expect(raw.points.at(-1)?.date).toBe("2026-12-18");
    expect(raw.points.at(-1)?.dailyProfit).toBeCloseTo(10, 8);

    const result = calculateAccountDayPerformance(mixedTransactions, mixedFunds, mixedNavByFund, "2026-12-18");
    expect(result.performance.points.at(-1)?.date).toBe("2026-12-18");
    expect(result.performance.points.at(-1)?.dailyProfit).toBeCloseTo(110, 8);
    expect(result.performance.points.at(-1)?.cumulativeProfit).toBeCloseTo(110, 8);
    expect(result.fundPerformance["160213"].points.at(-1)?.date).toBe("2026-12-18");
    expect(result.fundPerformance["160213"].points.at(-1)?.dailyProfit).toBeCloseTo(100, 8);
    expect(result.fundPerformance["510300"].points.at(-1)?.dailyProfit).toBeCloseTo(10, 8);
    const latestDailySum = Object.values(result.fundPerformance)
      .reduce((sum, series) => sum + (series.points.at(-1)?.dailyProfit ?? 0), 0);
    expect(latestDailySum).toBeCloseTo(110, 8);
  });

  it("QDII 周五的净值收益顺延到下一交易日（周一）", () => {
    const mixedFunds = [
      { code: "510300", name: "沪深300ETF", category: "指数型-股票" },
      { code: "160213", name: "国泰纳斯达克100指数", category: "指数型-海外股票" },
    ];
    const mixedTransactions: FundTransactionLike[] = [
      { id: 1, fundCode: "510300", date: "2026-12-17", kind: "buy", amount: 100, shares: 100, nav: 1, fee: 0 },
      { id: 2, fundCode: "160213", date: "2026-12-17", kind: "buy", amount: 100, shares: 100, nav: 1, fee: 0 },
    ];
    const mixedNavByFund = {
      "510300": [{ date: "2026-12-17", nav: 1 }, { date: "2026-12-18", nav: 1 }, { date: "2026-12-21", nav: 1 }],
      "160213": [{ date: "2026-12-17", nav: 1 }, { date: "2026-12-18", nav: 2 }],
    };
    const raw = calculateFundPerformance(mixedTransactions, mixedNavByFund);
    expect(raw.points.find((point) => point.date === "2026-12-18")?.dailyProfit).toBeCloseTo(100, 8);

    const result = calculateAccountDayPerformance(mixedTransactions, mixedFunds, mixedNavByFund, "2026-12-21");
    expect(result.performance.points.at(-1)?.date).toBe("2026-12-21");
    expect(result.performance.points.at(-1)?.dailyProfit).toBeCloseTo(100, 8);
    expect(result.fundPerformance["160213"].points.at(-1)?.date).toBe("2026-12-21");
    expect(result.fundPerformance["160213"].points.at(-1)?.dailyProfit).toBeCloseTo(100, 8);
  });
});

describe("净值文件解析", () => {
  it("把北京时间零点时间戳转成正确日期", () => {
    const text = 'var Data_netWorthTrend = [{"x":1797177600000,"y":4.0736,"equityReturn":0.24},{"x":1797264000000,"y":4.0666,"equityReturn":-0.17}];';
    const points = parsePingzhongData(text, "cn_equity_broad");
    expect(points.map((point) => point.date)).toEqual(["2026-12-14", "2026-12-15"]);
    expect(points.at(-1)?.nav).toBeCloseTo(4.0666, 8);
  });

  it("合并累计净值序列，供定投回测使用", () => {
    const text = 'var Data_ACWorthTrend = [[1797177600000,4.8],[1797264000000,4.82]]; var Data_netWorthTrend = [{"x":1797177600000,"y":4.0736,"equityReturn":0.24},{"x":1797264000000,"y":4.0666,"equityReturn":-0.17}];';
    const points = parsePingzhongData(text, "cn_equity_broad");
    expect(points.map((point) => point.cumulativeNav)).toEqual([4.8, 4.82]);
  });

  it("货币基金按 1 元净值生成日期序列", () => {
    const text = 'var Data_millionCopiesIncome = [[1797177600000,0.3071],[1797264000000,0.2966]];';
    const points = parsePingzhongData(text, "cash");
    expect(points.length).toBe(2);
    expect(points.every((point) => point.nav === 1)).toBe(true);
  });
});

describe("期初持仓", () => {
  it("按当前市值和总成本记账", () => {
    const funds = [{ code: "510300", name: "沪深300ETF", assetClass: "cn_equity_broad" as const, category: "指数型-股票" }];
    const opening: FundTransactionLike[] = [
      { id: 1, fundCode: "510300", date: "2026-12-15", kind: "buy", amount: 9000, shares: 5000, nav: 2, fee: 0 },
    ];
    const position = computeFundPositions(opening, funds, { "510300": [{ date: "2026-12-15", nav: 2 }] })[0];
    expect(position.marketValue).toBeCloseTo(10000, 8);
    expect(position.costBasis).toBeCloseTo(9000, 8);
    expect(position.avgCost).toBeCloseTo(1.8, 8);
    expect(position.holdingPnl).toBeCloseTo(1000, 8);
    expect(position.totalReturn).toBeCloseTo(1000 / 9000, 8);
  });

  it("同一基金的多笔期初持仓按份额和成本合计", () => {
    const funds = [{ code: "510300", name: "沪深300ETF", assetClass: "cn_equity_broad" as const, category: "指数型-股票" }];
    const opening: FundTransactionLike[] = [
      { id: 1, fundCode: "510300", date: "2026-12-15", kind: "buy", amount: 9000, shares: 5000, nav: 2, fee: 0, source: "opening" },
      { id: 2, fundCode: "510300", date: "2026-12-15", kind: "buy", amount: 5000, shares: 2500, nav: 2, fee: 0, source: "opening" },
    ];
    const position = computeFundPositions(opening, funds, { "510300": [{ date: "2026-12-15", nav: 2 }] })[0];
    expect(position.shares).toBeCloseTo(7500, 8);
    expect(position.costBasis).toBeCloseTo(14000, 8);
    expect(position.marketValue).toBeCloseTo(15000, 8);
    expect(position.holdingPnl).toBeCloseTo(1000, 8);
    expect(position.avgCost).toBeCloseTo(14000 / 7500, 8);
    expect(position.totalBuyCost).toBeCloseTo(14000, 8);
  });
});

describe("期初持仓输入", () => {
  it("支持持有份额或持有金额，且只能二选一", () => {
    expect(fundOpeningPositionInputSchema.safeParse({ fundCode: "000001", shares: 1000, costBasis: 900 }).success).toBe(true);
    expect(fundOpeningPositionInputSchema.safeParse({ fundCode: "000001", marketValue: 1000, costBasis: 900 }).success).toBe(true);
    expect(fundOpeningPositionInputSchema.safeParse({ fundCode: "000001", shares: 1000, marketValue: 1000, costBasis: 900 }).success).toBe(false);
    expect(fundOpeningPositionInputSchema.safeParse({ fundCode: "000001", costBasis: 900 }).success).toBe(false);
  });

  it("支持一次提交多笔且不允许空列表", () => {
    expect(fundOpeningPositionsInputSchema.safeParse({
      fundCode: "000001",
      entries: [
        { shares: 1000, costBasis: 900, platform: "支付宝" },
        { shares: 500, costBasis: 400, platform: "天天基金" },
      ],
    }).success).toBe(true);
    expect(fundOpeningPositionsInputSchema.safeParse({ fundCode: "000001", entries: [] }).success).toBe(false);
    expect(fundOpeningPositionsInputSchema.safeParse({ fundCode: "000001", entries: [{ costBasis: 900 }] }).success).toBe(false);
  });
});

describe("期初持仓的收益口径", () => {
  it("期初成本差不制造虚假的 TWR 日收益，但计入累计收益", () => {
    const openingA: FundTransactionLike = {
      id: 1, fundCode: "A", date: "2026-12-14", kind: "buy", amount: 100, shares: 50, nav: 2, fee: 0, source: "opening",
    };
    const openingB: FundTransactionLike = {
      id: 2, fundCode: "B", date: "2026-12-15", kind: "buy", amount: 100, shares: 500, nav: 2, fee: 0, source: "opening",
    };
    const navByFund = {
      A: [{ date: "2026-12-14", nav: 2 }],
      B: [{ date: "2026-12-15", nav: 2 }],
    };
    const result = calculateFundPerformance([openingA, openingB], navByFund);
    expect(result.summary.latestDailyReturn).toBeCloseTo(0, 8);
    expect(result.points[2]?.cumulativeProfit).toBeCloseTo(900, 8);
    expect(result.summary.cumulativeReturn).toBeCloseTo(0, 8);
    expect(result.summary.cumulativeProfit).toBeCloseTo(900, 8);
  });

  it("期初持仓在登记当天也计入净值涨跌的今日收益", () => {
    const opening: FundTransactionLike = {
      id: 1, fundCode: "510300", date: "2026-12-16", kind: "buy", amount: 900, shares: 500, nav: 2, fee: 0, source: "opening",
    };
    const navByFund = {
      "510300": [{ date: "2026-12-15", nav: 1.9 }, { date: "2026-12-16", nav: 2 }],
    };
    const result = calculateFundPerformance([opening], navByFund);
    expect(result.points.at(-1)?.dailyProfit).toBeCloseTo(50, 8);
    expect(result.summary.cumulativeReturn).toBeCloseTo(0, 8);
    expect(result.summary.cumulativeProfit).toBeCloseTo(100, 8);
  });

  it("同一基金多笔期初持仓的当日收益与累计收益都按合计口径计算", () => {
    const openings: FundTransactionLike[] = [
      { id: 1, fundCode: "510300", date: "2026-12-16", kind: "buy", amount: 900, shares: 500, nav: 2, fee: 0, source: "opening" },
      { id: 2, fundCode: "510300", date: "2026-12-16", kind: "buy", amount: 500, shares: 300, nav: 2, fee: 0, source: "opening" },
    ];
    const navByFund = {
      "510300": [{ date: "2026-12-15", nav: 1.9 }, { date: "2026-12-16", nav: 2 }],
    };
    const result = calculateFundPerformance(openings, navByFund);
    expect(result.points.at(-1)?.dailyProfit).toBeCloseTo(80, 8);
    expect(result.summary.cumulativeProfit).toBeCloseTo(200, 8);
    expect(result.summary.cumulativeReturn).toBeCloseTo(0, 8);
  });
});

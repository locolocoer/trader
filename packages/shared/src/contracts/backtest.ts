import { z } from "zod";
import { dateStringSchema, fundCodeSchema, fundPlanFrequencySchema, type FundAssetClass, type FundPlanFrequency } from "./fund";

export const fundBacktestInputSchema = z.object({
  fundCode: fundCodeSchema,
  startDate: dateStringSchema,
  endDate: dateStringSchema,
  frequency: fundPlanFrequencySchema,
  amount: z.number().finite().positive().max(1_000_000_000),
  /** 不传时按开始日期的星期/日期自动对齐。 */
  weekday: z.number().int().min(1).max(7).optional().nullable(),
  dayOfMonth: z.number().int().min(1).max(31).optional().nullable(),
}).superRefine((value, ctx) => {
  if (value.endDate < value.startDate) {
    ctx.addIssue({ code: "custom", path: ["endDate"], message: "结束日期不能早于开始日期" });
  }
});

export type FundBacktestInput = z.infer<typeof fundBacktestInputSchema>;

export type FundBacktestFundOption = {
  code: string;
  name: string;
  category: string;
  assetClass: FundAssetClass;
  assetClassLabel: string;
  navStart: string;
  navEnd: string;
  navCount: number;
};

export type FundBacktestNavBasis = "cumulative" | "unit";

export type FundBacktestPoint = {
  date: string;
  shares: number;
  nav: number;
  invested: number;
  marketValue: number;
  profit: number;
};

export type FundBacktestResult = {
  fundCode: string;
  fundName: string;
  navBasis: FundBacktestNavBasis;
  startDate: string;
  endDate: string;
  frequency: FundPlanFrequency;
  weekday: number | null;
  dayOfMonth: number | null;
  amount: number;
  executionCount: number;
  firstPurchaseDate: string;
  lastPurchaseDate: string;
  endingNavDate: string;
  endingNav: number;
  totalInvested: number;
  endingShares: number;
  endingValue: number;
  profit: number;
  returnRate: number;
  annualizedReturn: number | null;
  /** 最大回撤幅度（正数，0 = 没有回撤），基于回测区间的累计净值序列。 */
  maxDrawdown: number;
  maxDrawdownPeakDate: string | null;
  maxDrawdownTroughDate: string | null;
  curve: FundBacktestPoint[];
};

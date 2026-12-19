import { z } from "zod";

export const FUND_CODE_PATTERN = /^\d{6}$/;
export const fundCodeSchema = z.string().regex(FUND_CODE_PATTERN, "基金代码应为 6 位数字");
export const dateStringSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式应为 YYYY-MM-DD");

export const FUND_ASSET_CLASSES = [
  "cn_equity_broad",
  "cn_equity_sector",
  "hk_equity",
  "us_equity_broad",
  "us_equity_sector",
  "global_equity",
  "bond_cn",
  "bond_us",
  "gold",
  "commodity",
  "cash",
  "alternative",
  "other",
] as const;

export type FundAssetClass = (typeof FUND_ASSET_CLASSES)[number];

export const FUND_ASSET_CLASS_LABELS: Record<FundAssetClass, string> = {
  cn_equity_broad: "A股宽基",
  cn_equity_sector: "A股行业/主题",
  hk_equity: "港股",
  us_equity_broad: "美股宽基",
  us_equity_sector: "美股行业/主题",
  global_equity: "全球/海外股票",
  bond_cn: "境内债券",
  bond_us: "美元债",
  gold: "黄金",
  commodity: "商品",
  cash: "货币/现金管理",
  alternative: "另类",
  other: "其他",
};

export const fundAssetClassSchema = z.enum(FUND_ASSET_CLASSES);
export const fundPlanFrequencySchema = z.enum(["daily", "weekly", "monthly"]);
export type FundPlanFrequency = z.infer<typeof fundPlanFrequencySchema>;
export const fundTransactionKindSchema = z.enum(["buy", "sell"]);
export type FundTransactionKind = z.infer<typeof fundTransactionKindSchema>;

/**
 * 现有资产配置分类（与网站旧版 holdings 的七个目标分类 + 现金一一对应）。
 * 基金通过 allocationKey 归属到这些分类，分类的市值再由各基金账本汇总。
 */
export const FUND_ALLOCATION_KEYS = ["csi300", "nasdaq", "sp500", "dividend", "tech", "bond", "gold", "cash"] as const;
export type FundAllocationKey = (typeof FUND_ALLOCATION_KEYS)[number];
export const fundAllocationKeySchema = z.enum(FUND_ALLOCATION_KEYS);
export const FUND_ALLOCATION_META: Record<FundAllocationKey, { label: string; target: number | null; color: string }> = {
  csi300: { label: "沪深300", target: 5, color: "#5eead4" },
  nasdaq: { label: "纳指100", target: 45, color: "#60a5fa" },
  sp500: { label: "标普500", target: 10, color: "#f472b6" },
  dividend: { label: "标普红利低波50", target: 5, color: "#fbbf24" },
  tech: { label: "其他科技", target: 15, color: "#a78bfa" },
  bond: { label: "债券基金", target: 15, color: "#34d399" },
  gold: { label: "黄金", target: 5, color: "#fb923c" },
  cash: { label: "现金", target: null, color: "#94a3b8" },
};

export const fundInfoSchema = z.object({
  code: fundCodeSchema,
  name: z.string().min(1).max(120),
  assetClass: fundAssetClassSchema,
  allocationKey: fundAllocationKeySchema,
  category: z.string().max(80),
  company: z.string().max(120).nullable().optional(),
  latestNav: z.number().positive().nullable(),
  navDate: dateStringSchema.nullable(),
  navSource: z.string().max(40),
});

export type FundInfo = z.infer<typeof fundInfoSchema>;

export const fundPlanInputSchema = z.object({
  fundCode: fundCodeSchema,
  amount: z.number().finite().positive().max(1_000_000_000),
  frequency: fundPlanFrequencySchema,
  weekday: z.number().int().min(1).max(5).optional().nullable(),
  dayOfMonth: z.number().int().min(1).max(28).optional().nullable(),
  startDate: dateStringSchema,
  endDate: dateStringSchema.nullable().optional(),
  enabled: z.boolean().default(true),
  autoExecute: z.boolean().default(true),
  platform: z.string().max(60).nullable().optional(),
  note: z.string().max(120).nullable().optional(),
}).superRefine((plan, ctx) => {
  if (plan.frequency === "weekly" && !plan.weekday) {
    ctx.addIssue({ code: "custom", message: "每周定投需要选择星期几", path: ["weekday"] });
  }
  if (plan.frequency === "monthly" && !plan.dayOfMonth) {
    ctx.addIssue({ code: "custom", message: "每月定投需要选择日期", path: ["dayOfMonth"] });
  }
  if (plan.endDate && plan.endDate < plan.startDate) {
    ctx.addIssue({ code: "custom", message: "结束日期不能早于开始日期", path: ["endDate"] });
  }
});

export type FundPlanInput = z.infer<typeof fundPlanInputSchema>;

export type FundPlan = FundPlanInput & {
  id: number;
  createdAt: string;
  updatedAt: string;
};

export type FundPlanHistoryStatus = "executed" | "pending" | "skipped" | "revoked" | "confirming";

export type FundPlanHistoryEntry = {
  scheduledDate: string;
  status: FundPlanHistoryStatus;
  /** 已执行时是实际记账金额；未执行时是当前计划金额 */
  amount: number;
  shares: number | null;
  nav: number | null;
  /** 实际记账日，未执行时为 null */
  date: string | null;
  transactionId: number | null;
};

export type FundPlanHistorySummary = {
  total: number;
  executedCount: number;
  executedAmount: number;
  /** 已提交但净值尚未公布、份额待确认的定投期次 */
  confirmingCount: number;
  confirmingAmount: number;
  /** 已执行金额 + 份额待确认金额 */
  investedAmount: number;
  pendingCount: number;
  skippedCount: number;
  revokedCount: number;
  truncated: boolean;
};

export type FundPlanView = FundPlan & {
  fundName: string;
  assetClass: FundAssetClass;
  pendingCount: number;
  lastExecutedDate: string | null;
  nextExecutionDate: string | null;
  /** 最近的历史期次（新到旧）；完整数量见 historySummary.total */
  history: FundPlanHistoryEntry[];
  historySummary: FundPlanHistorySummary;
};

/** 已发起但尚未确认份额的定投订单。金额已从现金账户扣除，净值公布后转为正式交易。 */
export type FundPendingOrder = {
  id: number;
  planId: number;
  fundCode: string;
  scheduledDate: string;
  amount: number;
  platform: string | null;
  note: string | null;
  createdAt: string;
};

export type FundTransaction = {
  id: number;
  fundCode: string;
  planId: number | null;
  scheduledDate: string | null;
  date: string;
  kind: FundTransactionKind;
  /** 成交金额（份额 × 净值），不含手续费 */
  amount: number;
  shares: number;
  nav: number;
  fee: number;
  platform: string | null;
  note: string | null;
  source: "manual" | "plan" | "opening";
  createdAt: string;
};

export type FundPosition = {
  code: string;
  name: string;
  assetClass: FundAssetClass;
  assetClassLabel: string;
  allocationKey: FundAllocationKey;
  category: string;
  company: string | null;
  shares: number;
  costBasis: number;
  avgCost: number;
  latestNav: number;
  navDate: string;
  marketValue: number;
  holdingPnl: number;
  holdingReturn: number;
  realizedPnl: number;
  totalPnl: number;
  totalReturn: number;
  totalBuyCost: number;
  weight: number;
};

export type FundPerformancePoint = {
  date: string;
  totalValue: number;
  netFlow: number;
  cumulativeProfit: number;
  cumulativeReturn: number;
  /** 最新账户日当日的收益额（QDII 净值归入下一交易日，已扣除申赎/期初新增资金影响） */
  dailyProfit: number | null;
  dailyReturn: number | null;
  /** 截至该日的累计买入成本（含期初持仓与手续费） */
  cumulativeBuyCost: number;
  /** 按累计投入成本计算的累计收益率，用于收益曲线；无成本时为 null */
  costReturn: number | null;
  targetCumulativeReturn: number;
};

export type FundPerformanceSummary = {
  elapsedDays: number;
  cumulativeProfit: number;
  cumulativeReturn: number;
  annualizedReturn: number | null;
  targetStatus: "empty" | "baseline" | "insufficient" | "on-track" | "behind";
  latestDailyReturn: number | null;
};

export type FundPerformanceSeries = {
  points: FundPerformancePoint[];
  summary: FundPerformanceSummary;
};

export type FundEstimateConfidence = "index" | "reference";

export type FundEstimateBenchmark = "nasdaq" | "sp500" | "csi300" | "chip" | "dividend" | "bond" | "gold";

export type FundEstimateItem = {
  code: string;
  accountDate: string;
  estimatedProfit: number;
  /** 基准行情的当日涨跌幅（0.01 = 1%），用于展示与核对 */
  estimatedReturn: number;
  benchmark: FundEstimateBenchmark;
  benchmarkLabel: string;
  confidence: FundEstimateConfidence;
  quoteTime: string;
};

export type FundNextTradingDayEstimate = {
  accountDate: string;
  quoteTime: string;
  items: Record<string, FundEstimateItem>;
  estimatedCount: number;
  totalEstimatedProfit: number;
};

export type FundEstimatesPayload = {
  asOf: string;
  generatedAt: string;
  items: Record<string, FundEstimateItem>;
  estimatedCount: number;
  totalEstimatedProfit: number;
  /** 周末/休市时提前给出的下一交易日 QDII 预估（仅使用最近一个完整美股交易日）。 */
  nextTradingDay?: FundNextTradingDayEstimate;
};

export type FundCategorySummary = {
  key: FundAllocationKey;
  label: string;
  target: number | null;
  color: string;
  /** 本分类下各基金账本的当前市值合计 */
  marketValue: number;
  weight: number;
  fundCount: number;
  profit: number;
  funds: FundPosition[];
};

export type FundDashboard = {
  asOf: string;
  funds: FundInfo[];
  positions: FundPosition[];
  plans: FundPlanView[];
  pendingOrders: FundPendingOrder[];
  /** QDII 定投已成交、但份额尚未确认的金额和期数 */
  confirmingAmount: number;
  confirmingCount: number;
  /** 全部定投的累计投入，含份额待确认的金额 */
  dcaInvestedAmount: number;
  transactions: FundTransaction[];
  total: {
    marketValue: number;
    costBasis: number;
    holdingPnl: number;
    holdingReturn: number;
    realizedPnl: number;
    totalPnl: number;
    totalReturn: number;
    totalBuyCost: number;
  };
  categories: FundCategorySummary[];
  performance: FundPerformanceSeries;
  /** 每只基金自己的累计收益曲线，key 为基金代码 */
  fundPerformance: Record<string, FundPerformanceSeries>;
  navUpdatedAt: string | null;
}

/** 审计页全量数据：交易记录和份额待确认订单，不受 dashboard 的 500 条截断限制。 */
export type FundAuditReport = {
  asOf: string;
  funds: FundInfo[];
  transactions: FundTransaction[];
  pendingOrders: FundPendingOrder[];
};

export const fundResolveInputSchema = z.object({ code: fundCodeSchema });

export const fundAllocationInputSchema = z.object({
  code: fundCodeSchema,
  allocationKey: fundAllocationKeySchema,
});

export const fundManualTransactionInputSchema = z.object({
  fundCode: fundCodeSchema,
  date: dateStringSchema,
  kind: fundTransactionKindSchema,
  /** 买入：投入的现金总额（含手续费）；卖出：卖出份额。 */
  amount: z.number().finite().positive().max(1_000_000_000),
  fee: z.number().finite().min(0).max(1_000_000_000).default(0),
  platform: z.string().max(60).nullable().optional(),
  note: z.string().max(120).nullable().optional(),
});

export type FundManualTransactionInput = z.infer<typeof fundManualTransactionInputSchema>;

/**
 * 补记已有持仓：新界面直接给出持有份额与持仓总成本；
 * marketValue 保留给已发布客户端，服务端会按最新净值折算份额。
 */
export const fundOpeningPositionInputSchema = z.object({
  fundCode: fundCodeSchema,
  shares: z.number().finite().positive().max(1_000_000_000).optional(),
  marketValue: z.number().finite().positive().max(1_000_000_000).optional(),
  costBasis: z.number().finite().min(0).max(1_000_000_000),
  platform: z.string().max(60).nullable().optional(),
  note: z.string().max(120).nullable().optional(),
}).superRefine((value, ctx) => {
  if ((value.shares === undefined) === (value.marketValue === undefined)) {
    ctx.addIssue({ code: "custom", message: "请提供持有份额或持有金额之一", path: ["shares"] });
  }
});

export type FundOpeningPositionInput = z.infer<typeof fundOpeningPositionInputSchema>;

/**
 * 同一只基金可以有多笔期初持仓（例如在支付宝、天天基金、券商分别持有）。
 * 每笔独立记录份额、成本和平台，汇总计算收益时与单笔期初持仓口径一致。
 */
const fundOpeningEntryInputSchema = z.object({
  shares: z.number().finite().positive().max(1_000_000_000).optional(),
  marketValue: z.number().finite().positive().max(1_000_000_000).optional(),
  costBasis: z.number().finite().min(0).max(1_000_000_000),
  platform: z.string().max(60).nullable().optional(),
  note: z.string().max(120).nullable().optional(),
}).superRefine((value, ctx) => {
  if ((value.shares === undefined) === (value.marketValue === undefined)) {
    ctx.addIssue({ code: "custom", message: "请提供持有份额或持有金额之一", path: ["shares"] });
  }
});

export const fundOpeningPositionsInputSchema = z.object({
  fundCode: fundCodeSchema,
  entries: z.array(fundOpeningEntryInputSchema).min(1).max(20),
});

export type FundOpeningEntryInput = z.infer<typeof fundOpeningEntryInputSchema>;
export type FundOpeningPositionsInput = z.infer<typeof fundOpeningPositionsInputSchema>;

export const fundTransactionDeleteInputSchema = z.object({ id: z.number().int().positive() });

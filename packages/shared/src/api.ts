import type {
  FundAllocationKey,
  FundAuditReport,
  FundDashboard,
  FundEstimatesPayload,
  FundInfo,
  FundManualTransactionInput,
  FundOpeningPositionInput,
  FundOpeningPositionsInput,
  FundPlanInput,
  FundPlanView,
  FundTransaction,
} from "./contracts/fund";
import type { IntradayPayload, MarketHistory, MarketHistoryAsset, MarketIntradayAsset, MarketQuotes } from "./contracts/market";
import type { CashAccount, CashAccountCalibrateInput } from "./contracts/cash";
import type { FundBacktestFundOption, FundBacktestInput, FundBacktestResult } from "./contracts/backtest";

export type SessionUser = {
  id: number;
  unionId: string;
  name?: string | null;
  email?: string | null;
  avatar?: string | null;
  role?: string;
};

/** Web 端实现这个接口；Rust 桌面端独立适配同一后端契约。界面层只依赖接口，不依赖 tRPC 或浏览器运行时。 */
export interface TraderApi {
  session(): Promise<SessionUser | null>;
  login(password: string): Promise<void>;
  logout(): Promise<void>;
  getFundDashboard(): Promise<FundDashboard>;
  getFundEstimates(): Promise<FundEstimatesPayload>;
  getFundAudit(): Promise<FundAuditReport>;
  resolveFund(code: string): Promise<FundInfo>;
  refreshFunds(): Promise<FundDashboard>;
  createPlan(input: FundPlanInput): Promise<FundPlanView>;
  updatePlan(id: number, input: FundPlanInput): Promise<void>;
  deletePlan(id: number): Promise<void>;
  resetPlan(id: number): Promise<void>;
  setFundAllocation(code: string, allocationKey: FundAllocationKey): Promise<void>;
  addTransaction(input: FundManualTransactionInput): Promise<FundTransaction>;
  createOpeningPosition(input: FundOpeningPositionInput): Promise<FundTransaction>;
  createOpeningPositions(input: FundOpeningPositionsInput): Promise<FundTransaction[]>;
  getCashAccount(): Promise<CashAccount>;
  calibrateCashAccount(input: CashAccountCalibrateInput): Promise<CashAccount>;
  deleteTransaction(id: number): Promise<void>;
  getMarketQuotes(): Promise<MarketQuotes>;
  getMarketHistory(asset: MarketHistoryAsset): Promise<MarketHistory>;
  getMarketIntraday(asset: MarketIntradayAsset): Promise<IntradayPayload>;
  getBacktestFunds(): Promise<FundBacktestFundOption[]>;
  runFundBacktest(input: FundBacktestInput): Promise<FundBacktestResult>;
  openExternal?(url: string): Promise<void> | void;
}

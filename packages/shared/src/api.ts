import type {
  FundAllocationKey,
  FundDashboard,
  FundInfo,
  FundManualTransactionInput,
  FundPlanInput,
  FundPlanView,
  FundTransaction,
} from "./contracts/fund";
import type { IntradayPayload, MarketHistory, MarketHistoryAsset, MarketIntradayAsset, MarketQuotes } from "./contracts/market";
import type { PortfolioPayload } from "./contracts/portfolio";

export type SessionUser = {
  id: number;
  unionId: string;
  name?: string | null;
  email?: string | null;
  avatar?: string | null;
  role?: string;
};

export type LegacySnapshot = {
  payload: PortfolioPayload;
  revision: number;
  updatedAt: string;
};

/** Web 与桌面端各自实现这个接口；界面层只依赖接口，不依赖 tRPC 或 Electron。 */
export interface TraderApi {
  session(): Promise<SessionUser | null>;
  login(password: string): Promise<void>;
  logout(): Promise<void>;
  getFundDashboard(): Promise<FundDashboard>;
  resolveFund(code: string): Promise<FundInfo>;
  refreshFunds(): Promise<FundDashboard>;
  createPlan(input: FundPlanInput): Promise<FundPlanView>;
  updatePlan(id: number, input: FundPlanInput): Promise<void>;
  deletePlan(id: number): Promise<void>;
  setFundAllocation(code: string, allocationKey: FundAllocationKey): Promise<void>;
  addTransaction(input: FundManualTransactionInput): Promise<FundTransaction>;
  deleteTransaction(id: number): Promise<void>;
  getMarketQuotes(): Promise<MarketQuotes>;
  getMarketHistory(asset: MarketHistoryAsset): Promise<MarketHistory>;
  getMarketIntraday(asset: MarketIntradayAsset): Promise<IntradayPayload>;
  getLegacySnapshot(): Promise<LegacySnapshot | null>;
  openExternal?(url: string): Promise<void> | void;
}

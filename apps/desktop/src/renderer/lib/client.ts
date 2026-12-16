import type { TraderApi, SessionUser } from "@trader/shared/api";
import type { FundAllocationKey, FundInfo, FundManualTransactionInput, FundOpeningPositionInput, FundOpeningPositionsInput, FundPlanInput, FundPlanView, FundTransaction } from "@trader/shared/contracts/fund";
import type { IntradayPayload, MarketHistory, MarketHistoryAsset, MarketIntradayAsset, MarketQuotes } from "@trader/shared/contracts/market";
import type { CashAccount, CashAccountCalibrateInput } from "@trader/shared/contracts/cash";

const backend = window.api.backend;

export const desktopApi: TraderApi = {
  async session(): Promise<SessionUser | null> {
    const result = await backend.session();
    return result.authenticated && result.user ? result.user as SessionUser : null;
  },
  async login(password: string): Promise<void> {
    await backend.login(password);
  },
  async logout(): Promise<void> {
    await backend.logout();
  },
  getFundDashboard: () => backend.query("fund.dashboard") as Promise<Awaited<ReturnType<TraderApi["getFundDashboard"]>>>,
  async resolveFund(code: string): Promise<FundInfo> {
    return backend.mutate("fund.resolve", { code }) as Promise<FundInfo>;
  },
  async refreshFunds() {
    return backend.mutate("fund.refresh") as Promise<Awaited<ReturnType<TraderApi["getFundDashboard"]>>>;
  },
  async createPlan(input: FundPlanInput): Promise<FundPlanView> {
    return backend.mutate("fund.plan.create", input) as Promise<FundPlanView>;
  },
  async updatePlan(id: number, input: FundPlanInput): Promise<void> {
    await backend.mutate("fund.plan.update", { id, plan: input });
  },
  async deletePlan(id: number): Promise<void> {
    await backend.mutate("fund.plan.delete", { id });
  },
  async resetPlan(id: number): Promise<void> {
    await backend.mutate("fund.plan.reset", { id });
  },
  async setFundAllocation(code: string, allocationKey: FundAllocationKey): Promise<void> {
    await backend.mutate("fund.setAllocation", { code, allocationKey });
  },
  async addTransaction(input: FundManualTransactionInput): Promise<FundTransaction> {
    return backend.mutate("fund.transaction.add", input) as Promise<FundTransaction>;
  },
  async createOpeningPosition(input: FundOpeningPositionInput): Promise<FundTransaction> {
    return backend.mutate("fund.opening.create", input) as Promise<FundTransaction>;
  },
  async createOpeningPositions(input: FundOpeningPositionsInput): Promise<FundTransaction[]> {
    return backend.mutate("fund.opening.createMany", input) as Promise<FundTransaction[]>;
  },
  getCashAccount: () => backend.query("cash.get") as Promise<CashAccount>,
  calibrateCashAccount: (input: CashAccountCalibrateInput) => backend.mutate("cash.calibrate", input) as Promise<CashAccount>,
  async deleteTransaction(id: number): Promise<void> {
    await backend.mutate("fund.transaction.delete", { id });
  },
  getMarketQuotes: () => backend.query("market.quotes") as Promise<MarketQuotes>,
  getMarketHistory: (asset: MarketHistoryAsset) => backend.query("market.history", { asset }) as Promise<MarketHistory>,
  getMarketIntraday: (asset: MarketIntradayAsset) => backend.query("market.intraday", { asset }) as Promise<IntradayPayload>,
  openExternal: async (url: string) => { await window.api.app.openExternal(url); },
};

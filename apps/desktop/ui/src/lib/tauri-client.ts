import { invoke } from "@tauri-apps/api/core";
import type { SessionUser, TraderApi } from "@trader/shared/api";
import type {
  FundAllocationKey, FundAuditReport, FundDashboard, FundEstimatesPayload, FundInfo, FundManualTransactionInput, FundOpeningPositionInput,
  FundOpeningPositionsInput, FundPlanInput, FundPlanView, FundTransaction,
} from "@trader/shared/contracts/fund";
import type { CashAccount, CashAccountCalibrateInput } from "@trader/shared/contracts/cash";
import type { FundBacktestFundOption, FundBacktestInput, FundBacktestResult } from "@trader/shared/contracts/backtest";
import type {
  IntradayPayload, MarketHistory, MarketHistoryAsset, MarketIntradayAsset, MarketQuotes,
} from "@trader/shared/contracts/market";

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (cause) {
    throw cause instanceof Error ? cause : new Error(String(cause));
  }
}

function query<T>(path: string, input?: unknown): Promise<T> {
  return call<T>("api_query", { path, input: input ?? null });
}

function mutate<T>(path: string, input: unknown = null): Promise<T> {
  return call<T>("api_mutate", { path, input });
}

export const tauriApi: TraderApi = {
  async session(): Promise<SessionUser | null> {
    try {
      return await call<SessionUser | null>("api_session");
    } catch {
      return null;
    }
  },
  async login(password: string): Promise<void> {
    await call<SessionUser>("api_login", { password });
  },
  async logout(): Promise<void> {
    await call<void>("api_logout");
  },
  getFundDashboard: () => query<FundDashboard>("fund.dashboard"),
  getFundEstimates: () => query<FundEstimatesPayload>("fund.estimates"),
  getFundAudit: () => query<FundAuditReport>("fund.audit"),
  async resolveFund(code: string): Promise<FundInfo> {
    return mutate<FundInfo>("fund.resolve", { code });
  },
  refreshFunds: () => mutate<FundDashboard>("fund.refresh"),
  async createPlan(input: FundPlanInput): Promise<FundPlanView> {
    return mutate<FundPlanView>("fund.plan.create", input);
  },
  async updatePlan(id: number, input: FundPlanInput): Promise<void> {
    await mutate("fund.plan.update", { id, plan: input });
  },
  async deletePlan(id: number): Promise<void> {
    await mutate("fund.plan.delete", { id });
  },
  async resetPlan(id: number): Promise<void> {
    await mutate("fund.plan.reset", { id });
  },
  async setFundAllocation(code: string, allocationKey: FundAllocationKey): Promise<void> {
    await mutate("fund.setAllocation", { code, allocationKey });
  },
  async addTransaction(input: FundManualTransactionInput): Promise<FundTransaction> {
    return mutate<FundTransaction>("fund.transaction.add", input);
  },
  async createOpeningPosition(input: FundOpeningPositionInput): Promise<FundTransaction> {
    return mutate<FundTransaction>("fund.opening.create", input);
  },
  async createOpeningPositions(input: FundOpeningPositionsInput): Promise<FundTransaction[]> {
    return mutate<FundTransaction[]>("fund.opening.createMany", input);
  },
  getCashAccount: () => query<CashAccount>("cash.get"),
  calibrateCashAccount: (input: CashAccountCalibrateInput) => mutate<CashAccount>("cash.calibrate", input),
  async deleteTransaction(id: number): Promise<void> {
    await mutate("fund.transaction.delete", { id });
  },
  getMarketQuotes: () => query<MarketQuotes>("market.quotes"),
  getMarketHistory: (asset: MarketHistoryAsset) => query<MarketHistory>("market.history", { asset }),
  getMarketIntraday: (asset: MarketIntradayAsset) => query<IntradayPayload>("market.intraday", { asset }),
  getBacktestFunds: () => query<FundBacktestFundOption[]>("backtest.funds"),
  runFundBacktest: (input: FundBacktestInput) => query<FundBacktestResult>("backtest.run", input),
  async openExternal(url: string): Promise<void> {
    await call<void>("open_external", { url });
  },
};

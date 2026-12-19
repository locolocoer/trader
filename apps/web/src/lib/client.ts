import type { TraderApi, SessionUser } from "@trader/shared/api";
import type {
  FundAllocationKey, FundAuditReport, FundEstimatesPayload, FundInfo, FundManualTransactionInput, FundOpeningPositionInput, FundOpeningPositionsInput, FundPlanInput, FundPlanView, FundTransaction,
} from "@trader/shared/contracts/fund";
import type {
  IntradayPayload, MarketHistory, MarketHistoryAsset, MarketIntradayAsset, MarketQuotes,
} from "@trader/shared/contracts/market";
import type { CashAccount, CashAccountCalibrateInput } from "@trader/shared/contracts/cash";
import type { FundBacktestFundOption, FundBacktestInput, FundBacktestResult } from "@trader/shared/contracts/backtest";

class ApiError extends Error {}

async function readError(response: Response, fallback: string): Promise<string> {
  try {
    const json = await response.json() as { error?: { json?: { message?: string } }; message?: string; error_text?: string };
    return json.error?.json?.message ?? json.message ?? json.error_text ?? fallback;
  } catch {
    return fallback;
  }
}

async function trpcQuery<T>(path: string, input?: unknown): Promise<T> {
  let url = `/api/trpc/${path}`;
  if (input !== undefined) url += `?input=${encodeURIComponent(JSON.stringify({ json: input }))}`;
  const response = await fetch(url, { headers: { Accept: "application/json" }, credentials: "same-origin" });
  if (!response.ok) throw new ApiError(await readError(response, `请求失败（HTTP ${response.status}）`));
  const json = await response.json() as { result?: { data?: { json?: T } } };
  return json.result?.data?.json as T;
}

async function trpcMutate<T>(path: string, input?: unknown): Promise<T> {
  const response = await fetch(`/api/trpc/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ json: input ?? null }),
    credentials: "same-origin",
  });
  if (!response.ok) throw new ApiError(await readError(response, `请求失败（HTTP ${response.status}）`));
  const json = await response.json() as { result?: { data?: { json?: T } } };
  return json.result?.data?.json as T;
}

async function localLogin(password: string): Promise<void> {
  const response = await fetch("/api/local/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ password }),
    credentials: "same-origin",
  });
  let json: { ok?: boolean; error?: string } = {};
  try { json = await response.json() as { ok?: boolean; error?: string }; } catch { /* ignore */ }
  if (!response.ok || !json.ok) throw new ApiError(json.error ?? `登录失败（HTTP ${response.status}）`);
}

export const webApi: TraderApi = {
  async session(): Promise<SessionUser | null> {
    try {
      return await trpcQuery<SessionUser>("auth.me");
    } catch {
      return null;
    }
  },
  login: localLogin,
  async logout(): Promise<void> {
    await trpcMutate("auth.logout", null);
  },
  getFundDashboard: () => trpcQuery("fund.dashboard"),
  getFundEstimates: () => trpcQuery<FundEstimatesPayload>("fund.estimates"),
  getFundAudit: () => trpcQuery<FundAuditReport>("fund.audit"),
  async resolveFund(code: string): Promise<FundInfo> {
    return trpcMutate<FundInfo>("fund.resolve", { code });
  },
  async refreshFunds() {
    return trpcMutate("fund.refresh");
  },
  async createPlan(input: FundPlanInput): Promise<FundPlanView> {
    return trpcMutate("fund.plan.create", input);
  },
  async updatePlan(id: number, input: FundPlanInput): Promise<void> {
    await trpcMutate("fund.plan.update", { id, plan: input });
  },
  async deletePlan(id: number): Promise<void> {
    await trpcMutate("fund.plan.delete", { id });
  },
  async resetPlan(id: number): Promise<void> {
    await trpcMutate("fund.plan.reset", { id });
  },
  async setFundAllocation(code: string, allocationKey: FundAllocationKey): Promise<void> {
    await trpcMutate("fund.setAllocation", { code, allocationKey });
  },
  async addTransaction(input: FundManualTransactionInput): Promise<FundTransaction> {
    return trpcMutate("fund.transaction.add", input);
  },
  async createOpeningPosition(input: FundOpeningPositionInput): Promise<FundTransaction> {
    return trpcMutate("fund.opening.create", input);
  },
  async createOpeningPositions(input: FundOpeningPositionsInput): Promise<FundTransaction[]> {
    return trpcMutate("fund.opening.createMany", input);
  },
  getCashAccount: () => trpcQuery<CashAccount>("cash.get"),
  calibrateCashAccount: (input: CashAccountCalibrateInput) => trpcMutate<CashAccount>("cash.calibrate", input),
  async deleteTransaction(id: number): Promise<void> {
    await trpcMutate("fund.transaction.delete", { id });
  },
  getMarketQuotes: () => trpcQuery<MarketQuotes>("market.quotes"),
  getMarketHistory: (asset: MarketHistoryAsset) => trpcQuery<MarketHistory>("market.history", { asset }),
  getMarketIntraday: (asset: MarketIntradayAsset) => trpcQuery<IntradayPayload>("market.intraday", { asset }),
  getBacktestFunds: () => trpcQuery<FundBacktestFundOption[]>("backtest.funds"),
  runFundBacktest: (input: FundBacktestInput) => trpcQuery<FundBacktestResult>("backtest.run", input),
  openExternal: (url: string) => { window.open(url, "_blank", "noopener,noreferrer"); },
};

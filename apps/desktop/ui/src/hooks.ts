import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TraderApi } from "@trader/shared/api";
import type { FundBacktestFundOption } from "@trader/shared/contracts/backtest";
import type { CashAccount } from "@trader/shared/contracts/cash";
import type { FundAuditReport, FundDashboard, FundEstimatesPayload } from "@trader/shared/contracts/fund";
import type {
  IntradayPayload,
  MarketHistory,
  MarketHistoryAsset,
  MarketIntradayAsset,
  MarketQuotes,
} from "@trader/shared/contracts/market";
import { useCacheScope } from "./context";
import { readQueryCache, writeQueryCache } from "./query-cache";

const MARKET_QUOTES_TTL_MS = 60_000;
const MARKET_HISTORY_TTL_MS = 5 * 60_000;
const MARKET_INTRADAY_TTL_MS = 15_000;
const MARKET_QUOTES_POLL_MS = 60_000;
const MARKET_INTRADAY_POLL_MS = 15_000;
const FUND_ESTIMATES_TTL_MS = 10_000;
const FUND_ESTIMATES_POLL_MS = 15_000;

type ReloadOptions = { silent?: boolean };

type CachedQueryOptions = {
  ttlMs?: number;
  pollMs?: number;
  scope?: string;
  ignoreInvalidation?: boolean;
  enabled?: boolean;
};

type CachedQueryResult<T> = {
  data: T | null;
  setData: (value: T | null) => void;
  loading: boolean;
  error: string;
  reload: (options?: ReloadOptions) => Promise<void>;
};

/**
 * 本地缓存 + 后台刷新：新鲜缓存直接使用；过期或写操作淘汰后再请求。
 * 页面挂载、聚焦和可见性变化只触发过期检查，不会每次全量拉取。
 */
function useCachedQuery<T>(name: string, load: () => Promise<T>, queryOptions: CachedQueryOptions = {}): CachedQueryResult<T> {
  const contextScope = useCacheScope();
  const scope = queryOptions.scope ?? contextScope;
  const enabled = queryOptions.enabled !== false;
  const ttlMs = queryOptions.ttlMs;
  const ignoreInvalidation = queryOptions.ignoreInvalidation === true;
  const readOptions = useMemo(() => ({ ttlMs, ignoreInvalidation }), [ignoreInvalidation, ttlMs]);
  const initial = useMemo(
    () => (enabled ? readQueryCache<T>(scope, name, readOptions) : null),
    [enabled, name, readOptions, scope],
  );
  const [data, setDataState] = useState<T | null>(initial?.data ?? null);
  const [loading, setLoading] = useState(() => enabled && initial === null);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const requestSeq = useRef(0);

  const loadFromServer = useCallback(async (options: ReloadOptions & { force?: boolean } = {}): Promise<void> => {
    if (!enabled) return;
    const silent = options.silent === true;
    if (!options.force) {
      if (inFlight.current) return;
      if (readQueryCache<T>(scope, name, readOptions)?.fresh) return;
    }
    const requestId = requestSeq.current + 1;
    requestSeq.current = requestId;
    inFlight.current = true;
    if (!silent) {
      setLoading(true);
      setError("");
    }
    try {
      const next = await load();
      if (requestSeq.current !== requestId) return;
      setDataState(next);
      writeQueryCache(scope, name, next);
      setError("");
    } catch (cause) {
      if (requestSeq.current !== requestId) return;
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (requestSeq.current === requestId) {
        inFlight.current = false;
        setLoading(false);
      }
    }
  }, [enabled, load, name, readOptions, scope]);

  const reload = useCallback(async (options?: ReloadOptions): Promise<void> => {
    await loadFromServer({ force: true, silent: options?.silent });
  }, [loadFromServer]);

  const setData = useCallback((next: T | null): void => {
    setDataState(next);
    if (next !== null) writeQueryCache(scope, name, next);
  }, [name, scope]);

  useEffect(() => {
    if (!enabled) {
      setLoading(false);
      setError("");
      return;
    }
    const cached = readQueryCache<T>(scope, name, readOptions);
    if (cached) {
      setDataState(cached.data);
      setLoading(false);
    } else {
      setDataState(null);
      setLoading(true);
    }
    setError("");
    if (!cached?.fresh) void loadFromServer({ silent: Boolean(cached) });

    const pollMs = queryOptions.pollMs ?? 60_000;
    const timer = pollMs > 0
      ? window.setInterval(() => { void loadFromServer({ silent: true }); }, pollMs)
      : null;
    const refreshOnFocus = (): void => { void loadFromServer({ silent: true }); };
    const refreshOnVisible = (): void => {
      if (document.visibilityState === "visible") void loadFromServer({ silent: true });
    };
    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshOnVisible);
    return () => {
      if (timer !== null) window.clearInterval(timer);
      window.removeEventListener("focus", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshOnVisible);
    };
  }, [enabled, loadFromServer, name, queryOptions.pollMs, readOptions, scope]);

  return { data, setData, loading, error, reload };
}

export function useFundDashboard(api: TraderApi) {
  const load = useCallback(() => api.getFundDashboard(), [api]);
  return useCachedQuery<FundDashboard>("fund.dashboard", load);
}

export function useFundEstimates(api: TraderApi) {
  const load = useCallback(() => api.getFundEstimates(), [api]);
  return useCachedQuery<FundEstimatesPayload>("fund.estimates", load, {
    ttlMs: FUND_ESTIMATES_TTL_MS,
    pollMs: FUND_ESTIMATES_POLL_MS,
  });
}

export function useFundAudit(api: TraderApi) {
  const load = useCallback(() => api.getFundAudit(), [api]);
  return useCachedQuery<FundAuditReport>("fund.audit", load);
}

export function useCashAccount(api: TraderApi) {
  const load = useCallback(() => api.getCashAccount(), [api]);
  const result = useCachedQuery<CashAccount>("cash.get", load);
  return {
    account: result.data,
    setAccount: result.setData,
    loading: result.loading,
    error: result.error,
    reload: result.reload,
  };
}

export function useBacktestFunds(api: TraderApi) {
  const load = useCallback(() => api.getBacktestFunds(), [api]);
  return useCachedQuery<FundBacktestFundOption[]>("backtest.funds", load);
}

/** 行情是公共数据，多个账号共享本地缓存，不受基金账本写操作失效影响。 */
export function useMarketQuotes(api: TraderApi) {
  const load = useCallback(() => api.getMarketQuotes(), [api]);
  return useCachedQuery<MarketQuotes>("market.quotes", load, {
    scope: "market",
    ignoreInvalidation: true,
    ttlMs: MARKET_QUOTES_TTL_MS,
    pollMs: MARKET_QUOTES_POLL_MS,
  });
}

export function useMarketHistory(api: TraderApi, asset: MarketHistoryAsset, enabled: boolean) {
  const load = useCallback(() => api.getMarketHistory(asset), [api, asset]);
  return useCachedQuery<MarketHistory>(`market.history:${asset}`, load, {
    scope: "market",
    ignoreInvalidation: true,
    ttlMs: MARKET_HISTORY_TTL_MS,
    pollMs: 0,
    enabled,
  });
}

export function useMarketIntraday(api: TraderApi, asset: MarketIntradayAsset, enabled: boolean) {
  const load = useCallback(() => api.getMarketIntraday(asset), [api, asset]);
  return useCachedQuery<IntradayPayload>(`market.intraday:${asset}`, load, {
    scope: "market",
    ignoreInvalidation: true,
    ttlMs: MARKET_INTRADAY_TTL_MS,
    pollMs: MARKET_INTRADAY_POLL_MS,
    enabled,
  });
}

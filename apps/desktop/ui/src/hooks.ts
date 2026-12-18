import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TraderApi } from "@trader/shared/api";
import type { FundBacktestFundOption } from "@trader/shared/contracts/backtest";
import type { CashAccount } from "@trader/shared/contracts/cash";
import type { FundAuditReport, FundDashboard } from "@trader/shared/contracts/fund";
import { useCacheScope } from "./context";
import { readQueryCache, writeQueryCache } from "./query-cache";

type ReloadOptions = { silent?: boolean };

type CachedQueryResult<T> = {
  data: T | null;
  setData: (value: T | null) => void;
  loading: boolean;
  error: string;
  reload: (options?: ReloadOptions) => Promise<void>;
};

/**
 * 本地缓存 + 后台刷新：新鲜缓存直接使用；过期或写操作淘汰后在后台重新请求。
 * 页面挂载、聚焦和可见性变化只触发过期检查，不会每次全量拉取。
 */
function useCachedQuery<T>(name: string, load: () => Promise<T>): CachedQueryResult<T> {
  const scope = useCacheScope();
  const initial = useMemo(() => readQueryCache<T>(scope, name), [name, scope]);
  const [data, setDataState] = useState<T | null>(initial?.data ?? null);
  const [loading, setLoading] = useState(() => initial === null);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const requestSeq = useRef(0);

  const loadFromServer = useCallback(async (options: ReloadOptions & { force?: boolean } = {}): Promise<void> => {
    const silent = options.silent === true;
    if (!options.force) {
      if (inFlight.current) return;
      if (readQueryCache<T>(scope, name)?.fresh) return;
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
  }, [load, name, scope]);

  const reload = useCallback(async (options?: ReloadOptions): Promise<void> => {
    await loadFromServer({ force: true, silent: options?.silent });
  }, [loadFromServer]);

  const setData = useCallback((next: T | null): void => {
    setDataState(next);
    if (next !== null) writeQueryCache(scope, name, next);
  }, [name, scope]);

  useEffect(() => {
    const cached = readQueryCache<T>(scope, name);
    if (cached) {
      setDataState(cached.data);
      setLoading(false);
    } else {
      setDataState(null);
      setLoading(true);
    }
    setError("");
    if (!cached?.fresh) void loadFromServer({ silent: Boolean(cached) });

    const timer = window.setInterval(() => { void loadFromServer({ silent: true }); }, 60_000);
    const refreshOnFocus = (): void => { void loadFromServer({ silent: true }); };
    const refreshOnVisible = (): void => {
      if (document.visibilityState === "visible") void loadFromServer({ silent: true });
    };
    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshOnVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshOnVisible);
    };
  }, [loadFromServer, name, scope]);

  return { data, setData, loading, error, reload };
}

export function useFundDashboard(api: TraderApi) {
  const load = useCallback(() => api.getFundDashboard(), [api]);
  return useCachedQuery<FundDashboard>("fund.dashboard", load);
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

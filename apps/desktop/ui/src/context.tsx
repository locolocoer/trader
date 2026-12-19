import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { TraderApi } from "@trader/shared/api";
import { wrapApiWithCacheInvalidation } from "./query-cache";

const ApiContext = createContext<TraderApi | null>(null);
const CacheScopeContext = createContext("default");

export function TraderApiProvider({ api, cacheScope = "default", children }: { api: TraderApi; cacheScope?: string; children: ReactNode }) {
  const wrappedApi = useMemo(() => wrapApiWithCacheInvalidation(api, cacheScope), [api, cacheScope]);
  return (
    <CacheScopeContext.Provider value={cacheScope}>
      <ApiContext.Provider value={wrappedApi}>{children}</ApiContext.Provider>
    </CacheScopeContext.Provider>
  );
}

export function useTraderApi(): TraderApi {
  const api = useContext(ApiContext);
  if (!api) throw new Error("TraderApiProvider 未挂载");
  return api;
}

export function useCacheScope(): string {
  return useContext(CacheScopeContext);
}

export type AppPage = "allocation" | "monthly" | "backtest" | "market" | "audit" | "settings";

const NavigationContext = createContext<(page: AppPage) => void>(() => undefined);

export function NavigationProvider({ onNavigate, children }: { onNavigate: (page: AppPage) => void; children: ReactNode }) {
  return <NavigationContext.Provider value={onNavigate}>{children}</NavigationContext.Provider>;
}

export function useAppNavigation(): (page: AppPage) => void {
  return useContext(NavigationContext);
}

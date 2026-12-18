import { createContext, useContext, type ReactNode } from "react";
import type { TraderApi } from "@trader/shared/api";

const ApiContext = createContext<TraderApi | null>(null);

export function TraderApiProvider({ api, children }: { api: TraderApi; children: ReactNode }) {
  return <ApiContext.Provider value={api}>{children}</ApiContext.Provider>;
}

export function useTraderApi(): TraderApi {
  const api = useContext(ApiContext);
  if (!api) throw new Error("TraderApiProvider 未挂载");
  return api;
}

export type AppPage = "allocation" | "backtest" | "market" | "audit" | "settings";

const NavigationContext = createContext<(page: AppPage) => void>(() => undefined);

export function NavigationProvider({ onNavigate, children }: { onNavigate: (page: AppPage) => void; children: ReactNode }) {
  return <NavigationContext.Provider value={onNavigate}>{children}</NavigationContext.Provider>;
}

export function useAppNavigation(): (page: AppPage) => void {
  return useContext(NavigationContext);
}

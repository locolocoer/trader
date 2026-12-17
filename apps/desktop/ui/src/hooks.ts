import { useCallback, useEffect, useRef, useState } from "react";
import type { TraderApi } from "@trader/shared/api";
import type { CashAccount } from "@trader/shared/contracts/cash";
import type { FundAuditReport, FundDashboard } from "@trader/shared/contracts/fund";

export function useFundDashboard(api: TraderApi) {
  const [data, setData] = useState<FundDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const reload = useCallback(async (options?: { silent?: boolean }): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    const silent = options?.silent === true;
    if (!silent) {
      setLoading(true);
      setError("");
    }
    try {
      setData(await api.getFundDashboard());
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      inFlight.current = false;
      if (!silent) setLoading(false);
    }
  }, [api]);
  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => { void reload({ silent: true }); }, 60_000);
    const refreshOnFocus = (): void => { void reload({ silent: true }); };
    const refreshOnVisible = (): void => {
      if (document.visibilityState === "visible") void reload({ silent: true });
    };
    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshOnVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshOnVisible);
    };
  }, [reload]);
  return { data, setData, loading, error, reload };
}

export function useFundAudit(api: TraderApi) {
  const [data, setData] = useState<FundAuditReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const reload = useCallback(async (options?: { silent?: boolean }): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    const silent = options?.silent === true;
    if (!silent) {
      setLoading(true);
      setError("");
    }
    try {
      setData(await api.getFundAudit());
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      inFlight.current = false;
      if (!silent) setLoading(false);
    }
  }, [api]);
  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => { void reload({ silent: true }); }, 60_000);
    const refreshOnFocus = (): void => { void reload({ silent: true }); };
    const refreshOnVisible = (): void => {
      if (document.visibilityState === "visible") void reload({ silent: true });
    };
    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshOnVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshOnVisible);
    };
  }, [reload]);
  return { data, setData, loading, error, reload };
}

export function useCashAccount(api: TraderApi) {
  const [account, setAccount] = useState<CashAccount | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const inFlight = useRef(false);
  const reload = useCallback(async (options?: { silent?: boolean }): Promise<void> => {
    if (inFlight.current) return;
    inFlight.current = true;
    const silent = options?.silent === true;
    if (!silent) {
      setLoading(true);
      setError("");
    }
    try {
      setAccount(await api.getCashAccount());
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      inFlight.current = false;
      if (!silent) setLoading(false);
    }
  }, [api]);
  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => { void reload({ silent: true }); }, 60_000);
    const refreshOnFocus = (): void => { void reload({ silent: true }); };
    const refreshOnVisible = (): void => {
      if (document.visibilityState === "visible") void reload({ silent: true });
    };
    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshOnVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshOnVisible);
    };
  }, [reload]);
  return { account, setAccount, loading, error, reload };
}

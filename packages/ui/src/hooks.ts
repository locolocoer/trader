import { useCallback, useEffect, useState } from "react";
import type { TraderApi } from "@trader/shared/api";
import type { FundDashboard } from "@trader/shared/contracts/fund";

export function useFundDashboard(api: TraderApi) {
  const [data, setData] = useState<FundDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const reload = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError("");
    try {
      setData(await api.getFundDashboard());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }, [api]);
  useEffect(() => { void reload(); }, [reload]);
  return { data, setData, loading, error, reload };
}

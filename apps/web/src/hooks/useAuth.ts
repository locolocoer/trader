import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { LOGIN_PATH } from "@/const";

type UseAuthOptions = {
  redirectOnUnauthenticated?: boolean;
  redirectPath?: string;
};

export type SessionUser = {
  id: number;
  unionId: string;
  name?: string | null;
  email?: string | null;
  avatar?: string | null;
  role?: string;
} | null;

/**
 * 会话检查不再走 React Query。
 *
 * 原因：在 StrictMode 双挂载下，tRPC 的会话查询出现过「请求被取消且不再重发」的情况，
 * 结果是接口可达、cookie 有效，但 auth.me 一次都没发出，界面永远停在未登录。
 * 这里改为组件挂载时直接请求一次，路径固定、可观测，不会被查询缓存或取消逻辑影响。
 */
export function useAuth(options?: UseAuthOptions) {
  const { redirectOnUnauthenticated = false, redirectPath = LOGIN_PATH } = options ?? {};
  const navigate = useNavigate();

  const [user, setUser] = useState<SessionUser>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/trpc/auth.me", {
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        setUser(null);
        return;
      }
      const body = (await response.json()) as {
        result?: { data?: { json?: SessionUser } };
      };
      setUser(body?.result?.data?.json ?? null);
    } catch (caught) {
      setError(caught instanceof Error ? caught : new Error(String(caught)));
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const [logoutPending, setLogoutPending] = useState(false);
  const logout = useCallback(() => {
    setLogoutPending(true);
    void fetch("/api/trpc/auth.logout", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ json: null }),
    })
      .catch(() => undefined)
      .finally(() => {
        setUser(null);
        setLogoutPending(false);
        navigate(redirectPath);
      });
  }, [navigate, redirectPath]);

  useEffect(() => {
    if (redirectOnUnauthenticated && !isLoading && !user) {
      const currentPath = window.location.pathname;
      if (currentPath !== redirectPath) navigate(redirectPath);
    }
  }, [redirectOnUnauthenticated, isLoading, user, navigate, redirectPath]);

  return useMemo(
    () => ({
      user,
      isAuthenticated: !!user,
      isLoading: isLoading || logoutPending,
      error,
      logout,
      refresh: load,
    }),
    [user, isLoading, logoutPending, error, logout, load],
  );
}

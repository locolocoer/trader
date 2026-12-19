import { useEffect, useState, type JSX } from "react";
import type { SessionUser } from "@trader/shared/api";
import {
  AllocationPage, AppShell, AuditPage, BacktestPage, LoginScreen, MarketPage, MonthlyReviewPage, SettingsPage,
  TraderApiProvider, type AppPage,
} from "@trader/ui";
import { webApi } from "./lib/client";

const APP_VERSION = __APP_VERSION__;
const PAGES: AppPage[] = ["allocation", "monthly", "backtest", "market", "audit", "settings"];
const ENTRY_ASSET_PATTERN = /assets\/index-[A-Za-z0-9_-]+\.js/;

function currentEntryAsset(): string {
  if (typeof document === "undefined") return "";
  const scripts = [...document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')];
  for (const script of scripts) {
    const match = script.getAttribute("src")?.match(ENTRY_ASSET_PATTERN);
    if (match) return match[0];
  }
  return "";
}

async function hasNewWebBuild(): Promise<boolean> {
  if (!import.meta.env.PROD) return false;
  const current = currentEntryAsset();
  if (!current) return false;
  try {
    const response = await fetch(`/?build-check=${Date.now()}`, {
      cache: "no-store",
      headers: { Accept: "text/html" },
    });
    if (!response.ok) return false;
    const next = (await response.text()).match(ENTRY_ASSET_PATTERN)?.[0];
    return Boolean(next && next !== current);
  } catch {
    return false;
  }
}

function readSavedPage(): AppPage {
  try {
    const saved = window.localStorage.getItem("trader-page");
    return PAGES.includes(saved as AppPage) ? saved as AppPage : "allocation";
  } catch {
    return "allocation";
  }
}

function WebBrand(): JSX.Element {
  return (
    <div className="brand-lockup">
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 23l6-7 5 4 5-8 8 5" />
          <path d="M4 27h24" />
        </svg>
      </span>
      <div><strong>多资产定投</strong><small>基金账本 · 定投计划</small></div>
    </div>
  );
}

export default function App(): JSX.Element {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState<AppPage>(readSavedPage);
  const [updateAvailable, setUpdateAvailable] = useState(false);

  useEffect(() => {
    void webApi.session()
      .then((session) => { if (session) setUser(session); })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    try { window.localStorage.setItem("trader-page", page); } catch { /* ignore */ }
  }, [page, user]);

  useEffect(() => {
    if (!import.meta.env.PROD) return;
    let active = true;
    const check = async (): Promise<void> => {
      if (await hasNewWebBuild()) {
        if (active) setUpdateAvailable(true);
      }
    };
    const checkWhenVisible = (): void => {
      if (document.visibilityState === "visible") void check();
    };
    const timer = window.setInterval(() => void check(), 5 * 60_000);
    const firstCheck = window.setTimeout(checkWhenVisible, 15_000);
    window.addEventListener("focus", checkWhenVisible);
    document.addEventListener("visibilitychange", checkWhenVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.clearTimeout(firstCheck);
      window.removeEventListener("focus", checkWhenVisible);
      document.removeEventListener("visibilitychange", checkWhenVisible);
    };
  }, []);

  const navigate = (next: AppPage): void => {
    setPage(next);
    document.querySelector(".content-scroll")?.scrollTo({ top: 0 });
  };

  if (loading) {
    return (
      <div className="app">
        <div className="login-screen"><div className="panel empty-panel">正在读取账户…</div></div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="app">
        <TraderApiProvider api={webApi}>
          <LoginScreen api={webApi} onAuthed={(next) => { setUser(next); setPage("allocation"); }} />
        </TraderApiProvider>
      </div>
    );
  }

  return (
    <div className="app">
      <TraderApiProvider api={webApi} cacheScope={`user:${user.id}`}>
        <AppShell activePage={page} onNavigate={navigate} user={user} version={APP_VERSION} brand={<WebBrand />}>
          {page === "allocation" && <AllocationPage />}
          {page === "monthly" && <MonthlyReviewPage />}
          {page === "backtest" && <BacktestPage />}
          {page === "market" && <MarketPage />}
          {page === "audit" && <AuditPage />}
          {page === "settings" && <SettingsPage user={user} version={`Web ${APP_VERSION}`} onLoggedOut={() => { setUser(null); setPage("allocation"); }} />}
        </AppShell>
        {updateAvailable && (
          <div className="web-update-banner" role="status" aria-live="polite">
            <span><strong>发现新版本</strong> 刷新页面后生效</span>
            <button type="button" className="btn primary" onClick={() => window.location.reload()}>刷新页面</button>
          </div>
        )}
      </TraderApiProvider>
    </div>
  );
}

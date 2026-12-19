import { useEffect, useState, type JSX } from "react";
import type { SessionUser } from "@trader/shared/api";
import {
  AllocationPage, AppShell, AuditPage, BacktestPage, LoginScreen, MarketPage, MonthlyReviewPage, SettingsPage,
  TraderApiProvider, type AppPage,
} from "./index";
import { DesktopUpdatePanel } from "./components/DesktopUpdatePanel";
import { tauriApi } from "./lib/tauri-client";

const APP_VERSION = __APP_VERSION__;
const PAGES: AppPage[] = ["allocation", "monthly", "backtest", "market", "audit", "settings"];
const api = tauriApi;

function readSavedPage(): AppPage {
  try {
    const saved = window.localStorage.getItem("trader-page");
    return PAGES.includes(saved as AppPage) ? saved as AppPage : "allocation";
  } catch {
    return "allocation";
  }
}

function DesktopBrand(): JSX.Element {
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

  useEffect(() => {
    void api.session()
      .then((session) => { if (session) setUser(session); })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!user) return;
    try { window.localStorage.setItem("trader-page", page); } catch { /* ignore */ }
  }, [page, user]);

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
        <TraderApiProvider api={api}>
          <LoginScreen api={api} onAuthed={(next) => { setUser(next); setPage("allocation"); }} />
        </TraderApiProvider>
      </div>
    );
  }

  return (
    <div className="app">
      <TraderApiProvider api={api} cacheScope={`user:${user.id}`}>
        <AppShell activePage={page} onNavigate={navigate} user={user} version={APP_VERSION} brand={<DesktopBrand />}>
          {page === "allocation" && <AllocationPage />}
          {page === "monthly" && <MonthlyReviewPage />}
          {page === "backtest" && <BacktestPage />}
          {page === "market" && <MarketPage />}
          {page === "audit" && <AuditPage />}
          {page === "settings" && <SettingsPage user={user} version={`桌面端 ${APP_VERSION}`} updatePanel={<DesktopUpdatePanel />} onLoggedOut={() => { setUser(null); setPage("allocation"); }} />}
        </AppShell>
      </TraderApiProvider>
    </div>
  );
}

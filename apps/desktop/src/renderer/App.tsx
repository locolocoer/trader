import { useEffect, useState, type JSX } from "react";
import type { SessionUser } from "@trader/shared/api";
import {
  AllocationPage, AppShell, CashPage, LoginScreen, MarketPage, PerformancePage, SettingsPage,
  TraderApiProvider, type AppPage,
} from "@trader/ui";
import { desktopApi } from "./lib/client";

const PAGES: AppPage[] = ["allocation", "returns", "cash", "market", "settings"];

function readSavedPage(): AppPage {
  try {
    const saved = window.localStorage.getItem("trader-page");
    return PAGES.includes(saved as AppPage) ? saved as AppPage : "allocation";
  } catch {
    return "allocation";
  }
}

function updateText(status: UpdateStatus): string {
  switch (status.state) {
    case "checking": return "正在检查更新…";
    case "available": return `发现新版本 ${status.version ?? ""}`;
    case "not-available": return "当前已是最新版本";
    case "downloading": return `正在下载 ${status.percent ?? 0}%${status.message ? ` · ${status.message}` : ""}`;
    case "downloaded": return `新版本 ${status.version ?? ""} 已下载，退出时自动安装`;
    case "error": return `检查更新失败：${status.message ?? "未知错误"}`;
    case "dev": return "开发模式不检查更新";
    default: return "尚未检查更新";
  }
}

export default function App(): JSX.Element {
  const [sessionState, setSessionState] = useState<"checking" | "guest" | "authed">("checking");
  const [user, setUser] = useState<SessionUser | null>(null);
  const [page, setPage] = useState<AppPage>(readSavedPage);
  const [version, setVersion] = useState("");
  const [maximized, setMaximized] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({ state: "idle" });

  useEffect(() => {
    void window.api.window.isMaximized().then(setMaximized).catch(() => {});
    void window.api.app.getVersion().then(setVersion).catch(() => {});
    void window.api.updater.status().then((status) => setUpdateStatus(status as UpdateStatus)).catch(() => {});
    const offUpdate = window.api.updater.onStatus((status) => setUpdateStatus(status as UpdateStatus));
    const offMax = window.api.window.onMaximizedChange(setMaximized);
    return () => {
      offMax();
      offUpdate();
    };
  }, []);

  useEffect(() => {
    let active = true;
    void desktopApi.session()
      .then((session) => {
        if (!active) return;
        if (session) {
          setUser(session);
          setSessionState("authed");
        } else {
          setSessionState("guest");
        }
      })
      .catch(() => { if (active) setSessionState("guest"); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    try { window.localStorage.setItem("trader-page", page); } catch { /* ignore */ }
  }, [page]);

  const navigate = (next: AppPage): void => {
    setPage(next);
    document.querySelector(".content-scroll")?.scrollTo({ top: 0 });
  };

  const handleLoggedOut = (): void => {
    setUser(null);
    setSessionState("guest");
    setPage("allocation");
  };

  const updatePanel = (
    <section className="panel">
      <div className="panel-head"><div><h3>桌面端更新</h3><span className="muted">当前版本 {version || "—"} · 安装包来自 GitHub Release</span></div></div>
      <div className="setting-list">
        <div><span>更新状态</span><strong>{updateText(updateStatus)}</strong></div>
        <div><span>自动安装</span><strong>已下载的新版本在退出时自动安装</strong></div>
      </div>
      <div className="settings-actions">
        <button type="button" className="btn" disabled={updateStatus.state === "checking" || updateStatus.state === "downloading" || updateStatus.state === "dev"} onClick={() => { void window.api.updater.check(); }}>检查更新</button>
        {updateStatus.state === "downloaded" && <button type="button" className="btn primary" onClick={() => { void window.api.updater.install(); }}>立即安装并重启</button>}
      </div>
    </section>
  );

  return (
    <div className="app">
      <header className="titlebar">
        <div className="titlebar-brand">
          <span className="titlebar-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 18l5-6 4 3 4-7 3 3" />
              <path d="M4 21h16" />
            </svg>
          </span>
          <span className="titlebar-name">多资产定投监控台</span>
          <span className="titlebar-sub">DESKTOP</span>
        </div>
        <div className="win-controls">
          <button type="button" className="win-btn" title="最小化" aria-label="最小化" onClick={() => { void window.api.window.minimize(); }}>
            <svg viewBox="0 0 12 12" width="12" height="12"><path d="M1.5 6h9" stroke="currentColor" strokeWidth="1" fill="none" /></svg>
          </button>
          <button type="button" className="win-btn" title={maximized ? "还原" : "最大化"} aria-label={maximized ? "还原" : "最大化"} onClick={() => { void window.api.window.toggleMaximize(); }}>
            {maximized
              ? <svg viewBox="0 0 12 12" width="12" height="12"><rect x="1.5" y="3.5" width="7" height="7" fill="none" stroke="currentColor" strokeWidth="1" /><path d="M3.5 3.5V1.5h7v7H8.5" fill="none" stroke="currentColor" strokeWidth="1" /></svg>
              : <svg viewBox="0 0 12 12" width="12" height="12"><rect x="1.5" y="1.5" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="1" /></svg>}
          </button>
          <button type="button" className="win-btn win-close" title="关闭" aria-label="关闭" onClick={() => { void window.api.window.close(); }}>
            <svg viewBox="0 0 12 12" width="12" height="12"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.1" /></svg>
          </button>
        </div>
      </header>

      <TraderApiProvider api={desktopApi}>
        {sessionState === "checking" ? (
          <div className="login-screen"><div className="panel empty-panel">正在读取账户…</div></div>
        ) : sessionState === "guest" || !user ? (
          <LoginScreen api={desktopApi} onAuthed={(next) => { setUser(next); setSessionState("authed"); setPage("allocation"); }} />
        ) : (
          <AppShell activePage={page} onNavigate={navigate} user={user} version={version}>
            {page === "allocation" && <AllocationPage />}
            {page === "returns" && <PerformancePage />}
            {page === "cash" && <CashPage />}
            {page === "market" && <MarketPage />}
            {page === "settings" && <SettingsPage user={user} version={version} updatePanel={updatePanel} onLoggedOut={handleLoggedOut} />}
          </AppShell>
        )}
      </TraderApiProvider>
    </div>
  );
}

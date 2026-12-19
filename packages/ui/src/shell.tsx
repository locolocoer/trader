import type { JSX, ReactNode } from "react";
import type { SessionUser } from "@trader/shared/api";
import { NavigationProvider, type AppPage } from "./context";

function Icon({ children }: { children: ReactNode }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

const NAV: { key: AppPage; label: string; icon: JSX.Element }[] = [
  {
    key: "allocation",
    label: "资产配置",
    icon: <Icon><path d="M12 3a9 9 0 1 0 9 9h-9z" /><path d="M12 3v9h9a9 9 0 0 0-9-9z" /></Icon>,
  },
  {
    key: "monthly",
    label: "月度收益",
    icon: <Icon><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M8 3v4M16 3v4M3.5 10h17" /><path d="M8 14h3M13 14h3M8 17h3" /></Icon>,
  },
  {
    key: "backtest",
    label: "定投回测",
    icon: <Icon><path d="M4 5v14h16" /><path d="M7 15l3.5-4 3 2.5L19 7" /><path d="M15 7h4v4" /></Icon>,
  },
  {
    key: "market",
    label: "行情走势",
    icon: <Icon><path d="M4 20V4" /><path d="M4 20h16" /><path d="M8 15l3.5-4 3 2.5L19 8" /></Icon>,
  },
  {
    key: "audit",
    label: "审计",
    icon: <Icon><path d="M12 3l7 3v5c0 4.4-2.9 7.7-7 9-4.1-1.3-7-4.6-7-9V6z" /><path d="M9 11l2 2 4-4" /></Icon>,
  },
  {
    key: "settings",
    label: "设置",
    icon: <Icon><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.2a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.2a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.2a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.2a1.7 1.7 0 0 0-1.5 1z" /></Icon>,
  },
];

export function AppShell({ activePage, onNavigate, user, version, brand, children }: {
  activePage: AppPage;
  onNavigate: (page: AppPage) => void;
  user: SessionUser | null;
  version?: string;
  brand?: ReactNode;
  children: ReactNode;
}): JSX.Element {
  return (
    <NavigationProvider onNavigate={onNavigate}>
      <div className="trader-body">
        <aside className="sidebar">
          {brand && <div className="sidebar-brand">{brand}</div>}
          <div className="sidebar-section-label">资产管理</div>
          <nav className="nav" aria-label="主导航">
            {NAV.map((item) => (
              <button
                key={item.key}
                type="button"
                className={`nav-item ${activePage === item.key ? "active" : ""}`}
                onClick={() => onNavigate(item.key)}
                title={item.label}
              >
                <span className="nav-icon">{item.icon}</span>
                <span className="nav-label">{item.label}</span>
              </button>
            ))}
          </nav>
          <div className="sidebar-footer">
            <div className="sync-card online">
              <span className="sync-dot" />
              <div className="sync-text">
                <strong>已连接云端</strong>
                <span>{user?.name ?? "已登录"}</span>
              </div>
            </div>
            <div className="sidebar-version">{version ? `版本 ${version}` : "基金账本 · 自动净值"}</div>
          </div>
        </aside>
        <main className="content">
          <div className="content-scroll">{children}</div>
        </main>
      </div>
    </NavigationProvider>
  );
}

export function PageHeader({ eyebrow, title, subtitle, actions }: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}): JSX.Element {
  return (
    <div className="page-header">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

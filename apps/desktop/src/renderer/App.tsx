import { useCallback, useEffect, useState, type JSX, type ReactNode } from 'react'
import { api } from './lib/api'
import type { MarketQuotes, PortfolioSnapshot, SessionUser } from './lib/types'
import TodayPage from './pages/TodayPage'
import AllocationPage from './pages/AllocationPage'
import PerformancePage from './pages/PerformancePage'
import ChartPage from './pages/ChartPage'
import PaperPage from './pages/PaperPage'
import FundPage from './pages/FundPage'
import MethodPage from './pages/MethodPage'

type PageKey = 'today' | 'allocation' | 'fund' | 'performance' | 'chart' | 'paper' | 'method'

function Icon({ children }: { children: ReactNode }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  )
}

const NAV: { key: PageKey; label: string; icon: JSX.Element }[] = [
  { key: 'today', label: '今日执行', icon: <Icon><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></Icon> },
  { key: 'allocation', label: '资产配置', icon: <Icon><path d="M12 3a9 9 0 1 0 9 9h-9z" /><path d="M12 3v9h9a9 9 0 0 0-9-9z" /></Icon> },
  { key: 'fund', label: '基金定投', icon: <Icon><rect x="3" y="6" width="18" height="14" rx="2" /><path d="M3 10h18" /><path d="M7 6V4h10v2" /><circle cx="16.5" cy="15" r="1" /></Icon> },
  { key: 'performance', label: '收益跟踪', icon: <Icon><path d="M3 17l6-6 4 4 7-8" /><path d="M14 7h6v6" /></Icon> },
  { key: 'chart', label: '走势看盘', icon: <Icon><path d="M4 20V4" /><path d="M4 20h16" /><path d="M8 15l3.5-4 3 2.5L19 8" /></Icon> },
  { key: 'paper', label: '模拟盘', icon: <Icon><path d="M9 3h6" /><path d="M10 3v6L5 19a1.5 1.5 0 0 0 1.3 2h11.4a1.5 1.5 0 0 0 1.3-2l-5-10V3" /><path d="M8 15h8" /></Icon> },
  { key: 'method', label: '设置与说明', icon: <Icon><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.2a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.2a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.2a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.2a1.7 1.7 0 0 0-1.5 1z" /></Icon> }
]

const PAGE_META: Record<PageKey, { title: string; subtitle: string }> = {
  today: { title: '今日执行', subtitle: '基于云端持仓与实时行情计算本月执行计划' },
  allocation: { title: '资产配置', subtitle: '编辑持仓与可投资金，保存后同步到线上同一账户' },
  fund: { title: '基金定投', subtitle: '按 6 位基金代码识别基金，自动拉取净值、计算收益并到期执行定投' },
  performance: { title: '收益跟踪', subtitle: '来自云端逐日记录的时间加权收益与目标进度' },
  chart: { title: '走势看盘', subtitle: '沪深300、纳指100、标普500等参考指数' },
  paper: { title: '量化模拟盘', subtitle: '14 个策略等额资金并行对比，虚拟账户不涉及真实交易' },
  method: { title: '设置与说明', subtitle: '账户、同步与备份' }
}

export default function App(): JSX.Element {
  const [sessionState, setSessionState] = useState<'checking' | 'guest' | 'authed'>('checking')
  const [user, setUser] = useState<SessionUser | null>(null)
  const [page, setPage] = useState<PageKey>('today')
  const [snapshot, setSnapshot] = useState<PortfolioSnapshot | null>(null)
  const [quotes, setQuotes] = useState<MarketQuotes | null>(null)
  const [quotesError, setQuotesError] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [version, setVersion] = useState('')
  const [maximized, setMaximized] = useState(false)
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({ state: 'idle' })
  const [password, setPassword] = useState('')
  const [loggingIn, setLoggingIn] = useState(false)
  const [loginError, setLoginError] = useState('')

  const loadPortfolio = useCallback(async () => {
    const data = await api.getPortfolio()
    setSnapshot(data)
  }, [])

  const loadQuotes = useCallback(async () => {
    try {
      setQuotes(await api.getQuotes())
      setQuotesError('')
    } catch (err) {
      setQuotesError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  const refreshAll = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      await Promise.all([loadPortfolio(), loadQuotes()])
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [loadQuotes, loadPortfolio])

  useEffect(() => {
    void window.api.window.isMaximized().then(setMaximized).catch(() => {})
    void window.api.app.getVersion().then(setVersion).catch(() => {})
    void window.api.updater.status().then(setUpdateStatus).catch(() => {})
    const offUpdate = window.api.updater.onStatus(setUpdateStatus)
    const offMax = window.api.window.onMaximizedChange(setMaximized)
    return () => {
      offMax()
      offUpdate()
    }
  }, [])

  useEffect(() => {
    void (async () => {
      try {
        const session = await api.session()
        if (session.authenticated && session.user) {
          setUser(session.user)
          setSessionState('authed')
        } else {
          setSessionState('guest')
        }
      } catch {
        setSessionState('guest')
      }
      void loadQuotes()
    })()
  }, [loadQuotes])

  useEffect(() => {
    if (sessionState !== 'authed') return
    void refreshAll()
    const timer = window.setInterval(() => { void refreshAll() }, 60_000)
    return () => window.clearInterval(timer)
  }, [sessionState, refreshAll])

  const login = async (): Promise<void> => {
    if (!password) {
      setLoginError('请输入访问口令')
      return
    }
    setLoggingIn(true)
    setLoginError('')
    try {
      await api.login(password)
      const session = await api.session()
      if (!session.authenticated || !session.user) throw new Error('登录后校验会话失败')
      setUser(session.user)
      setSessionState('authed')
      setPassword('')
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoggingIn(false)
    }
  }

  const logout = async (): Promise<void> => {
    await api.logout()
    setUser(null)
    setSnapshot(null)
    setSessionState('guest')
    setPage('today')
  }

  const renderPage = (): JSX.Element => {
    switch (page) {
      case 'allocation':
        return <AllocationPage snapshot={snapshot} onSaved={(next) => setSnapshot(next)} />
      case 'fund':
        return <FundPage />
      case 'performance':
        return <PerformancePage snapshot={snapshot} />
      case 'chart':
        return <ChartPage />
      case 'paper':
        return <PaperPage />
      case 'method':
        return <MethodPage
          user={user}
          version={version}
          snapshot={snapshot}
          updateStatus={updateStatus}
          onCheckUpdate={() => { void window.api.updater.check() }}
          onInstallUpdate={() => { void window.api.updater.install() }}
          onLogout={() => void logout()}
        />
      case 'today':
      default:
        return <TodayPage snapshot={snapshot} quotes={quotes} quotesError={quotesError} />
    }
  }

  const guestView = sessionState === 'guest'

  return (
    <div className="app">
      <header className="titlebar">
        <div className="titlebar-brand">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
              <path d="M4 17v-5M9 17V7M14 17v-7M19 17V4" />
            </svg>
          </span>
          <span className="brand-name">多资产定投监控台</span>
          <span className="brand-sub">DESKTOP</span>
        </div>
        <div className="win-controls">
          <button className="win-btn" title="最小化" onClick={() => void window.api.window.minimize()}>
            <svg viewBox="0 0 12 12" width="12" height="12"><path d="M1.5 6h9" stroke="currentColor" strokeWidth="1" fill="none" /></svg>
          </button>
          <button className="win-btn" title={maximized ? '还原' : '最大化'} onClick={() => void window.api.window.toggleMaximize()}>
            {maximized
              ? <svg viewBox="0 0 12 12" width="12" height="12"><rect x="1.5" y="3.5" width="7" height="7" fill="none" stroke="currentColor" strokeWidth="1" /><path d="M3.5 3.5V1.5h7v7H8.5" fill="none" stroke="currentColor" strokeWidth="1" /></svg>
              : <svg viewBox="0 0 12 12" width="12" height="12"><rect x="1.5" y="1.5" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="1" /></svg>}
          </button>
          <button className="win-btn win-close" title="关闭" onClick={() => void window.api.window.close()}>
            <svg viewBox="0 0 12 12" width="12" height="12"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.1" /></svg>
          </button>
        </div>
      </header>

      {guestView ? (
        <div className="login-screen">
          <div className="login-card">
            <div className="login-logo"><span className="brand-mark"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M4 17v-5M9 17V7M14 17v-7M19 17V4" /></svg></span></div>
            <h2>多资产定投监控台</h2>
            <p>输入网站访问口令登录。桌面端与网页端共用同一账户、同一份云端数据。</p>
            <form onSubmit={(e) => { e.preventDefault(); void login() }}>
              <input
                className="login-input"
                type="password"
                placeholder="访问口令"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoFocus
              />
              {loginError && <div className="error-note">{loginError}</div>}
              <button className="btn primary login-btn" type="submit" disabled={loggingIn}>{loggingIn ? '登录中…' : '登录'}</button>
            </form>
            <small>数据来源：https://fdx.flyingfry.cn</small>
          </div>
        </div>
      ) : (
        <div className="body">
          <aside className="sidebar">
            <div className="sidebar-section-label">资产监控</div>
            <nav className="nav" aria-label="主导航">
              {NAV.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className={`nav-item ${page === item.key ? 'active' : ''}`}
                  onClick={() => setPage(item.key)}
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
                  <span title={user?.name ?? ''}>{user?.name ?? '已登录'}</span>
                </div>
              </div>
              <div className="sidebar-actions">
                <button type="button" className="icon-row" onClick={() => void refreshAll()} title="刷新数据">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-2.6-6.4" /><path d="M21 3v6h-6" /></svg>
                  <span>{loading ? '刷新中' : '刷新'}</span>
                </button>
                <button type="button" className="icon-row" onClick={() => void api.openExternal('https://fdx.flyingfry.cn/')} title="在浏览器打开网站">
                  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M3 12h18" /><path d="M12 3c2.5 2.6 3.8 5.7 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3z" /></svg>
                  <span>网站</span>
                </button>
              </div>
              <div className="sidebar-version">版本 {version || '1.0.0'} · 与网站实时同步</div>
            </div>
          </aside>

          <main className="content">
            <div className="content-header">
              <div>
                <h1>{PAGE_META[page].title}</h1>
                <p>{PAGE_META[page].subtitle}</p>
              </div>
              <div className="header-actions">
                {error && <span className="error-inline">{error}</span>}
                <span className="user-chip">{user?.name ?? '已登录'}</span>
              </div>
            </div>
            {updateStatus.state === 'downloaded' && (
              <div className="update-banner">
                <span>新版本 {updateStatus.version} 已下载完成，重启后生效</span>
                <button className="btn primary" onClick={() => { void window.api.updater.install() }}>立即重启安装</button>
              </div>
            )}
            {sessionState === 'checking' ? <div className="page"><div className="panel empty-panel">正在检查登录状态…</div></div> : (
              <div className="content-scroll">{renderPage()}</div>
            )}
          </main>
        </div>
      )}
    </div>
  )
}

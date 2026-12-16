import type {
  IntradayPayload, MarketHistory, MarketQuotes, PaperDashboard, PortfolioPayload,
  PortfolioSnapshot, SessionUser
} from './types'
import type {
  FundAllocationKey, FundDashboard, FundInfo, FundManualTransactionInput, FundPlanInput, FundPlanView, FundTransaction
} from '@trader/shared/contracts/fund'

const backend = window.api.backend

export const api = {
  login: (password: string): Promise<boolean> => backend.login(password),
  logout: (): Promise<boolean> => backend.logout(),
  session: (): Promise<{ authenticated: boolean; user: SessionUser | null }> =>
    backend.session() as Promise<{ authenticated: boolean; user: SessionUser | null }>,
  getPortfolio: (): Promise<PortfolioSnapshot | null> =>
    backend.query('/api/trpc/portfolio.get') as Promise<PortfolioSnapshot | null>,
  savePortfolio: (payload: PortfolioPayload, expectedRevision: number): Promise<{ status: 'saved' | 'conflict'; snapshot?: PortfolioSnapshot | null }> =>
    backend.mutate('/api/trpc/portfolio.save', { expectedRevision, payload }) as Promise<{ status: 'saved' | 'conflict'; snapshot?: PortfolioSnapshot | null }>,
  getQuotes: (): Promise<MarketQuotes> => backend.query('/api/trpc/market.quotes') as Promise<MarketQuotes>,
  getHistory: (asset: string): Promise<MarketHistory> => backend.query('/api/trpc/market.history', { asset }) as Promise<MarketHistory>,
  getIntraday: (asset: string): Promise<IntradayPayload> => backend.query('/api/trpc/market.intraday', { asset }) as Promise<IntradayPayload>,
  getPaper: (): Promise<PaperDashboard> => backend.query('/api/trpc/quantPaper.dashboard') as Promise<PaperDashboard>,
  getFundDashboard: (): Promise<FundDashboard> => backend.query('/api/trpc/fund.dashboard') as Promise<FundDashboard>,
  resolveFund: (code: string): Promise<FundInfo> => backend.mutate('/api/trpc/fund.resolve', { code }) as Promise<FundInfo>,
  refreshFund: (): Promise<FundDashboard> => backend.mutate('/api/trpc/fund.refresh') as Promise<FundDashboard>,
  setFundAllocation: (code: string, allocationKey: FundAllocationKey): Promise<{ ok: boolean }> =>
    backend.mutate('/api/trpc/fund.setAllocation', { code, allocationKey }) as Promise<{ ok: boolean }>,
  importFundLegacy: (categoryKey: FundAllocationKey, code: string, amount: number): Promise<{ ok: true; date: string; nav: number; shares: number; revision: number }> =>
    backend.mutate('/api/trpc/fund.importLegacy', { categoryKey, code, amount }) as Promise<{ ok: true; date: string; nav: number; shares: number; revision: number }>,
  createFundPlan: (input: FundPlanInput): Promise<FundPlanView> =>
    backend.mutate('/api/trpc/fund.plan.create', input) as Promise<FundPlanView>,
  updateFundPlan: (id: number, plan: FundPlanInput): Promise<{ ok: boolean }> =>
    backend.mutate('/api/trpc/fund.plan.update', { id, plan }) as Promise<{ ok: boolean }>,
  deleteFundPlan: (id: number): Promise<{ ok: boolean }> =>
    backend.mutate('/api/trpc/fund.plan.delete', { id }) as Promise<{ ok: boolean }>,
  addFundTransaction: (input: FundManualTransactionInput): Promise<FundTransaction> =>
    backend.mutate('/api/trpc/fund.transaction.add', input) as Promise<FundTransaction>,
  deleteFundTransaction: (id: number): Promise<{ ok: boolean }> =>
    backend.mutate('/api/trpc/fund.transaction.delete', { id }) as Promise<{ ok: boolean }>,
  openExternal: (url: string): Promise<boolean> => window.api.app.openExternal(url)
}

export const money = (value: number): string =>
  `¥${new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number.isFinite(value) ? value : 0)}`

export const signedMoney = (value: number): string => {
  if (!Number.isFinite(value)) return '—'
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}¥${new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(value))}`
}

export const percent = (value: number, signed = true, digits = 2): string => {
  if (!Number.isFinite(value)) return '—'
  const sign = signed && value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}${Math.abs(value * 100).toFixed(digits)}%`
}

/** 线上行情接口的涨跌幅 / 回撤 / 偏离已经是百分数（例如 -1.28 表示 -1.28%），不能再乘 100 */
export const percentPoints = (value: number, signed = true, digits = 2): string => {
  if (!Number.isFinite(value)) return '—'
  const sign = signed && value > 0 ? '+' : value < 0 ? '−' : ''
  return `${sign}${Math.abs(value).toFixed(digits)}%`
}

export const pnlClass = (value: number): string => (value > 0 ? 'positive' : value < 0 ? 'negative' : '')

export const shortDate = (date: string): string => date.slice(5).replace('-', '/')

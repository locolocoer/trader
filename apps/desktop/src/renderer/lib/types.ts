export type AssetKey = 'csi300' | 'nasdaq' | 'nasdaqOtc' | 'sp500' | 'dividend' | 'cash' | 'tech' | 'bond' | 'gold'
export type ExecutionAssetKey = 'csi300' | 'nasdaq' | 'sp500' | 'dividend' | 'tech' | 'bond' | 'gold'
export type Holdings = Record<AssetKey, number>
export type RiskPauses = Record<ExecutionAssetKey, boolean>

export type DailyPerformanceRecord = {
  date: string
  totalValue: number
  netFlow: number
  assetFlows?: Record<AssetKey, number>
  assetEarnings?: Record<AssetKey, number>
  platformBreakdown?: Partial<Record<AssetKey, { id: string; platform: string; netFlow: number; earnings: number }[]>>
  note?: string
}

export type PortfolioPayload = {
  holdings: Holdings
  surplus: number
  riskPauses: RiskPauses
  performanceRecords: DailyPerformanceRecord[]
  registrationEntries: unknown[]
}

export type PortfolioSnapshot = {
  payload: PortfolioPayload
  revision: number
  updatedAt: string
}

export type SessionUser = {
  id: number
  unionId?: string
  name?: string | null
  role?: string
  avatar?: string | null
}

export type Quote = {
  label: string
  price: number
  changePercent: number
  quoteTime: string
  source: string
  stale?: boolean
}

export type MarketQuotes = {
  fetchedAt: string
  quotes: Record<string, Quote>
}

export type HistoryPoint = { date: string; value: number }

export type MarketHistory = {
  symbol: string
  asset: string
  price: number
  changePercent: number
  quoteTime: string
  return1y?: number
  drawdown?: number
  ma200Deviation?: number
  yearHigh?: number
  yearLow?: number
  history: HistoryPoint[]
  intraday?: HistoryPoint[]
  source: string
  fetchedAt: string
}

export type IntradayPayload = {
  asset: string
  price: number
  previousClose?: number
  changePercent: number
  quoteTime: string
  intraday: HistoryPoint[]
  source: string
  fetchedAt: string
}

export type PaperTrack = {
  id: string
  name: string
  model: string
  modelFile: string
  nav: number
  cash: number
  marketValue: number
  invested: number
  totalPnl: number
  totalReturn: number
  dailyPnl: number
  dailyReturn: number
  dailyInjection: number
}

export type PaperTrade = {
  id: string
  date: string
  track: string
  code: string
  side: 'buy' | 'sell'
  quantity: number
  price: number
  amount: number
  cost: number
  targetWeight: number
}

export type PaperDashboard = {
  account: {
    initDate: string
    endDate: string
    status: 'active' | 'completed'
    nav: number
    cash: number
    marketValue: number
    dailyAmount: number
    totalInjected: number
    totalPnl: number
    totalReturn: number
    dailyPnl: number
    dailyReturn: number
    maxDrawdown: number
    nDays: number
    lastDate: string | null
    lastRebalance: string | null
    nextRebalance: string
    createdAt: string
    updatedAt: string
  }
  tracks: PaperTrack[]
  positions: {
    code: string
    name: string
    track: string
    quantity: number
    price: number
    dayReturn: number | null
    marketValue: number
    weight: number
    targetWeight: number
    costBasis: number
    unrealizedPnl: number
    unrealizedReturn: number | null
  }[]
  targets: Record<string, number>
  navHistory: {
    date: string
    nav: number
    invested: number
    injected: number
    cash: number
    marketValue: number
    dailyPnl: number
    dailyReturn: number
    drawdown: number
    positions: Record<string, number>
    trackNav: Record<string, number>
  }[]
  trades: PaperTrade[]
  archive: null | { strategyName: string; nav: number; totalPnl: number; nDays: number; initDate: string; lastDate: string | null; endDate: string; initCash: number }
  market: { asOf: string; source: string; fetchedAt: string; series: Record<string, { date: string; value: number }[]> }
  model: { name: string; file: string; dailyAmount: number; rebalance: string; fee: number; slippage: number; execution: string }
}

export const TARGETS: Record<ExecutionAssetKey, number> = {
  csi300: 5,
  nasdaq: 45,
  sp500: 10,
  dividend: 5,
  tech: 15,
  bond: 15,
  gold: 5
}

export const ASSET_LABELS: Record<ExecutionAssetKey, string> = {
  csi300: '沪深300',
  nasdaq: '纳指100',
  sp500: '标普500',
  dividend: '标普红利低波50',
  tech: '其他科技',
  bond: '债券基金',
  gold: '黄金'
}

export const ASSET_COLORS: Record<string, string> = {
  csi300: '#5eead4',
  nasdaq: '#60a5fa',
  sp500: '#f472b6',
  dividend: '#fbbf24',
  tech: '#a78bfa',
  bond: '#34d399',
  gold: '#fb923c',
  cash: '#94a3b8'
}

export const QUANT_ETF_NAMES: Record<string, string> = {
  '510300': '沪深300ETF',
  '510050': '上证50ETF',
  '510500': '中证500ETF',
  '159915': '创业板ETF',
  '513100': '纳指ETF',
  '513500': '标普500ETF',
  '515450': '红利低波ETF'
}

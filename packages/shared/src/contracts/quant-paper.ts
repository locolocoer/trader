export const QUANT_ASSETS = [
  { code: "510300", name: "沪深300ETF", symbol: "sh510300", track: "aShare" },
  { code: "510050", name: "上证50ETF", symbol: "sh510050", track: "aShare" },
  { code: "510500", name: "中证500ETF", symbol: "sh510500", track: "aShare" },
  { code: "159915", name: "创业板ETF", symbol: "sz159915", track: "aShare" },
  { code: "513100", name: "纳指ETF", symbol: "sh513100", track: "us" },
  { code: "513500", name: "标普500ETF", symbol: "sh513500", track: "us" },
  { code: "515450", name: "红利低波ETF", symbol: "sh515450", track: "us" },
] as const;

export type QuantAssetCode = typeof QUANT_ASSETS[number]["code"];
export type QuantTrackId = string;
export type QuantValues = Record<QuantAssetCode, number>;
export type QuantTrackValues = Record<string, number>;

export interface QuantHistory {
  dates: string[];
  close: QuantValues[];
  high: QuantValues[];
  low: QuantValues[];
  source: string;
  fetchedAt: string;
}

export interface QuantNavPoint {
  date: string;
  nav: number;
  invested: number;
  injected: number;
  cash: number;
  marketValue: number;
  dailyPnl: number;
  dailyReturn: number;
  unitNav: number;
  drawdown: number;
  rebalanced: boolean;
  cost: number;
  positions: QuantValues;
  trackNav: QuantTrackValues;
}

export interface QuantTrade {
  id: string;
  date: string;
  track: QuantTrackId;
  code: QuantAssetCode;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  amount: number;
  cost: number;
  targetWeight: number;
}

export interface LegacyQuantPaperState {
  schemaVersion: 1;
  strategyId: "m08_risk_parity";
  initCash: 500000;
  initDate: string;
  endDate: string;
  cash: number;
  positions: QuantValues;
  costBasis: QuantValues;
  lastDate: string | null;
  lastRebalance: string | null;
  nav: number;
  nDays: number;
  navHistory: {
    date: string;
    nav: number;
    cash: number;
    marketValue: number;
    dailyPnl: number;
    dailyReturn: number;
    drawdown: number;
    rebalanced: boolean;
    cost: number;
    positions: QuantValues;
  }[];
  trades: Omit<QuantTrade, "track">[];
  status: "active" | "completed";
  createdAt: string;
  updatedAt: string;
  dataSource: string;
}

export interface QuantPaperTrackState {
  id: QuantTrackId;
  model: string;
  cash: number;
  invested: number;
  nav: number;
  dailyPnl: number;
  positions: QuantValues;
  costBasis: QuantValues;
}

export interface QuantPaperState {
  schemaVersion: 2;
  strategyId: "dual_daily";
  initDate: string;
  endDate: string;
  dailyAmount: 476;
  totalInjected: number;
  cash: number;
  positions: QuantValues;
  costBasis: QuantValues;
  tracks: Record<QuantTrackId, QuantPaperTrackState>;
  lastDate: string | null;
  lastRebalance: string | null;
  nav: number;
  nDays: number;
  navHistory: QuantNavPoint[];
  trades: QuantTrade[];
  status: "active" | "completed";
  createdAt: string;
  updatedAt: string;
  dataSource: string;
  legacyArchive?: LegacyQuantPaperState;
}

export interface QuantDashboardPosition {
  code: QuantAssetCode;
  name: string;
  track: QuantTrackId;
  quantity: number;
  price: number;
  dayReturn: number | null;
  marketValue: number;
  weight: number;
  targetWeight: number;
  costBasis: number;
  unrealizedPnl: number;
  unrealizedReturn: number | null;
}

export interface QuantTrackDashboard {
  id: QuantTrackId;
  name: string;
  model: string;
  modelFile: string;
  nav: number;
  cash: number;
  marketValue: number;
  invested: number;
  totalPnl: number;
  totalReturn: number;
  dailyPnl: number;
  dailyReturn: number;
  dailyInjection: number;
}

export interface QuantPaperDashboard {
  account: {
    initDate: string;
    endDate: string;
    status: "active" | "completed";
    nav: number;
    cash: number;
    marketValue: number;
    dailyAmount: number;
    totalInjected: number;
    totalPnl: number;
    totalReturn: number;
    dailyPnl: number;
    dailyReturn: number;
    maxDrawdown: number;
    nDays: number;
    lastDate: string | null;
    lastRebalance: string | null;
    nextRebalance: string;
    createdAt: string;
    updatedAt: string;
  };
  tracks: QuantTrackDashboard[];
  positions: QuantDashboardPosition[];
  targets: QuantValues;
  navHistory: QuantNavPoint[];
  trades: QuantTrade[];
  archive: null | {
    strategyName: string;
    initCash: number;
    nav: number;
    totalPnl: number;
    nDays: number;
    initDate: string;
    lastDate: string | null;
    endDate: string;
  };
  market: {
    asOf: string;
    source: string;
    fetchedAt: string;
    series: Record<QuantAssetCode, { date: string; value: number }[]>;
  };
  model: {
    name: string;
    file: string;
    dailyAmount: number;
    rebalance: string;
    fee: number;
    slippage: number;
    execution: string;
  };
}

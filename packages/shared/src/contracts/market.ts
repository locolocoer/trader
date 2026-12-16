export type MarketQuoteAsset = "csi300" | "nasdaq" | "sp500" | "dividend" | "bond" | "gold";

export type MarketQuote = {
  label: string;
  price: number;
  previousClose?: number;
  changePercent: number;
  quoteTime: string;
  source: string;
  stale?: boolean;
};

export type MarketQuotes = {
  fetchedAt: string;
  quotes: Partial<Record<MarketQuoteAsset, MarketQuote>>;
};

export type MarketHistoryAsset = "csi300" | "nasdaq" | "sp500" | "dividend" | "vix" | "vxn";
export type MarketIntradayAsset = "csi300" | "nasdaq" | "sp500" | "dividend";

export type MarketHistoryPoint = { date: string; value: number };

export type MarketHistory = {
  asset: MarketHistoryAsset;
  symbol: string;
  price: number;
  previousClose: number;
  changePercent: number;
  quoteTime: string;
  return1y: number;
  drawdown: number;
  ma200Deviation: number;
  yearHigh: number;
  yearLow: number;
  history: MarketHistoryPoint[];
  intraday: MarketHistoryPoint[];
  source: string;
  fetchedAt: string;
};

export type IntradayPayload = {
  asset: MarketIntradayAsset;
  price: number;
  previousClose: number;
  changePercent: number;
  quoteTime: string;
  intraday: MarketHistoryPoint[];
  source: string;
  fetchedAt: string;
};

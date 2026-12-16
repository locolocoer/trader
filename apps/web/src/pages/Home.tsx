import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { Activity, AlertTriangle, BrainCircuit, Check, Cloud, CloudOff, CloudUpload, Database, Download, ExternalLink, FlaskConical, LogOut, PencilLine, Plus, RefreshCw, Trash2, WifiOff, X } from "lucide-react";
import { Bar, BarChart, Cell, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { trpc } from "@/providers/trpc";
import { usePortfolioSync } from "@/hooks/usePortfolioSync";
import type { PortfolioPayload } from "@trader/shared/contracts/portfolio";
import { calculateIndicators, explainIndicators } from "@/lib/indicators";
import { calculateAssetPerformance, calculatePerformance, type AssetPerformanceBreakdown, type DailyPerformanceRecord, type PerformanceAssetKey, type RegistrationPlatformBreakdown } from "@trader/shared/performance";
import { applyRegistrationEntryCorrection, applyRegistrationEntryCorrectionToEntries, calculateNextHoldings, calculateRegistrationTotals, EMPTY_ASSET_BREAKDOWN, mergeRegistrationRecord, reviseRegistrationEntry, subtractAssetBreakdowns, sumAssetBreakdown, type RegistrationEntry } from "@trader/shared/registration";
import { calculateMonthlyBaseContributions, subtractMonthlyNetFlows, valuationMultiplier } from "@trader/shared/strategy";
import QuantPaperPanel from "@/components/QuantPaperPanel";
import FundAllocationPanel from "@/components/FundAllocationPanel";

const moneyFormatter = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (value: number) => `¥${moneyFormatter.format(value)}`;
const signedMoney = (value: number | null) => value === null ? "—" : `${value > 0 ? "+" : value < 0 ? "−" : ""}¥${moneyFormatter.format(Math.abs(value))}`;
const toggleAmountSign = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) return value;
  return trimmed.startsWith("-") ? trimmed.slice(1) : `-${trimmed}`;
};
const performanceTooltipContentStyle = {
  background: "#0c1220",
  border: "1px solid #22d3ee",
  borderRadius: 6,
  boxShadow: "0 8px 24px rgba(0, 0, 0, .55)",
  color: "#ffffff",
  padding: "10px 12px",
};
const performanceTooltipLabelStyle = { color: "#cbd5e1", fontSize: 12, marginBottom: 6 };
const performanceTooltipItemStyle = { color: "#ffffff", fontSize: 16, fontWeight: 700, padding: 0 };
const percent = (value: number, digits = 2) => `${value >= 0 ? "+" : ""}${value.toFixed(digits)}%`;
const shanghaiDate = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
const shortDate = (value: string) => value.slice(5).replace("-", "/");
const timeFormat = new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
const dashboardQuoteTime = (value: string) => {
  const chinaMatch = value.match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2})/);
  if (chinaMatch) return `${chinaMatch[2]}/${chinaMatch[3]} ${chinaMatch[4]}`;
  const namedUsMatch = value.match(/^([A-Z]{3})\s+(\d{1,2}),\s+(\d{4})\s+(\d{1,2}:\d{2})(?::\d{2})?\s*(AM|PM)?\s*ET/i);
  if (namedUsMatch) {
    const month = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"].indexOf(namedUsMatch[1].toUpperCase()) + 1;
    if (month) return `${String(month).padStart(2, "0")}/${namedUsMatch[2].padStart(2, "0")} ${namedUsMatch[4]}${namedUsMatch[5] ? ` ${namedUsMatch[5].toUpperCase()}` : ""} ET`;
  }
  const usMatch = value.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}:\d{2})(?::\d{2})?\s*(AM|PM)?)?/i);
  if (usMatch) {
    const date = `${usMatch[1].padStart(2, "0")}/${usMatch[2].padStart(2, "0")}`;
    const time = usMatch[4] ? ` ${usMatch[4]}${usMatch[5] ? ` ${usMatch[5].toUpperCase()}` : ""}` : "";
    return `${date}${time} ET`;
  }
  return "时间见详情";
};
const zonedFormatters = new Map<string, Intl.DateTimeFormat>();

function zonedParts(timestamp: number, timeZone: string) {
  let formatter = zonedFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
    zonedFormatters.set(timeZone, formatter);
  }
  return Object.fromEntries(formatter.formatToParts(new Date(timestamp)).filter((part) => part.type !== "literal").map((part) => [part.type, Number(part.value)]));
}

function exchangeDay(timestamp: number, timeZone: string) {
  const parts = zonedParts(timestamp, timeZone);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

function exchangeTimestamp(day: string, time: string, timeZone: string) {
  const [year, month, date] = day.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  const wallClock = Date.UTC(year, month - 1, date, hour, minute, 0);
  const offsetAt = (timestamp: number) => {
    const parts = zonedParts(timestamp, timeZone);
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - timestamp;
  };
  const initial = wallClock - offsetAt(wallClock);
  return wallClock - offsetAt(initial);
}

type Tab = "today" | "assistant" | "allocation" | "performance" | "chart" | "paper" | "method";
type AssetKey = "csi300" | "nasdaq" | "sp500" | "dividend" | "tech" | "bond" | "gold";
type TrendAsset = "csi300" | "nasdaq" | "sp500" | "dividend" | "vix" | "vxn";
type HoldingKey = PerformanceAssetKey;
type Holdings = Record<HoldingKey, number>;
type AllocationValues = Record<AssetKey, number>;
type PlatformDraftRow = { id: string; platform: string; netFlow: string; earnings: string };
type PlatformDraft = Record<HoldingKey, PlatformDraftRow[]>;
type RiskPauses = Record<AssetKey, boolean>;
type ReturnScenario = Record<AssetKey, number>;

const ALLOCATION: { key: AssetKey; name: string; target: number; role: string; series: string }[] = [
  { key: "csi300", name: "沪深300", target: 5, role: "A股核心", series: "var(--series-1)" },
  { key: "nasdaq", name: "纳指100", target: 45, role: "海外成长", series: "var(--series-2)" },
  { key: "sp500", name: "标普500", target: 10, role: "美国大盘核心", series: "var(--series-6)" },
  { key: "dividend", name: "标普红利低波50", target: 5, role: "场外联接A 008163 · 515450行情参考", series: "var(--series-7)" },
  { key: "tech", name: "其他科技", target: 15, role: "高弹性卫星", series: "var(--series-3)" },
  { key: "bond", name: "债券基金", target: 15, role: "稳定与再平衡", series: "var(--series-4)" },
  { key: "gold", name: "黄金", target: 5, role: "分散股债风险", series: "var(--series-5)" },
];
const HOLDING_ACCOUNTS: { key: HoldingKey; name: string; targetLabel: string; series: string }[] = [
  { key: "csi300", name: "沪深300", targetLabel: "目标 5%", series: "var(--series-1)" },
  { key: "nasdaqOtc", name: "纳指100", targetLabel: "目标 45%", series: "var(--series-2)" },
  { key: "sp500", name: "标普500", targetLabel: "目标 10%", series: "var(--series-6)" },
  { key: "dividend", name: "标普红利低波50", targetLabel: "联接A 008163 · 目标 5%", series: "var(--series-7)" },
  { key: "tech", name: "其他科技", targetLabel: "目标 15%", series: "var(--series-3)" },
  { key: "bond", name: "债券基金", targetLabel: "目标 15%", series: "var(--series-4)" },
  { key: "gold", name: "黄金", targetLabel: "目标 5%", series: "var(--series-5)" },
  { key: "cash", name: "现金", targetLabel: "仅登记 · 不参与定投", series: "var(--series-8)" },
];

function createPlatformRow(platform = "", netFlow = "", earnings = ""): PlatformDraftRow {
  return { id: crypto.randomUUID(), platform, netFlow, earnings };
}

function createEmptyPlatformDraft(): PlatformDraft {
  return Object.fromEntries(HOLDING_ACCOUNTS.map((asset) => [asset.key, [createPlatformRow()]])) as PlatformDraft;
}

function createPlatformDraft(
  flows: AssetPerformanceBreakdown = EMPTY_ASSET_BREAKDOWN,
  earnings: AssetPerformanceBreakdown = EMPTY_ASSET_BREAKDOWN,
  platformBreakdown?: RegistrationPlatformBreakdown,
  legacySummary = false,
): PlatformDraft {
  return Object.fromEntries(HOLDING_ACCOUNTS.map((asset) => {
    const savedRows = platformBreakdown?.[asset.key];
    if (savedRows?.length) {
      return [asset.key, savedRows.map((row) => ({
        ...row,
        netFlow: row.netFlow ? String(row.netFlow) : "",
        earnings: row.earnings ? String(row.earnings) : "",
      }))];
    }
    const hasLegacyAmount = legacySummary && ((flows[asset.key] ?? 0) !== 0 || (earnings[asset.key] ?? 0) !== 0);
    return [asset.key, [createPlatformRow(
      hasLegacyAmount ? "历史汇总" : "",
      flows[asset.key] ? String(flows[asset.key]) : "",
      earnings[asset.key] ? String(earnings[asset.key]) : "",
    )]];
  })) as PlatformDraft;
}

const PLATFORM_SUGGESTIONS = ["微众银行", "支付宝", "南方基金", "万家基金", "券商账户", "银行App"];
const TARGET = Object.fromEntries(ALLOCATION.map((asset) => [asset.key, asset.target])) as Record<AssetKey, number>;
const EQUITY_TARGET = TARGET.csi300 + TARGET.nasdaq + TARGET.sp500 + TARGET.dividend + TARGET.tech;
const TECH_TARGET = TARGET.nasdaq + TARGET.tech;
const RETURN_TARGET = 10;
const RETURN_SCENARIOS: Record<"conservative" | "planning" | "optimistic" | "stress", ReturnScenario> = {
  conservative: { csi300: 6, nasdaq: 8, sp500: 7, dividend: 5, tech: 9, bond: 2, gold: 2 },
  planning: { csi300: 8, nasdaq: 12, sp500: 9, dividend: 7, tech: 12, bond: 3, gold: 4 },
  optimistic: { csi300: 10, nasdaq: 15, sp500: 12, dividend: 10, tech: 16, bond: 4, gold: 6 },
  stress: { csi300: -25, nasdaq: -35, sp500: -30, dividend: -20, tech: -40, bond: 2, gold: 5 },
};
const scenarioReturn = (scenario: ReturnScenario) => ALLOCATION.reduce((sum, asset) => sum + asset.target * scenario[asset.key] / 100, 0);
const SCENARIO_RETURNS = {
  conservative: scenarioReturn(RETURN_SCENARIOS.conservative),
  planning: scenarioReturn(RETURN_SCENARIOS.planning),
  optimistic: scenarioReturn(RETURN_SCENARIOS.optimistic),
  stress: scenarioReturn(RETURN_SCENARIOS.stress),
};
const RISK_EVENTS: Record<AssetKey, string> = {
  csi300: "异常溢价 / 流动性",
  nasdaq: "溢价自动判断 / 手动风险",
  sp500: "美股估值 / 汇率 / 集中度",
  dividend: "红利风格 / 利率 / 跟踪误差",
  tech: "经理 / 风格 / 集中度",
  bond: "信用 / 久期 / 异常回撤",
  gold: "异常溢价 / 跟踪",
};
const ASSISTANT_ACTION_LABELS = { add: "研究增配", hold: "维持观察", reduce: "降低敞口", wait: "暂缓行动" } as const;
const ASSISTANT_CONFIDENCE_LABELS = { low: "较低", medium: "中等", high: "较高" } as const;
const modelPercent = (value: number, signed = true) => `${signed && value > 0 ? "+" : ""}${(value * 100).toFixed(1)}%`;
const TECH_FUND_PLAN = {
  primary: { name: "嘉实科技创新混合", code: "007343", manager: "王贵重" },
  alternate: { name: "易方达信息产业混合A", code: "001513", manager: "郑希" },
  reviewedAt: "2026-10-23",
  holdingsBasis: "2026年二季报",
};
const EMPTY_HOLDINGS: Holdings = { csi300: 0, nasdaq: 0, nasdaqOtc: 0, sp500: 0, dividend: 0, cash: 0, tech: 0, bond: 0, gold: 0 };
const EMPTY_ALLOCATION: AllocationValues = { csi300: 0, nasdaq: 0, sp500: 0, dividend: 0, tech: 0, bond: 0, gold: 0 };
const EMPTY_RISK_PAUSES: RiskPauses = { csi300: false, nasdaq: false, sp500: false, dividend: false, tech: false, bond: false, gold: false };
const assetHolding = (holdings: Holdings, key: AssetKey) => holdings[key] + (key === "nasdaq" ? holdings.nasdaqOtc : 0);

function loadHoldings(): Holdings {
  try {
    const saved = localStorage.getItem("multi-asset-holdings");
    return saved ? { ...EMPTY_HOLDINGS, ...JSON.parse(saved) } : EMPTY_HOLDINGS;
  } catch { return EMPTY_HOLDINGS; }
}

function loadRiskPauses(): RiskPauses {
  try {
    const saved = localStorage.getItem("multi-asset-risk-pauses");
    return saved ? { ...EMPTY_RISK_PAUSES, ...JSON.parse(saved) } : EMPTY_RISK_PAUSES;
  } catch { return EMPTY_RISK_PAUSES; }
}

function loadPerformanceRecords(): DailyPerformanceRecord[] {
  try {
    const saved = JSON.parse(localStorage.getItem("multi-asset-performance") ?? "[]") as DailyPerformanceRecord[];
    return Array.isArray(saved) ? saved.filter((record) =>
      /^\d{4}-\d{2}-\d{2}$/.test(record.date) &&
      Number.isFinite(record.totalValue) && record.totalValue >= 0 &&
      Number.isFinite(record.netFlow)
    ) : [];
  } catch { return []; }
}

function loadRegistrationEntries(): RegistrationEntry[] {
  try {
    const saved = JSON.parse(localStorage.getItem("multi-asset-registration-entries") ?? "[]") as RegistrationEntry[];
    return Array.isArray(saved) ? saved.filter((entry) =>
      typeof entry.id === "string" && typeof entry.createdAt === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(entry.date) && entry.assetFlows && entry.assetEarnings
    ) : [];
  } catch { return []; }
}

export default function Home() {
  const selectedCode = "159941";
  const [tab, setTab] = useState<Tab>("today");
  const [assistantAsset, setAssistantAsset] = useState<AssetKey>("csi300");
  const [performanceAsset, setPerformanceAsset] = useState<"all" | HoldingKey>("all");
  const [newsTopic, setNewsTopic] = useState<"all" | "csi300" | "nasdaq" | "tech">("all");
  const [trendGroup, setTrendGroup] = useState<"csi300" | "nasdaq" | "sp500" | "dividend">("csi300");
  const [trendAsset, setTrendAsset] = useState<TrendAsset>("csi300");
  const [trendRange, setTrendRange] = useState<"intraday" | "week" | "year" | "10y" | "20y">("year");
  const isVolatilityTrend = trendAsset === "vix" || trendAsset === "vxn";
  const selectTrendAsset = (asset: TrendAsset) => {
    setTrendAsset(asset);
    if ((asset === "vix" || asset === "vxn") && trendRange === "intraday") setTrendRange("year");
  };
  const selectTrendGroup = (group: "csi300" | "nasdaq" | "sp500" | "dividend") => {
    setTrendGroup(group);
    selectTrendAsset(group);
  };
  const [penetrationRange, setPenetrationRange] = useState<"week" | "year" | "10y">("year");
  const [surplus, setSurplus] = useState(() => Number(localStorage.getItem("multi-asset-surplus")) || 10000);
  const [holdings, setHoldings] = useState<Holdings>(loadHoldings);
  const [platformDraft, setPlatformDraft] = useState<PlatformDraft>(createEmptyPlatformDraft);
  const [riskPauses, setRiskPauses] = useState<RiskPauses>(loadRiskPauses);
  const [performanceRecords, setPerformanceRecords] = useState<DailyPerformanceRecord[]>(loadPerformanceRecords);
  const [registrationEntries, setRegistrationEntries] = useState<RegistrationEntry[]>(loadRegistrationEntries);
  const [recordDraft, setRecordDraft] = useState(() => ({ date: shanghaiDate(), note: "" }));
  const [editingRecordDate, setEditingRecordDate] = useState<string | null>(null);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [registrationError, setRegistrationError] = useState("");
  const [premiumOverride, setPremiumOverride] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const syncPayload = useMemo<PortfolioPayload>(() => ({
    holdings,
    surplus,
    riskPauses,
    performanceRecords,
    registrationEntries,
  }), [holdings, surplus, riskPauses, performanceRecords, registrationEntries]);
  const applySyncPayload = useCallback((next: PortfolioPayload) => {
    setHoldings(next.holdings);
    setSurplus(next.surplus);
    setRiskPauses(next.riskPauses);
    setPerformanceRecords([...next.performanceRecords].sort((a, b) => a.date.localeCompare(b.date)));
    setRegistrationEntries(next.registrationEntries);
  }, []);
  const {
    user,
    isAuthenticated,
    authLoading,
    logout,
    status: syncStatus,
    versionHash: syncVersionHash,
    updatedAt: syncUpdatedAt,
    conflict: syncConflict,
    conflictVersionHash: syncConflictVersionHash,
    chooseCloud,
    chooseLocal,
    retry: retrySync,
  } = usePortfolioSync(syncPayload, applySyncPayload);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const confirmationDialogRef = useRef<HTMLDialogElement>(null);
  const utils = trpc.useUtils();
  const { data, isLoading, isError, error, refetch } = trpc.market.snapshot.useQuery(
    { force: false },
    { refetchInterval: 300_000, refetchOnWindowFocus: true, retry: 1 },
  );
  const { data: penetrationSnapshot, isLoading: penetrationLoading } = trpc.market.penetration.useQuery(
    undefined,
    { enabled: tab === "chart", refetchOnWindowFocus: true, retry: 1 },
  );
  const { data: dashboardQuotes, isError: dashboardQuotesIsError } = trpc.market.quotes.useQuery(
    undefined,
    {
      enabled: tab === "today",
      refetchInterval: 5_000,
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: true,
      retry: 1,
    },
  );
  const snapshotTrendData = trendAsset === "csi300" ? data?.csi300
    : trendAsset === "nasdaq" ? data?.index
      : trendAsset === "sp500" ? data?.sp500
        : trendAsset === "dividend" ? data?.dividend : undefined;
  const {
    data: liveIntraday,
    isError: intradayIsError,
    isFetching: intradayIsFetching,
  } = trpc.market.intraday.useQuery(
    { asset: isVolatilityTrend ? "nasdaq" : trendAsset },
    {
      enabled: tab === "chart" && trendRange === "intraday" && !isVolatilityTrend,
      refetchInterval: 5_000,
      refetchIntervalInBackground: false,
      refetchOnWindowFocus: true,
      retry: 1,
    },
  );
  const { data: directTrendHistory, isError: trendHistoryIsError, isLoading: trendHistoryIsLoading } = trpc.market.history.useQuery(
    { asset: trendAsset },
    {
      enabled: tab === "chart" && (trendRange !== "intraday" || !snapshotTrendData),
      refetchInterval: 300_000,
      refetchOnWindowFocus: true,
      retry: 1,
    },
  );
  const { data: intelligence, isLoading: intelligenceLoading, isError: intelligenceIsError, error: intelligenceError, refetch: refetchIntelligence } = trpc.intelligence.snapshot.useQuery(
    { force: false },
    {
      refetchInterval: (query) => query.state.data?.ai.status === "pending" ? 10_000 : 300_000,
      refetchOnWindowFocus: true,
      retry: 1,
    },
  );
  const assistantQuery = trpc.tradingAssistant.snapshot.useQuery(
    { force: false },
    { enabled: tab === "assistant", refetchOnWindowFocus: false, refetchInterval: false, retry: false },
  );
  const assistantRefresh = trpc.tradingAssistant.refresh.useMutation({
    onSuccess: (payload) => utils.tradingAssistant.snapshot.setData({ force: false }, payload),
  });
  const fundDashboardQuery = trpc.fund.dashboard.useQuery(undefined, {
    enabled: isAuthenticated,
    refetchInterval: isAuthenticated ? 60_000 : false,
    retry: 1,
  });

  useEffect(() => { localStorage.setItem("multi-asset-holdings", JSON.stringify(holdings)); }, [holdings]);
  useEffect(() => { localStorage.setItem("multi-asset-surplus", String(surplus)); }, [surplus]);
  useEffect(() => { localStorage.setItem("multi-asset-risk-pauses", JSON.stringify(riskPauses)); }, [riskPauses]);
  useEffect(() => { localStorage.setItem("multi-asset-performance", JSON.stringify(performanceRecords)); }, [performanceRecords]);
  useEffect(() => { localStorage.setItem("multi-asset-registration-entries", JSON.stringify(registrationEntries)); }, [registrationEntries]);

  const funds = useMemo(() => data?.funds ?? [], [data]);
  const selected = funds.find((fund) => fund.code === selectedCode) ?? funds[0];
  const premium = premiumOverride === null ? selected?.premium ?? 0 : Number(premiumOverride) || 0;
  const drawdown = data?.index.drawdown ?? 0;
  const fundCategoryValues = useMemo<Record<string, number>>(
    () => Object.fromEntries((fundDashboardQuery.data?.categories ?? []).map((category) => [category.key, category.fundMarketValue])),
    [fundDashboardQuery.data],
  );
  const effectiveHoldings = useMemo<Holdings>(() => ({
    ...holdings,
    csi300: holdings.csi300 + (fundCategoryValues.csi300 ?? 0),
    nasdaqOtc: holdings.nasdaqOtc + (fundCategoryValues.nasdaq ?? 0),
    sp500: holdings.sp500 + (fundCategoryValues.sp500 ?? 0),
    dividend: holdings.dividend + (fundCategoryValues.dividend ?? 0),
    cash: holdings.cash + (fundCategoryValues.cash ?? 0),
    tech: holdings.tech + (fundCategoryValues.tech ?? 0),
    bond: holdings.bond + (fundCategoryValues.bond ?? 0),
    gold: holdings.gold + (fundCategoryValues.gold ?? 0),
  }), [holdings, fundCategoryValues]);
  const legacyPortfolioTotal = HOLDING_ACCOUNTS.reduce((sum, asset) => sum + holdings[asset.key], 0);
  const portfolioTotal = HOLDING_ACCOUNTS.reduce((sum, asset) => sum + effectiveHoldings[asset.key], 0);
  const hasHoldings = portfolioTotal > 0;
  const performance = useMemo(() => calculatePerformance(performanceRecords, RETURN_TARGET / 100), [performanceRecords]);
  const performanceChartPoints = performance.points.filter((point) => point.profit !== null).slice(-60);
  const assetPerformancePoints = useMemo(() => performanceAsset === "all"
    ? []
    : calculateAssetPerformance(performanceRecords, performanceAsset), [performanceAsset, performanceRecords]);
  const assetPerformanceChartPoints = assetPerformancePoints.slice(-60);
  const assetPerformanceNetFlow = assetPerformancePoints.reduce((sum, point) => sum + point.netFlow, 0);
  const latestAssetPerformance = assetPerformancePoints.at(-1);
  const performanceAssetName = performanceAsset === "all"
    ? "全部账户"
    : HOLDING_ACCOUNTS.find((asset) => asset.key === performanceAsset)?.name ?? "当前资产";
  const auditEntries = [...registrationEntries].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const baseTrendData = snapshotTrendData ?? (directTrendHistory?.asset === trendAsset ? directTrendHistory : undefined);
  const trendData = useMemo(() => {
    if (!baseTrendData) return undefined;
    if (trendRange !== "intraday") {
      if (directTrendHistory?.asset !== trendAsset) return baseTrendData;
      const directIsNewer = (directTrendHistory.history.at(-1)?.date ?? "") >= (baseTrendData.history.at(-1)?.date ?? "");
      return {
        ...baseTrendData,
        ...directTrendHistory,
        history: directIsNewer ? directTrendHistory.history : baseTrendData.history,
      };
    }
    if (liveIntraday?.asset !== trendAsset) return baseTrendData;
    return { ...baseTrendData, ...liveIntraday };
  }, [baseTrendData, directTrendHistory, liveIntraday, trendAsset, trendRange]);
  const trendName = {
    csi300: "沪深300指数",
    nasdaq: "纳指100参考 QQQ",
    sp500: "标普500参考 SPY",
    dividend: "标普红利低波50参考 南方515450",
    vix: "VIX · 标普500波动率指数",
    vxn: "VXN · 纳指100波动率指数",
  }[trendAsset];
  const isChinaTrend = trendAsset === "csi300" || trendAsset === "dividend";
  const currency = trendAsset === "dividend" ? "元" : trendAsset === "nasdaq" || trendAsset === "sp500" ? "美元" : "点";
  const rangeLabels = { intraday: "日内", week: "近1周", year: "近1年", "10y": "近10年", "20y": "近20年" };
  const penetrationAllHistory = useMemo(() => {
    const points = new Map([
      ...(penetrationSnapshot?.history ?? []),
      ...(data?.csi300PenetrationHistory ?? []),
    ].map((point) => [point.date, point]));
    for (const current of [penetrationSnapshot?.current, data?.csi300Penetration]) {
      if (!current) continue;
      const existing = points.get(current.tradeDate);
      if (!existing || current.aligned !== false || existing.aligned === false) {
        points.set(current.tradeDate, {
          date: current.tradeDate,
          ratio: current.ratio,
          etfMarketValue: current.etfMarketValue,
          freeFloatMarketValue: current.freeFloatMarketValue,
          indexTradeDate: current.indexTradeDate,
          aligned: current.aligned,
        });
      }
    }
    return [...points.values()].sort((a, b) => a.date.localeCompare(b.date));
  }, [data, penetrationSnapshot]);
  const penetrationHistory = useMemo(() => {
    const latestDate = penetrationAllHistory.at(-1)?.date;
    if (!latestDate) return [];
    const days = penetrationRange === "week" ? 7 : penetrationRange === "year" ? 365 : 3653;
    const latestTime = new Date(`${latestDate}T00:00:00Z`).getTime();
    return penetrationAllHistory.filter((point) =>
      new Date(`${point.date}T00:00:00Z`).getTime() >= latestTime - days * 86_400_000
    );
  }, [penetrationAllHistory, penetrationRange]);
  const penetrationLatest = penetrationAllHistory.at(-1);
  const penetrationIsReference = penetrationLatest?.aligned === false;
  const penetrationPeriodHigh = penetrationHistory.length ? Math.max(...penetrationHistory.map((point) => point.ratio)) : 0;
  const penetrationPeriodLow = penetrationHistory.length ? Math.min(...penetrationHistory.map((point) => point.ratio)) : 0;
  const trendHistory = useMemo(() => {
    if (!trendData) return [];
    if (trendRange === "intraday") {
      const points = trendData.intraday ?? [];
      const latest = points.at(-1);
      if (!latest) return [];
      const timeZone = isChinaTrend ? "Asia/Shanghai" : "America/New_York";
      const day = isChinaTrend
        ? exchangeDay(Date.now(), timeZone)
        : exchangeDay(new Date(latest.date).getTime(), timeZone);
      const dayPoints = points.filter((point) => exchangeDay(new Date(point.date).getTime(), timeZone) === day);
      if (isChinaTrend) return dayPoints;
      const regularOpen = exchangeTimestamp(day, "09:30", timeZone);
      const regularClose = exchangeTimestamp(day, "16:00", timeZone);
      return dayPoints.filter((point) => {
        const timestamp = new Date(point.date).getTime();
        return timestamp >= regularOpen && timestamp <= regularClose;
      });
    }
    const days = trendRange === "week" ? 7 : trendRange === "year" ? 365 : trendRange === "10y" ? 3653 : 7320;
    const latestTime = new Date(trendData.history.at(-1)?.date ?? Date.now()).getTime();
    return trendData.history.filter((point) => new Date(point.date).getTime() >= latestTime - days * 86_400_000);
  }, [trendData, trendRange, isChinaTrend]);
  const indicatorPoints = useMemo(() => {
    if (trendRange === "intraday") return calculateIndicators(trendHistory);
    const dates = new Set(trendHistory.map((point) => point.date));
    return calculateIndicators(trendData?.history ?? []).filter((point) => dates.has(point.date));
  }, [trendData, trendHistory, trendRange]);
  const intradaySession = useMemo(() => {
    const sessionPoints = trendData?.intraday ?? [];
    if (trendRange !== "intraday" || !sessionPoints.length) return null;
    const timeZone = isChinaTrend ? "Asia/Shanghai" : "America/New_York";
    const day = isChinaTrend
      ? exchangeDay(Date.now(), timeZone)
      : exchangeDay(new Date(sessionPoints.at(-1)!.date).getTime(), timeZone);
    if (isChinaTrend) {
      if (!sessionPoints.some((point) => exchangeDay(new Date(point.date).getTime(), timeZone) === day)) return null;
      const morningStart = exchangeTimestamp(day, "09:30", timeZone);
      const lunchStart = exchangeTimestamp(day, "11:30", timeZone);
      const afternoonStart = exchangeTimestamp(day, "13:00", timeZone);
      return {
        start: 0,
        end: 240,
        ticks: [0, 60, 120, 180, 240],
        tickLabels: { 0: "09:30", 60: "10:30", 120: "11:30／13:00", 180: "14:00", 240: "15:00" } as Record<number, string>,
        toX: (date: string) => {
          const timestamp = new Date(date).getTime();
          if (timestamp <= lunchStart) return (timestamp - morningStart) / 60_000;
          if (timestamp >= afternoonStart) return 120 + (timestamp - afternoonStart) / 60_000;
          return 120;
        },
      };
    }
    const times = ["09:30", "11:00", "12:30", "14:00", "16:00"];
    const ticks = times.map((time) => exchangeTimestamp(day, time, timeZone));
    const displayTimeZone = "Asia/Shanghai";
    const firstDisplayDay = exchangeDay(ticks[0], displayTimeZone);
    const tickLabels = Object.fromEntries(ticks.map((tick, index) => {
      const time = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: displayTimeZone }).format(new Date(tick));
      const firstTickAfterMidnight = index > 0 && exchangeDay(tick, displayTimeZone) !== firstDisplayDay && exchangeDay(ticks[index - 1], displayTimeZone) === firstDisplayDay;
      return [tick, `${firstTickAfterMidnight ? "次日" : ""}${time}`];
    })) as Record<number, string>;
    return { start: ticks[0], end: ticks.at(-1)!, ticks, tickLabels, toX: (date: string) => new Date(date).getTime() };
  }, [trendData, trendRange, isChinaTrend]);
  const mainChartPoints = useMemo(() => trendRange === "intraday"
    ? indicatorPoints.map((point) => ({ ...point, timestamp: intradaySession?.toX(point.date) ?? new Date(point.date).getTime() }))
    : indicatorPoints, [indicatorPoints, intradaySession, trendRange]);
  const indicatorSummary = explainIndicators(indicatorPoints);
  const latestIndicators = indicatorPoints.at(-1);
  const displayedTrendPrice = trendRange === "intraday" ? trendHistory.at(-1)?.value ?? null : trendData?.price ?? null;
  const periodHigh = trendHistory.length ? Math.max(...trendHistory.map((point) => point.value)) : 0;
  const periodLow = trendHistory.length ? Math.min(...trendHistory.map((point) => point.value)) : 0;
  const intradayPrevClose = trendRange === "intraday" ? (trendData?.previousClose ?? null) : null;
  // 日内纵轴必须把昨收包含进去：否则单边行情时昨收落在当日价格区间之外，
  // ReferenceLine 会被纵轴自动范围裁掉，用户看不到昨收线。
  const intradayYDomain = useMemo(() => {
    if (trendRange !== "intraday") return ["auto", "auto"] as [string, string];
    const values = trendHistory.map((point) => point.value).filter((value) => Number.isFinite(value));
    if (intradayPrevClose === null || !values.length) return ["auto", "auto"] as [string, string];
    const low = Math.min(...values, intradayPrevClose);
    const high = Math.max(...values, intradayPrevClose);
    const pad = (high - low) * 0.05 || Math.max(Math.abs(high) * 0.001, 1);
    return [low - pad, high + pad] as [number, number];
  }, [trendRange, trendHistory, intradayPrevClose]);
  // 日内涨跌以昨收为基准（不是当日第一根K线）
  const periodReturn = trendRange === "intraday"
    ? (intradayPrevClose && displayedTrendPrice !== null ? (displayedTrendPrice / intradayPrevClose - 1) * 100 : 0)
    : (trendHistory.length && displayedTrendPrice !== null ? (displayedTrendPrice / trendHistory[0].value - 1) * 100 : 0);
  const periodDrawdown = periodHigh && displayedTrendPrice !== null ? (1 - displayedTrendPrice / periodHigh) * 100 : 0;
  const periodMa200Deviation = latestIndicators?.ma200 && displayedTrendPrice !== null ? (displayedTrendPrice / latestIndicators.ma200 - 1) * 100 : null;
  const trendTick = (value: string | number) => trendRange === "intraday"
    ? new Intl.DateTimeFormat("zh-CN", {
        month: !isChinaTrend ? "2-digit" : undefined,
        day: !isChinaTrend ? "2-digit" : undefined,
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: "Asia/Shanghai",
      }).format(new Date(Number(value)))
    : trendRange === "10y" || trendRange === "20y" ? String(value).slice(0, 4) : shortDate(String(value));
  const chartTick = (value: string | number) => trendRange === "intraday" && intradaySession?.tickLabels
    ? intradaySession.tickLabels[Number(value)] ?? ""
    : trendTick(value);

  const overweightPauses = useMemo(() => Object.fromEntries(ALLOCATION.map((asset) => {
    const currentWeight = hasHoldings ? assetHolding(effectiveHoldings, asset.key) / portfolioTotal * 100 : 0;
    return [asset.key, hasHoldings && currentWeight - asset.target > 5];
  })) as RiskPauses, [effectiveHoldings, hasHoldings, portfolioTotal]);

  const monthNetFlows = useMemo(() => {
    const result: AllocationValues = { ...EMPTY_ALLOCATION };
    const currentMonth = shanghaiDate().slice(0, 7);
    performanceRecords.filter((record) => record.date.startsWith(currentMonth)).forEach((record) => {
      ALLOCATION.forEach((asset) => {
        result[asset.key] += asset.key === "nasdaq"
          ? (record.assetFlows?.nasdaq ?? 0) + (record.assetFlows?.nasdaqOtc ?? 0)
          : record.assetFlows?.[asset.key] ?? 0;
      });
    });
    return result;
  }, [performanceRecords]);
  const monthNetFlowTotal = Object.values(monthNetFlows).reduce((sum, value) => sum + value, 0);
  const remainingBudget = Math.max(0, surplus - monthNetFlowTotal);

  const monthlyBaseContributions = useMemo(() => calculateMonthlyBaseContributions(
    ALLOCATION,
    Object.fromEntries(ALLOCATION.map((asset) => [asset.key, assetHolding(effectiveHoldings, asset.key)])) as AllocationValues,
    monthNetFlows,
    surplus,
    overweightPauses,
  ), [effectiveHoldings, monthNetFlows, overweightPauses, surplus]);
  const contributions = subtractMonthlyNetFlows(monthlyBaseContributions, monthNetFlows);

  const nasdaqMultiplier = premium > 5 ? 0 : premium > 2 ? 0.5 : drawdown >= 30 ? 1.5 : drawdown >= 20 ? 1.25 : 1;
  const valuationAdjustments = {
    csi300: valuationMultiplier("csi300", data?.valuations?.csi300),
    tech: valuationMultiplier("tech", data?.valuations?.tech),
  };
  const executionMultipliers = Object.fromEntries(ALLOCATION.map((asset) => [
    asset.key,
    asset.key === "nasdaq" ? nasdaqMultiplier : asset.key === "csi300" || asset.key === "tech" ? valuationAdjustments[asset.key].multiplier : 1,
  ])) as AllocationValues;
  const actualContributions = subtractMonthlyNetFlows(monthlyBaseContributions, monthNetFlows, executionMultipliers, riskPauses);
  const actualTotal = Object.values(actualContributions).reduce((sum, value) => sum + value, 0);
  const cashReserved = Math.max(0, remainingBudget - actualTotal);
  const extraInvestment = Math.max(0, actualTotal - remainingBudget);
  const shanghaiNow = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Shanghai" }));
  const isWeekend = shanghaiNow.getDay() === 0 || shanghaiNow.getDay() === 6;
  const coreExecutionComponents = ["ETF与基金净值", "QQQ行情", "沪深300行情", "指数估值"];
  const staleExecutionComponents = data?.stale
    ? data.staleComponents?.length
      ? data.staleComponents.filter((name) => coreExecutionComponents.includes(name))
      : ["核心行情"]
    : [];
  const auxiliaryStaleComponents = (data?.staleComponents ?? []).filter((name) => !coreExecutionComponents.includes(name));
  const executionDataStale = staleExecutionComponents.length > 0;
  const executionTitle = isWeekend ? "今天不执行，等待下一工作日" : !data || isLoading ? "正在核验实时行情" : executionDataStale ? "核心执行数据未刷新，暂缓新增" : auxiliaryStaleComponents.length ? "核心行情已更新，可按规则执行" : "今天可按规则执行";
  const executionDescription = isWeekend ? "场内ETF今日不可交易；场外基金周末提交也没有净值确认优势。下一工作日开盘后复核，法定节假日继续顺延。" : !data || isLoading ? "正在检查行情、估值与溢价，暂不提供执行金额；新闻与AI不参与执行门槛。" : executionDataStale ? `等待${staleExecutionComponents.join("、")}恢复，不使用旧数据完成本月计划。` : auxiliaryStaleComponents.length ? `${auxiliaryStaleComponents.join("、")}暂未刷新，不影响核心执行；开盘15—30分钟后复核实时IOPV溢价。` : "开盘15—30分钟后复核实时IOPV溢价，再按下方金额执行。新闻与AI分析仅供参考，不参与执行门槛。";
  const executionBrief = isWeekend
    ? "周末不交易，下一工作日复核。"
    : !data || isLoading
      ? "核验完成后再执行。"
      : executionDataStale
        ? "核心数据恢复前不新增。"
        : auxiliaryStaleComponents.length
          ? "核心行情已更新，辅助参考稍后复核。"
          : "按下方金额执行，开盘15—30分钟后复核溢价。";
  const filteredNews = (intelligence?.news ?? []).filter((item) => newsTopic === "all" || item.topic === newsTopic).slice(0, 12);
  const aiViewLabels = { supportive: "偏支持", neutral: "中性", cautious: "偏谨慎" };
  const topicLabels = { csi300: "A股", nasdaq: "海外", tech: "科技", macro: "宏观" };
  const assistantData = assistantQuery.data;
  const selectedAssistantAsset = assistantData?.assets.find((asset) => asset.key === assistantAsset) ?? assistantData?.assets[0];
  const selectedAssistantReview = assistantData?.ai.status === "ok"
    ? assistantData.ai.assetViews.find((view) => view.key === selectedAssistantAsset?.key)
    : undefined;
  const selectedAssistantWeight = selectedAssistantAsset && hasHoldings
    ? assetHolding(effectiveHoldings, selectedAssistantAsset.key) / portfolioTotal * 100
    : null;
  const selectedAssistantTarget = ALLOCATION.find((asset) => asset.key === selectedAssistantAsset?.key)?.target ?? 0;
  const syncLabel = !isAuthenticated ? "登录同步" : authLoading || syncStatus === "loading" ? "连接云端" : syncStatus === "saving" ? "同步中" : syncStatus === "error" ? "同步重试" : syncStatus === "conflict" ? "版本冲突" : "云端已同步";
  const syncNotice = isAuthenticated
    ? "持仓、逐次登记、每日收益、每月结余与暂缓参数保存到当前账户，并在登录同一账户的设备间自动同步；本机仍保留缓存。"
    : "当前数据仅保存在此浏览器。使用Kimi登录后，可上传本机数据并在桌面端和手机端同步。";
  const parsedPlatformDraft = Object.fromEntries(HOLDING_ACCOUNTS.map((asset) => [asset.key, platformDraft[asset.key].map((row) => ({
    ...row,
    platform: row.platform.trim(),
    netFlow: row.netFlow.trim() === "" ? 0 : Number(row.netFlow),
    earnings: row.earnings.trim() === "" ? 0 : Number(row.earnings),
  }))])) as Record<HoldingKey, { id: string; platform: string; netFlow: number; earnings: number }[]>;
  // 账户列表可能少于资产定义（例如已取消的「纳指场内」），这里必须补齐，
  // 否则提交的持仓会缺键，被 portfolioPayloadSchema 拒绝而静默保存失败。
  const fillHoldingKeys = (values: Partial<Holdings>): Holdings => Object.fromEntries(
    (Object.keys(EMPTY_HOLDINGS) as (keyof Holdings)[]).map((key) => [key, values[key] ?? 0]),
  ) as Holdings;
  const draftFlows = fillHoldingKeys(Object.fromEntries(HOLDING_ACCOUNTS.map((asset) => [
    asset.key,
    parsedPlatformDraft[asset.key].reduce((sum, row) => sum + row.netFlow, 0),
  ])));
  const draftEarnings = fillHoldingKeys(Object.fromEntries(HOLDING_ACCOUNTS.map((asset) => [
    asset.key,
    parsedPlatformDraft[asset.key].reduce((sum, row) => sum + row.earnings, 0),
  ])));
  const draftPlatformBreakdown: RegistrationPlatformBreakdown = {};
  HOLDING_ACCOUNTS.forEach((asset) => {
    const rows = parsedPlatformDraft[asset.key].filter((row) => row.netFlow !== 0 || row.earnings !== 0);
    if (rows.length) draftPlatformBreakdown[asset.key] = rows;
  });
  const editingRecord = editingRecordDate
    ? performanceRecords.find((record) => record.date === editingRecordDate)
    : undefined;
  const editingEntry = editingEntryId
    ? registrationEntries.find((entry) => entry.id === editingEntryId)
    : undefined;
  const editingEntryRecord = editingEntry
    ? performanceRecords.find((record) => record.date === editingEntry.date)
    : undefined;
  const entryFlowDeltas = editingEntry ? subtractAssetBreakdowns(draftFlows, editingEntry.assetFlows) : draftFlows;
  const entryEarningsDeltas = editingEntry ? subtractAssetBreakdowns(draftEarnings, editingEntry.assetEarnings) : draftEarnings;
  const nextHoldings = calculateNextHoldings(holdings, entryFlowDeltas, entryEarningsDeltas);
  const existingDraftRecord = !editingRecord && !editingEntry
    ? performanceRecords.find((record) => record.date === recordDraft.date)
    : undefined;
  const registrationBaseTotal = existingDraftRecord?.totalValue ?? legacyPortfolioTotal;
  const registrationTotals = editingEntry
    ? {
        totalValue: (editingEntryRecord?.totalValue ?? editingEntry.totalValue) + sumAssetBreakdown(entryFlowDeltas) + sumAssetBreakdown(entryEarningsDeltas),
        netFlow: (editingEntryRecord?.netFlow ?? editingEntry.netFlow) + sumAssetBreakdown(entryFlowDeltas),
      }
    : calculateRegistrationTotals(registrationBaseTotal, draftFlows, draftEarnings, editingRecord);
  const previewTotal = registrationTotals.totalValue;
  const draftFlowTotal = sumAssetBreakdown(draftFlows);
  const draftEarningsTotal = sumAssetBreakdown(draftEarnings);
  const updatePlatformRow = (assetKey: HoldingKey, rowId: string, field: "platform" | "netFlow" | "earnings", value: string) => {
    setRegistrationError("");
    setPlatformDraft((current) => ({
      ...current,
      [assetKey]: current[assetKey].map((row) => row.id === rowId ? { ...row, [field]: value } : row),
    }));
  };
  const addPlatformRow = (assetKey: HoldingKey) => {
    setRegistrationError("");
    setPlatformDraft((current) => ({ ...current, [assetKey]: [...current[assetKey], createPlatformRow()] }));
  };
  const removePlatformRow = (assetKey: HoldingKey, rowId: string) => {
    setRegistrationError("");
    setPlatformDraft((current) => ({
      ...current,
      [assetKey]: current[assetKey].length === 1
        ? [createPlatformRow()]
        : current[assetKey].filter((row) => row.id !== rowId),
    }));
  };

  const openHoldings = () => {
    setPlatformDraft(createEmptyPlatformDraft());
    setEditingRecordDate(null);
    setEditingEntryId(null);
    setRecordDraft({ date: shanghaiDate(), note: "" });
    setRegistrationError("");
    dialogRef.current?.showModal();
  };
  const saveRegistration = () => {
    const amountsValid = [...Object.values(draftFlows), ...Object.values(draftEarnings)].every(Number.isFinite);
    const missingPlatform = Object.values(draftPlatformBreakdown).some((rows) => rows?.some((row) => !row.platform));
    if (missingPlatform) {
      setRegistrationError("请为已填写金额的平台行补充平台名称；全为0的空行不会保存。");
      return;
    }
    if (!recordDraft.date || !amountsValid || !Number.isFinite(previewTotal) || previewTotal < 0) {
      setRegistrationError("请填写有效金额，并确保登记后的账户总市值不小于0。空项按0计算。");
      return;
    }
    if (!editingRecord && Object.values(nextHoldings).some((value) => value < 0)) {
      setRegistrationError("赎回与亏损之和不能超过对应资产当前市值，请检查负数金额。");
      return;
    }
    dialogRef.current?.close();
    confirmationDialogRef.current?.showModal();
  };
  const returnToRegistration = () => {
    confirmationDialogRef.current?.close();
    dialogRef.current?.showModal();
  };
  const confirmRegistration = () => {
    const savedAt = new Date().toISOString();
    if (editingEntry) {
      const corrected = reviseRegistrationEntry(editingEntry, {
        date: recordDraft.date,
        assetFlows: draftFlows,
        assetEarnings: draftEarnings,
        platformBreakdown: draftPlatformBreakdown,
        note: recordDraft.note.trim().slice(0, 60),
      }, savedAt);
      setRegistrationEntries((current) => applyRegistrationEntryCorrectionToEntries(current, editingEntry, corrected));
      setHoldings(nextHoldings);
      setPerformanceRecords((current) => applyRegistrationEntryCorrection(current, editingEntry, corrected));
      confirmationDialogRef.current?.close();
      return;
    }

    const draft: DailyPerformanceRecord = {
      date: recordDraft.date,
      totalValue: previewTotal,
      netFlow: registrationTotals.netFlow,
      assetFlows: draftFlows,
      assetEarnings: draftEarnings,
      platformBreakdown: draftPlatformBreakdown,
      note: recordDraft.note.trim().slice(0, 60),
    };
    const record = editingRecord ? draft : mergeRegistrationRecord(draft, existingDraftRecord);
    if (!editingRecord) setHoldings(nextHoldings);
    setPerformanceRecords((current) => [...current.filter((item) => item.date !== draft.date), record].sort((a, b) => a.date.localeCompare(b.date)));
    if (!editingRecord) {
      const entry: RegistrationEntry = {
        id: crypto.randomUUID(),
        createdAt: savedAt,
        date: draft.date,
        totalValue: record.totalValue,
        netFlow: draft.netFlow,
        assetFlows: draftFlows,
        assetEarnings: draftEarnings,
        platformBreakdown: draftPlatformBreakdown,
        note: draft.note ?? "",
      };
      setRegistrationEntries((current) => [...current, entry]);
    }
    confirmationDialogRef.current?.close();
  };
  const editRegistrationEntry = (entry: RegistrationEntry) => {
    setEditingRecordDate(null);
    setEditingEntryId(entry.id);
    setPlatformDraft(createPlatformDraft(entry.assetFlows, entry.assetEarnings, entry.platformBreakdown, true));
    setRecordDraft({ date: entry.date, note: entry.note });
    setRegistrationError("");
    dialogRef.current?.showModal();
  };
  const editPerformanceRecord = (record: DailyPerformanceRecord) => {
    setEditingEntryId(null);
    setEditingRecordDate(record.date);
    setPlatformDraft(createPlatformDraft(record.assetFlows, record.assetEarnings, record.platformBreakdown, true));
    setRecordDraft({ date: record.date, note: record.note ?? "" });
    setRegistrationError("");
    dialogRef.current?.showModal();
  };
  const deletePerformanceRecord = (date: string) => {
    if (!window.confirm(`确定删除 ${date} 的收益记录？后续累计收益会自动重算。`)) return;
    setPerformanceRecords((current) => current.filter((record) => record.date !== date));
  };
  const toggleRiskPause = (key: AssetKey) => setRiskPauses((current) => ({ ...current, [key]: !current[key] }));
  const refresh = async () => {
    setRefreshing(true);
    setRefreshError(null);
    try {
      const results = await Promise.allSettled([
        utils.market.snapshot.fetch({ force: true }).then((fresh) => utils.market.snapshot.setData({ force: false }, fresh)),
        utils.intelligence.snapshot.fetch({ force: true }).then((fresh) => utils.intelligence.snapshot.setData({ force: false }, fresh)),
      ]);
      const failures = results.flatMap((result, index) => result.status === "rejected"
        ? [`${index === 0 ? "行情" : "新闻与AI"}刷新失败：${result.reason instanceof Error ? result.reason.message : "请求异常"}`]
        : []);
      if (failures.length) setRefreshError(failures.join("；"));
    } finally { setRefreshing(false); }
  };
  const exportSnapshot = () => {
    if (!data) return;
    const payload = { market: data, intelligence, portfolio: { holdings, target: ALLOCATION.map(({ key, target }) => ({ key, target })), surplus, contributions, actualContributions, valuationAdjustments, riskPauses, overweightPauses, cashReserved, extraInvestment, techFundPlan: TECH_FUND_PLAN }, performance: { records: performanceRecords, summary: performance, registrationEntries }, returnModel: { target: RETURN_TARGET, assumptions: RETURN_SCENARIOS, results: SCENARIO_RETURNS, note: "规划假设，非收益预测；未扣除全部费用和税费" } };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `多资产定投快照-${data.fetchedAt.slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="terminal-shell">
      <header className="topbar">
        <div className="brand"><span className="brand-mark" aria-hidden="true"><Activity size={18} /></span><div><strong>多资产定投监控台</strong><span>ALLOCATION · REBALANCE · EXECUTION</span></div></div>
        <div className="top-actions">
          {!isAuthenticated ? <Link className="sync-button offline" to="/login" title="登录后同步桌面端和手机端数据"><CloudUpload size={15} /><span>{syncLabel}</span></Link> : <>
            <button type="button" className={`sync-button ${syncStatus}`} onClick={syncStatus === "error" ? retrySync : undefined} title={`${user?.name ?? "当前账户"} · 云端版本 ${syncVersionHash || "未同步"} · ${syncUpdatedAt ? `更新于 ${timeFormat.format(syncUpdatedAt)}` : "等待首次同步"}`}>
              {syncStatus === "error" || syncStatus === "conflict" ? <CloudOff size={15} /> : <Cloud size={15} className={syncStatus === "saving" ? "pulse-icon" : ""} />}<span>{syncLabel}</span>{syncVersionHash && <small className="sync-revision">{syncVersionHash}</small>}
            </button>
            <button type="button" className="icon-button logout-button" onClick={logout} disabled={authLoading} aria-label="退出同步账户" title="退出同步账户"><LogOut size={16} /></button>
          </>}
          {data?.stale && <span className="live-state warning"><WifiOff size={14} />{executionDataStale ? "核心数据快照" : "部分参考数据快照"}</span>}
          <button className="holdings-button" onClick={openHoldings}><PencilLine size={15} />统一登记</button>
          <button className="icon-button" onClick={refresh} disabled={refreshing || isLoading} aria-label="刷新行情与新闻" title="刷新行情与新闻"><RefreshCw size={17} className={refreshing ? "spinning" : ""} /></button>
        </div>
      </header>

      {isError && <div className="error-banner" role="alert"><AlertTriangle size={18} /><span>{error.message}</span><button onClick={() => refetch()}>重新连接</button></div>}
      {refreshError && <div className="error-banner" role="alert"><AlertTriangle size={18} /><span>{refreshError}</span><button onClick={refresh}>分别重试</button></div>}
      {syncStatus === "error" && <div className="error-banner" role="alert"><CloudOff size={18} /><span>云端暂时无法连接。本机修改仍保留，恢复网络后可继续同步。</span><button onClick={retrySync}>重试同步</button></div>}
      {syncStatus === "conflict" && <section className="sync-conflict" role="alert"><AlertTriangle size={20} /><div><strong>本机与云端存在不同修改</strong><p>本机基于云端 {syncVersionHash || "未同步版本"}；{syncConflict ? `云端已是 ${syncConflictVersionHash}，更新于 ${timeFormat.format(syncConflict.updatedAt)}。` : "云端状态已经变化。"}仅在不同内容需要合并时提示；请选择要保留的版本，未选择前不会自动覆盖。</p></div><div className="sync-conflict-actions"><button type="button" onClick={chooseCloud} disabled={!syncConflict}>使用云端版本{syncConflictVersionHash ? ` ${syncConflictVersionHash}` : ""}</button><button type="button" onClick={chooseLocal}>保留本机并保存为新版本</button></div></section>}

      <main className="dashboard-grid">
        <section className="center-stage">
          <div className="stage-heading"><h1>{{ today: "今日执行", assistant: "AI交易助手", allocation: "资产配置", performance: "收益跟踪", chart: "走势看盘", paper: "量化模拟盘", method: "设置与说明" }[tab]}</h1>{tab === "paper" ? <div className="paper-mode-badge"><FlaskConical size={16} /><span>每模型每日475元虚拟投入 · 与真实定投隔离</span></div> : <div className="portfolio-summary"><button className="portfolio-total" onClick={openHoldings}><span>持仓市值</span><strong>{hasHoldings ? money(portfolioTotal) : "未登记"}</strong></button><div><span>累计收益</span><strong className={performance.cumulativeProfit >= 0 ? "positive" : "negative"}>{performance.points.length ? signedMoney(performance.cumulativeProfit) : "—"}</strong></div></div>}</div>

          <div className="stage-tabs" role="tablist" aria-label="看板视图">
            <button role="tab" aria-selected={tab === "today"} className={tab === "today" ? "active" : ""} onClick={() => setTab("today")}>今日执行</button>
            <button role="tab" aria-selected={tab === "assistant"} className={tab === "assistant" ? "active" : ""} onClick={() => setTab("assistant")}>AI助手</button>
            <button role="tab" aria-selected={tab === "allocation"} className={tab === "allocation" ? "active" : ""} onClick={() => setTab("allocation")}>资产配置</button>
            <button role="tab" aria-selected={tab === "performance"} className={tab === "performance" ? "active" : ""} onClick={() => setTab("performance")}>收益跟踪</button>
            <button role="tab" aria-selected={tab === "chart"} className={tab === "chart" ? "active" : ""} onClick={() => setTab("chart")}>走势看盘</button>
            <button role="tab" aria-selected={tab === "paper"} className={tab === "paper" ? "active" : ""} onClick={() => setTab("paper")}>模拟盘</button>
            <button role="tab" aria-selected={tab === "method"} className={tab === "method" ? "active" : ""} onClick={() => setTab("method")}>设置与说明</button>
          </div>

          {tab === "today" && <div className="today-panel" role="tabpanel">
            <section className={`execution-banner ${isWeekend || executionDataStale ? "wait" : "go"}`}>
              <div><span>本月计划 · {isWeekend ? "下一工作日预案" : "今日执行判断"}</span><h2>{executionTitle}</h2><p>{executionBrief}</p></div>
              <div className="execution-total"><span>{isWeekend ? "下一交易日拟投入" : "本期拟投入"}</span><strong>{data ? money(actualTotal) : "—"}</strong><small>{data ? `本月净出入 ${signedMoney(monthNetFlowTotal)} · 现金保留 ${money(cashReserved)}` : "等待行情"}{extraInvestment > 0 ? ` · 追加 ${money(extraInvestment)}` : ""}</small></div>
              <details className="execution-detail"><summary>执行说明与资金明细</summary><div><p>{executionDescription}</p><span>每月可投 {money(surplus)}</span><span>本月剩余预算 {money(remainingBudget)}</span><span>现金保留 {money(cashReserved)}</span>{extraInvestment > 0 && <span>估值／回撤追加 {money(extraInvestment)}</span>}</div></details>
            </section>
            <div className="today-assets">{ALLOCATION.map((asset) => {
              const quote = asset.key === "tech" ? undefined : dashboardQuotes?.quotes[asset.key];
              const quoteStale = Boolean(quote && (quote.stale || dashboardQuotesIsError));
              const quoteDirection = quote ? quote.changePercent > 0 ? "positive" : quote.changePercent < 0 ? "negative" : "" : "";
              const quoteDisplayLabel = quote && (asset.key === "bond" || asset.key === "gold") ? quote.label.replace(/ETF.*/, "ETF") : quote?.label;
              const adjustmentLabel = asset.key === "nasdaq" ? `${premium.toFixed(2)}%静态溢价 · ${nasdaqMultiplier}倍` : asset.key === "csi300" || asset.key === "tech" ? `${valuationAdjustments[asset.key].level} · ${valuationAdjustments[asset.key].multiplier}倍` : riskPauses[asset.key] ? "手动暂缓" : "按配置执行";
              return <details className="today-asset-card" key={asset.key}>
                <summary>
                  <span className="today-asset-name"><i style={{ background: asset.series }} />{asset.name}</span>
                  <span className="today-amount-label">拟投入</span>
                  <strong>{data ? money(actualContributions[asset.key]) : "—"}</strong>
                  <span className="today-quote-primary">当日 <b className={quoteDirection}>{quote ? percent(quote.changePercent) : "—"}</b></span>
                  <small className="today-current-holding">市值 {hasHoldings ? money(assetHolding(effectiveHoldings, asset.key)) : "未登记"}</small>
                </summary>
                <div className="today-asset-detail">
                  <small
                    className={`today-quote-time ${quoteStale ? "warning-text" : ""}`}
                    title={quote ? `${quote.label}｜${quote.source}｜行情时间 ${quote.quoteTime}${quoteStale ? "｜最近一次成功行情" : ""}` : undefined}
                  >
                    {asset.key === "tech" ? "主动基金按日披露净值" : quote ? `${quoteStale ? "最近成功" : quoteDisplayLabel} · ${dashboardQuoteTime(quote.quoteTime)}` : dashboardQuotesIsError ? "实时行情暂不可用" : "等待实时行情"}
                  </small>
                  <small>本月净出入 {signedMoney(monthNetFlows[asset.key])}</small>
                  <small>{adjustmentLabel}</small>
                </div>
              </details>;
            })}</div>
            <details className="ai-panel research-panel secondary-disclosure">
              <summary className="ai-heading"><div><BrainCircuit size={18} /><span>AI与实时新闻</span></div><small>{intelligence?.ai.status === "ok" ? `分析于 ${timeFormat.format(new Date(intelligence.ai.analyzedAt))}` : intelligence?.ai.status === "pending" ? "后台分析中" : "金融模型独立运行"}</small></summary>
              {intelligenceLoading ? <div className="ai-loading"><Activity size={20} /><span>正在连接实时新闻服务…</span></div> : intelligenceIsError ? <div className="ai-unavailable" role="alert"><AlertTriangle size={20} /><div><strong>实时情报请求失败</strong><p>{intelligenceError.message}</p><small>行情、估值和定投规则独立运行。</small><button className="text-button" onClick={() => refetchIntelligence()}>重新连接新闻与AI</button></div></div> : intelligence?.ai.status === "pending" ? <div className="ai-loading"><Activity size={20} /><div><span>{intelligence.ai.message}</span><small>新闻已经可以使用，无需重复点击刷新。</small></div></div> : intelligence?.ai.status === "ok" ? <>
                <div className="ai-summary"><span className={`ai-bias ${intelligence.ai.marketBias}`}>{aiViewLabels[intelligence.ai.marketBias]}</span><div><strong>{intelligence.ai.summary}</strong><p>{intelligence.ai.outlook}</p></div></div>
                <div className="ai-asset-views">{intelligence.ai.assetViews.map((view) => <div key={view.key}><span>{ALLOCATION.find((asset) => asset.key === view.key)?.name}</span><strong className={view.view === "supportive" ? "positive" : view.view === "cautious" ? "warning-text" : ""}>{aiViewLabels[view.view]}</strong><p>{view.reason}</p></div>)}</div>
                <div className="ai-risks"><strong>主要风险与反例</strong><ul>{intelligence.ai.risks.map((risk, index) => <li key={index}>{risk}</li>)}</ul></div>
                <p className="ai-disclaimer">AI仅依据下列新闻和行情作条件性研究，置信度：{intelligence.ai.confidence === "high" ? "较高" : intelligence.ai.confidence === "medium" ? "中等" : "较低"}。不是确定性预测，不直接生成买卖金额。</p>
              </> : <div className="ai-unavailable"><AlertTriangle size={20} /><div><strong>AI分析暂不可用</strong><p>{intelligence?.ai.message ?? "实时情报暂未返回，请重新连接"}</p><small>行情、估值和定投规则独立运行。</small><button className="text-button" onClick={() => refetchIntelligence()}>重新获取状态</button></div></div>}
            <section className="news-panel research-news" aria-label="实时新闻">
              <div className="news-heading"><div><span>实时新闻</span></div><small>{intelligence ? `更新于 ${timeFormat.format(new Date(intelligence.fetchedAt))}` : intelligenceIsError ? "连接失败" : "连接中"}</small></div>
              <div className="news-toolbar"><div className="news-filters">{(["all", "csi300", "nasdaq", "tech"] as const).map((topic) => <button className={newsTopic === topic ? "active" : ""} key={topic} onClick={() => setNewsTopic(topic)}>{topic === "all" ? "全部" : topicLabels[topic]}</button>)}</div></div>
              <div className="news-list">{filteredNews.map((item) => <a href={item.url} target="_blank" rel="noreferrer" key={item.id}><span className="news-topic">{topicLabels[item.topic]}</span><div><strong>{item.title}</strong><p>{item.summary}</p><small>{item.source} · {timeFormat.format(new Date(item.publishedAt))}</small></div><ExternalLink size={14} /></a>)}</div>
              {!intelligenceLoading && !filteredNews.length && <p className="panel-note">{intelligenceIsError ? `新闻请求失败：${intelligenceError.message}` : intelligence?.stale ? "新闻源暂时不可用，请稍后重试；不会用静态内容替代实时新闻。" : "该分类暂无近三日新闻。"}</p>}
              <div className="news-source-status">{intelligence?.newsStatus.map((source) => <span key={source.topic} className={source.status === "error" ? "negative" : ""}>{source.topic}：{source.detail}</span>)}</div>
            </section>
            </details>
          </div>}

          {tab === "assistant" && <div className="assistant-panel" role="tabpanel">
            <div className="assistant-command">
              <div><span className="section-label">AI DECISION SUPPORT / 20 TRADING DAYS</span><h2>概率预测，不是收益承诺</h2><p>真实历史相似路径模型＋AI新闻复核 · 仅研究当前组合资产，不自动下单。</p></div>
              <button type="button" className="secondary-action" disabled={assistantRefresh.isPending} onClick={() => assistantRefresh.mutate()}><RefreshCw size={15} className={assistantRefresh.isPending ? "spinning" : ""} />{assistantRefresh.isPending ? "正在复核" : "更新研究"}</button>
            </div>
            {assistantQuery.isLoading && <div className="assistant-loading"><BrainCircuit size={24} /><strong>正在计算五类资产的真实历史样本</strong><p>随后由AI结合实时新闻进行结构化复核；不会重复发起计费请求。</p></div>}
            {assistantQuery.isError && <div className="assistant-loading assistant-error"><AlertTriangle size={24} /><strong>交易研究暂时不可用</strong><p>{assistantQuery.error.message}</p><button type="button" className="text-button" onClick={() => assistantQuery.refetch()}>重新连接</button></div>}
            {assistantData && <>
              <section className="assistant-summary">
                <div><span>市场复核 / {timeFormat.format(new Date(assistantData.fetchedAt))}</span><h3>{assistantData.ai.status === "ok" ? assistantData.ai.marketSummary : "量化预测已生成，AI复核暂不可用"}</h3></div>
                <span className={`assistant-stance ${assistantData.ai.status === "ok" ? assistantData.ai.overallStance : "neutral"}`}>{assistantData.ai.status === "ok" ? { supportive: "环境偏支持", neutral: "环境中性", cautious: "环境偏谨慎" }[assistantData.ai.overallStance] : "量化独立运行"}</span>
              </section>
              {assistantRefresh.isError && <p className="registration-error" role="alert">更新失败：{assistantRefresh.error.message}。当前仍展示上次研究。</p>}
              <div className="assistant-workbench">
                <div className="assistant-asset-list" role="tablist" aria-label="选择预测资产">
                  {assistantData.assets.map((asset) => <button type="button" role="tab" aria-selected={selectedAssistantAsset?.key === asset.key} className={selectedAssistantAsset?.key === asset.key ? "active" : ""} key={asset.key} onClick={() => setAssistantAsset(asset.key)}>
                    <span>{asset.name}</span>
                    {asset.status === "ok" ? <><strong>{ASSISTANT_ACTION_LABELS[asset.action]}</strong><small>上涨概率 {modelPercent(asset.probabilityUp, false)}</small></> : <><strong>数据不足</strong><small>不生成预测</small></>}
                  </button>)}
                </div>
                {selectedAssistantAsset?.status === "ok" ? <section className="assistant-forecast" aria-label={`${selectedAssistantAsset.name}量化预测`}>
                  <div className="assistant-forecast-heading"><div><span>{selectedAssistantAsset.proxy}</span><h3>{selectedAssistantAsset.name} · 20交易日</h3><small>截至 {selectedAssistantAsset.asOf} · {selectedAssistantAsset.source}</small></div><strong className={`assistant-action ${selectedAssistantAsset.action}`}>{ASSISTANT_ACTION_LABELS[selectedAssistantAsset.action]}</strong></div>
                  <div className="assistant-position-note">当前仓位 {selectedAssistantWeight === null ? "未登记" : `${selectedAssistantWeight.toFixed(1)}%`} · 目标 {selectedAssistantTarget}% · 模型信号不直接等于个人买卖指令</div>
                  <div className="assistant-metrics">
                    <div><span>上涨概率</span><strong>{modelPercent(selectedAssistantAsset.probabilityUp, false)}</strong><small>{selectedAssistantAsset.sampleSize}个加权相似样本</small></div>
                    <div><span>历史中位收益</span><strong className={selectedAssistantAsset.medianReturn >= 0 ? "positive" : "negative"}>{modelPercent(selectedAssistantAsset.medianReturn)}</strong><small>不是目标收益</small></div>
                    <div><span>60%历史区间</span><strong>{modelPercent(selectedAssistantAsset.lowerReturn)} ～ {modelPercent(selectedAssistantAsset.upperReturn)}</strong><small>20%／80%分位</small></div>
                  </div>
                  <div className="assistant-probability"><div><span>下跌／不涨</span><span>上涨</span></div><div className="assistant-probability-track"><i style={{ width: `${selectedAssistantAsset.probabilityUp * 100}%` }} /><b /></div></div>
                  <div className="assistant-evidence-grid">
                    <div><span>滚动方向命中率</span><strong>{selectedAssistantAsset.hitRate === null ? "样本不足" : modelPercent(selectedAssistantAsset.hitRate, false)}</strong><small>{selectedAssistantAsset.hitRateSamples}个历史评价点 · 不代表未来准确率</small></div>
                    <div><span>20日动量</span><strong>{modelPercent(selectedAssistantAsset.momentum20)}</strong><small>60日 {modelPercent(selectedAssistantAsset.momentum60)}</small></div>
                    <div><span>年化波动</span><strong>{modelPercent(selectedAssistantAsset.annualizedVolatility, false)}</strong><small>近一年高点回撤 {modelPercent(selectedAssistantAsset.drawdown, false)}</small></div>
                  </div>
                  <p className="assistant-method-note">模型寻找动量、波动和均线位置相似的历史状态，统计其后20个交易日的真实结果；区间是历史样本分布，不是未来价格通道。</p>
                </section> : selectedAssistantAsset ? <section className="assistant-forecast assistant-unavailable"><AlertTriangle size={22} /><h3>{selectedAssistantAsset.name}暂未生成预测</h3><p>{selectedAssistantAsset.message}</p></section> : null}
                <aside className="assistant-review">
                  <span className="section-label">AI REVIEW / 条件性复核</span>
                  {assistantData.ai.status === "unavailable" ? <div className="assistant-ai-fallback"><AlertTriangle size={20} /><strong>AI复核暂不可用</strong><p>{assistantData.ai.message}</p><small>左侧量化预测由真实历史独立计算，不受AI故障影响。</small></div> : selectedAssistantReview ? <>
                    <div className="assistant-review-heading"><strong>{ASSISTANT_ACTION_LABELS[selectedAssistantReview.action]}</strong><span>AI置信度{ASSISTANT_CONFIDENCE_LABELS[selectedAssistantReview.confidence]}</span></div>
                    <h3>{selectedAssistantReview.thesis}</h3>
                    <div className="assistant-risk"><span>主要反例</span><p>{selectedAssistantReview.risk}</p></div>
                    <div className="assistant-news"><span>实际参考新闻</span>{assistantData.news.filter((item) => selectedAssistantReview.newsIds.includes(item.id)).map((item) => <a href={item.url} target="_blank" rel="noreferrer" key={item.id}><strong>{item.title}</strong><small>{item.source} · {timeFormat.format(new Date(item.publishedAt))}</small><ExternalLink size={13} /></a>)}{!selectedAssistantReview.newsIds.length && <p>本观点仅复核量化与估值，未引用具体新闻。</p>}</div>
                  </> : <div className="assistant-ai-fallback"><strong>AI未单独复核该资产</strong><p>请以量化结果和原始新闻为准，不补造缺失观点。</p></div>}
                  {assistantData.ai.status === "ok" && <div className="assistant-global-risk"><span>组合风险</span><ul>{assistantData.ai.risks.map((risk) => <li key={risk}>{risk}</li>)}</ul><small>{assistantData.ai.nextReview}</small></div>}
                </aside>
              </div>
              <details className="secondary-disclosure assistant-methodology"><summary>模型如何训练与回测</summary><div><p>每类资产使用真实日线或基金净值，提取20日、60日动量、20日波动率以及20日、60日均线偏离。历史相似路径模型以距离加权选取相似样本，计算后续20交易日上涨概率和收益分位。</p><p>滚动回测只使用评价时点已经结束的历史标签，避免直接读取未来数据；但样本区间、市场制度和基金风格变化仍可能使模型失效。其他科技以007343为代理，债基和黄金分别以511010、518880为代理，不等同于你的全部实际持仓。</p></div></details>
              <p className="assistant-disclaimer">{assistantData.disclaimer} AI研究10分钟内复用，避免重复计费。</p>
            </>}
          </div>}

          {tab === "allocation" && <div className="allocation-panel" role="tabpanel">
            <div className="panel-heading"><div><strong>目标配置与当前偏离</strong><span>{hasHoldings ? "按录入市值计算" : "当前展示目标模型"}</span></div><button className="text-button" onClick={openHoldings}>{hasHoldings ? "登记变动" : "统一登记"}</button></div>
            <div className="allocation-head"><span>资产／当前市值</span><span>实际／目标</span><span>偏离</span><span>本期基础分配</span></div>
            {ALLOCATION.map((asset) => {
              const currentWeight = hasHoldings ? assetHolding(effectiveHoldings, asset.key) / portfolioTotal * 100 : 0;
              const drift = currentWeight - asset.target;
              const displayWeight = hasHoldings ? currentWeight : asset.target;
              return <div className="allocation-row" key={asset.key}>
                <div className="allocation-name"><span className="series-dot" style={{ background: asset.series }} /><div><strong>{asset.name}</strong><span className="allocation-current-value">{hasHoldings ? money(assetHolding(effectiveHoldings, asset.key)) : "未登记"}</span><span>{asset.role}</span></div></div>
                <div className="allocation-weight"><div><strong>{displayWeight.toFixed(1)}%</strong><span>目标 {asset.target}%</span></div><div className="weight-track"><span style={{ width: `${Math.min(100, displayWeight)}%`, background: asset.series }} /></div></div>
                <div className={`drift ${hasHoldings && drift < -5 ? "positive" : hasHoldings && drift > 5 ? "negative" : ""}`}>{hasHoldings ? `${drift >= 0 ? "+" : ""}${drift.toFixed(1)} pct` : "—"}<small>{!hasHoldings ? "目标模型" : drift < -5 ? "优先补足" : drift > 5 ? "暂停新增" : "维持"}</small></div>
                <strong className="contribution-value">{money(contributions[asset.key])}</strong>
              </div>;
            })}
            <div className="allocation-row cash-allocation-row">
              <div className="allocation-name"><span className="series-dot" style={{ background: "var(--series-8)" }} /><div><strong>现金</strong><span className="allocation-current-value">{money(effectiveHoldings.cash)}</span><span>仅登记和统计 · 不设目标比例</span></div></div>
              <div className="allocation-weight"><div><strong>{`${(portfolioTotal > 0 ? effectiveHoldings.cash / portfolioTotal * 100 : 0).toFixed(1)}%`}</strong><span>无目标</span></div><span>计入总市值与收益跟踪</span></div>
              <div className="drift">—<small>不参与偏离</small></div>
              <strong className="contribution-value">—</strong>
            </div>
            <div className="allocation-summary"><div><span>本月基础资金</span><strong>{money(surplus)}</strong></div><div><span>预计实际投入</span><strong>{money(actualTotal)}</strong></div><div><span>{extraInvestment > 0 ? "估值／回撤追加" : "本月暂缓保留"}</span><strong className={cashReserved > 0 || extraInvestment > 0 ? "negative" : ""}>{money(extraInvestment > 0 ? extraInvestment : cashReserved)}</strong></div></div>
            <FundAllocationPanel isAuthenticated={isAuthenticated} />
            <details className="secondary-disclosure allocation-tools">
              <summary><span>本月资金与溢价设置</span><small>可投 {money(surplus)} · 纳指溢价 {premium.toFixed(2)}%</small></summary>
              <div className="settings-grid">
                <label><span>每月可长期投资结余</span><div className="money-input"><span>¥</span><input aria-label="每月可长期投资结余" id="surplus" type="number" min="0" step="0.01" inputMode="decimal" value={surplus} onChange={(event) => setSurplus(Math.max(0, Number(event.target.value)))} /></div></label>
                <label><span>{selected?.code ?? "纳指"}静态溢价</span><div className="money-input"><input id="premium" aria-label="当前静态溢价百分比" type="number" step="0.1" value={premiumOverride === null ? Number(premium.toFixed(2)) : premiumOverride} onChange={(event) => setPremiumOverride(event.target.value)} /><span>%</span></div></label>
                <div className="settings-status"><span>QQQ 当前回撤</span><strong>{drawdown.toFixed(2)}%</strong><button className="text-button" onClick={() => setPremiumOverride(null)} disabled={premiumOverride === null}>恢复实时溢价</button></div>
              </div>
            </details>
            <details className="secondary-disclosure">
              <summary><span>估值与科技基金方案</span><small>沪深300 {valuationAdjustments.csi300.multiplier}倍 · 科技 {valuationAdjustments.tech.multiplier}倍</small></summary>
              <div className="disclosure-body">
            <section className="valuation-panel" aria-label="估值智能定投调节">
              <div className="valuation-heading"><div><span>估值调节 / VALUATION-AWARE DCA</span><strong>高估少投，不猜顶部；低估增投，设置上限</strong></div><small>先低配再估值</small></div>
              <div className="valuation-grid">{(["csi300", "tech"] as const).map((key) => {
                const valuation = data?.valuations?.[key];
                const adjustment = valuationAdjustments[key];
                return <div className="valuation-card" key={key}><div><span>{key === "csi300" ? "沪深300" : "其他科技 · 科创50代理"}</span><strong className={adjustment.multiplier > 1 ? "positive" : adjustment.multiplier < 1 ? "warning-text" : ""}>{adjustment.level} · {adjustment.multiplier.toFixed(2)}倍</strong></div><p>{adjustment.reason}</p><div className="valuation-execution"><span>基础 {money(contributions[key])}</span><strong>实际 {money(actualContributions[key])}</strong></div><small>{valuation ? `${valuation.date} · ${valuation.sampleSize}个样本${key === "tech" ? ` · ${data?.valuations?.tech.proxy}` : data?.valuations?.csi300.bondYield == null ? " · 国债收益率暂缺，仅使用PE分位" : ` · 10年国债${data?.valuations?.csi300.bondYield?.toFixed(2)}%`}` : "等待官方估值数据"}</small></div>;
              })}</div>
              <p>PE分位≤10%／10%—20%为增投区，20%—75%为正常区，75%—90%为减投区，≥90%为高位少投区。沪深300结合股债收益差修正，最高1.5倍；科技最高1.25倍。估值数据缺失时维持基础金额，不自动加仓。</p>
            </section>
            <section className="tech-fund-plan" aria-label="其他科技主动基金方案">
              <div className="tech-fund-heading"><div><span>其他科技 · 主动基金方案</span><strong>只选一只，避免重复持仓</strong></div><div><span>本月基础分配</span><strong>{money(contributions.tech)}</strong></div></div>
              <div className="tech-fund-options">
                <div><span>主选</span><strong>{TECH_FUND_PLAN.primary.name}</strong><small>{TECH_FUND_PLAN.primary.code} · {TECH_FUND_PLAN.primary.manager}</small></div>
                <div><span>备选</span><strong>{TECH_FUND_PLAN.alternate.name}</strong><small>{TECH_FUND_PLAN.alternate.code} · {TECH_FUND_PLAN.alternate.manager}</small></div>
              </div>
              <p>默认只投主选，不与备选同时买入。月投1万元且无持仓时，基础定投为{money(10000 * TARGET.tech / 100)}；实际金额随持仓偏离动态调整。基础金额按目标仓位与低配缺口计算，再按科创50估值代理调节，不一次性补齐仓位。</p>
              <p>每半年复核基金经理、规模和持仓集中度；经理变更或风格明显漂移时，暂停新增并重新评估。</p>
              <small>静态研究卡：{TECH_FUND_PLAN.reviewedAt}复核，持仓与规模依据{TECH_FUND_PLAN.holdingsBasis}；不自动更新该基金净值、经理或持仓状态。</small>
            </section>
              </div>
            </details>
            <details className="secondary-disclosure">
              <summary><span>暂缓与恢复</span><small>{Object.values(riskPauses).filter(Boolean).length} 项手动暂缓</small></summary>
            <section className="pause-control-panel" aria-label="全资产暂缓与恢复">
              <div className="pause-control-heading"><div><span>暂缓与恢复 / PAUSE CONTROL</span><strong>超配自动暂停，风险事件手动暂缓</strong></div><small>{isAuthenticated ? "状态随账户云端同步" : "登录后跨设备同步"}</small></div>
              {ALLOCATION.map((asset) => {
                const manual = riskPauses[asset.key];
                const overweight = overweightPauses[asset.key];
                const premiumPaused = asset.key === "nasdaq" && contributions.nasdaq > 0 && premium > 5;
                const status = [overweight ? "超配暂停" : "", manual ? "手动暂缓" : "", premiumPaused ? "溢价暂缓" : ""].filter(Boolean).join("＋") || "正常新增";
                return <div className={`pause-control-row ${manual || overweight || premiumPaused ? "paused" : ""}`} key={asset.key}>
                  <span><i style={{ background: asset.series }} />{asset.name}<small>{RISK_EVENTS[asset.key]}</small></span>
                  <strong>{status}</strong>
                  <button type="button" aria-pressed={manual} onClick={() => toggleRiskPause(asset.key)}>{manual ? "复核后恢复" : "风险暂缓"}</button>
                </div>;
              })}
              <p>实际比例高于目标5个百分点时，本期基础分配自动降为0。暂缓资金保留现金，不挪去追涨；超配或溢价解除后恢复，风险事件须先复核。恢复时分2—3个月投入暂缓资金，不一次性补投。</p>
            </section>
            </details>
          </div>}

          {tab === "performance" && <div className="performance-panel" role="tabpanel">
            <div className="performance-entry-compact"><span>按资产登记净出入与收益</span><button type="button" className="text-button" onClick={openHoldings}><PencilLine size={14} />统一登记</button></div>
            <div className="range-switch performance-asset-switch" role="group" aria-label="收益曲线资产">
              <button type="button" className={performanceAsset === "all" ? "active" : ""} onClick={() => setPerformanceAsset("all")}>全部账户</button>
              {HOLDING_ACCOUNTS.map((asset) => <button type="button" key={asset.key} className={performanceAsset === asset.key ? "active" : ""} onClick={() => setPerformanceAsset(asset.key)}>{asset.name}</button>)}
            </div>

            {performanceAsset !== "all" && <div className="asset-performance-panel">
              <div className="performance-metrics">
                <div><span>最近登记收益</span><strong className={(latestAssetPerformance?.profit ?? 0) >= 0 ? "positive" : "negative"}>{latestAssetPerformance ? signedMoney(latestAssetPerformance.profit) : "—"}</strong><small>{latestAssetPerformance?.date ?? "尚无分项登记"}</small></div>
                <div><span>累计收益额</span><strong className={(latestAssetPerformance?.cumulativeProfit ?? 0) >= 0 ? "positive" : "negative"}>{latestAssetPerformance ? signedMoney(latestAssetPerformance.cumulativeProfit) : "—"}</strong><small>按该资产分项收益累计</small></div>
                <div><span>当前市值</span><strong>{money(holdings[performanceAsset])}</strong><small>按最新登记持仓计算</small></div>
                <div><span>累计外部净出入</span><strong>{signedMoney(assetPerformanceNetFlow)}</strong><small>买入为正 · 赎回为负</small></div>
              </div>
              {assetPerformancePoints.length ? <>
                <p className="panel-note asset-performance-note">{performanceAssetName}按分项登记日期绘制，每日收益不包含外部净出入；纯汇总历史和未登记日期不估算、不补点。</p>
                <div className="performance-charts">
                  <section><div className="indicator-title"><strong>每日收益额</strong><span>最近60个登记日 · {performanceAssetName}</span></div><div className="performance-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={assetPerformanceChartPoints} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}><XAxis dataKey="date" tickFormatter={shortDate} minTickGap={36} tick={{ fill: "var(--text-muted)", fontSize: 10 }} axisLine={false} tickLine={false} /><YAxis width={70} tickFormatter={(value) => moneyFormatter.format(Number(value))} tick={{ fill: "var(--text-muted)", fontSize: 10 }} axisLine={false} tickLine={false} /><Tooltip formatter={(value) => [signedMoney(Number(value)), "当日收益"]} labelFormatter={(label) => String(label)} contentStyle={performanceTooltipContentStyle} itemStyle={performanceTooltipItemStyle} labelStyle={performanceTooltipLabelStyle} /><ReferenceLine y={0} stroke="var(--border-strong)" /><Bar dataKey="profit" isAnimationActive={false}>{assetPerformanceChartPoints.map((point) => <Cell key={point.date} fill={point.profit >= 0 ? "var(--positive)" : "var(--danger)"} />)}</Bar></BarChart></ResponsiveContainer></div></section>
                  <section><div className="indicator-title"><strong>累计收益曲线</strong><span>{performanceAssetName} · 分项收益累计</span></div><div className="performance-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={assetPerformancePoints} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}><XAxis dataKey="date" tickFormatter={shortDate} minTickGap={48} tick={{ fill: "var(--text-muted)", fontSize: 10 }} axisLine={false} tickLine={false} /><YAxis width={70} tickFormatter={(value) => moneyFormatter.format(Number(value))} tick={{ fill: "var(--text-muted)", fontSize: 10 }} axisLine={false} tickLine={false} /><Tooltip formatter={(value) => [signedMoney(Number(value)), "累计收益"]} labelFormatter={(label) => String(label)} contentStyle={performanceTooltipContentStyle} itemStyle={performanceTooltipItemStyle} labelStyle={performanceTooltipLabelStyle} /><ReferenceLine y={0} stroke="var(--border-strong)" /><Line type="monotone" dataKey="cumulativeProfit" name="累计收益" stroke="var(--accent)" strokeWidth={1.8} dot={false} isAnimationActive={false} /></LineChart></ResponsiveContainer></div></section>
                </div>
              </> : <div className="performance-empty"><Activity size={24} /><strong>{performanceAssetName}还没有分项收益记录</strong><p>通过“统一登记”填写该资产的收益后，这里会生成每日和累计收益曲线。</p></div>}
            </div>}

            {performanceAsset === "all" && (performance.points.length ? <>
              <div className="performance-metrics">
                <div><span>最近一日收益</span><strong className={(performance.latestProfit ?? 0) >= 0 ? "positive" : "negative"}>{signedMoney(performance.latestProfit)}</strong><small>{performance.points.at(-1)?.profit === null ? "首条旧汇总记录为基准" : performance.points.at(-1)?.date}</small></div>
                <div><span>最近一日收益率</span><strong className={(performance.latestDailyReturn ?? 0) >= 0 ? "positive" : "negative"}>{performance.latestDailyReturn === null ? "—" : percent(performance.latestDailyReturn * 100)}</strong><small>已剔除当日净入金</small></div>
                <div><span>累计收益额</span><strong className={performance.cumulativeProfit >= 0 ? "positive" : "negative"}>{signedMoney(performance.cumulativeProfit)}</strong><small>分项收益与后续每日收益累计</small></div>
                <div><span>累计收益率 · TWR</span><strong className={performance.cumulativeReturn >= 0 ? "positive" : "negative"}>{percent(performance.cumulativeReturn * 100)}</strong><small>同期10%目标 {percent(performance.targetCumulativeReturn * 100)}</small></div>
              </div>

              <section className={`performance-target ${performance.targetStatus}`}>
                <div><span>年化10%目标检验</span><strong>{performance.targetStatus === "baseline" ? "已建立收益基准" : performance.targetStatus === "insufficient" ? `已积累 ${performance.elapsedDays} 天，年化待观察` : performance.targetStatus === "on-track" ? "当前折算年化达到目标" : "当前折算年化低于目标"}</strong><p>{performance.targetStatus === "baseline" ? "保存下一日总市值后开始计算收益，首条记录不当作盈利。" : performance.targetStatus === "insufficient" ? `累计收益已与同期目标比较；满30天后显示折算年化，目前与同期目标相差 ${percent((performance.cumulativeReturn - performance.targetCumulativeReturn) * 100)}。` : `实际累计 ${percent(performance.cumulativeReturn * 100)}，同期目标 ${percent(performance.targetCumulativeReturn * 100)}。短期年化会放大波动，不代表全年结果。`}</p></div>
                <div className="annualized-value"><span>折算年化收益率</span><strong className={(performance.annualizedReturn ?? 0) >= RETURN_TARGET / 100 ? "positive" : performance.annualizedReturn === null ? "" : "warning-text"}>{performance.annualizedReturn === null ? "满30天" : percent(performance.annualizedReturn * 100)}</strong><small>目标 {RETURN_TARGET}% · 按TWR复利折算</small></div>
              </section>

              {performanceChartPoints.length > 0 ? <div className="performance-charts">
                <section><div className="indicator-title"><strong>每日收益额</strong><span>最近60条记录 · 已扣除净入金</span></div><div className="performance-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={performanceChartPoints} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}><XAxis dataKey="date" tickFormatter={shortDate} minTickGap={36} tick={{ fill: "var(--text-muted)", fontSize: 10 }} axisLine={false} tickLine={false} /><YAxis width={70} tickFormatter={(value) => moneyFormatter.format(Number(value))} tick={{ fill: "var(--text-muted)", fontSize: 10 }} axisLine={false} tickLine={false} /><Tooltip formatter={(value) => [signedMoney(Number(value)), "当日收益"]} labelFormatter={(label) => String(label)} contentStyle={performanceTooltipContentStyle} itemStyle={performanceTooltipItemStyle} labelStyle={performanceTooltipLabelStyle} /><ReferenceLine y={0} stroke="var(--border-strong)" /><Bar dataKey="profit" isAnimationActive={false}>{performanceChartPoints.map((point) => <Cell key={point.date} fill={(point.profit ?? 0) >= 0 ? "var(--positive)" : "var(--danger)"} />)}</Bar></BarChart></ResponsiveContainer></div></section>
                <section><div className="indicator-title"><strong>累计收益与目标轨迹</strong><span>实际TWR / 同期年化10%目标</span></div><div className="performance-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={performance.points} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}><XAxis dataKey="date" tickFormatter={shortDate} minTickGap={36} tick={{ fill: "var(--text-muted)", fontSize: 10 }} axisLine={false} tickLine={false} /><YAxis width={48} tickFormatter={(value) => `${Number(value).toFixed(0)}%`} tick={{ fill: "var(--text-muted)", fontSize: 10 }} axisLine={false} tickLine={false} /><Tooltip formatter={(value, name) => [`${Number(value).toFixed(2)}%`, name === "actual" ? "实际累计" : "同期目标"]} labelFormatter={(label) => String(label)} contentStyle={performanceTooltipContentStyle} itemStyle={performanceTooltipItemStyle} labelStyle={performanceTooltipLabelStyle} /><ReferenceLine y={0} stroke="var(--border-strong)" /><Line dataKey={(point) => point.cumulativeReturn * 100} name="actual" stroke="var(--accent)" strokeWidth={1.8} dot={false} isAnimationActive={false} /><Line dataKey={(point) => point.targetCumulativeReturn * 100} name="target" stroke="var(--warning)" strokeDasharray="4 4" dot={false} isAnimationActive={false} /></LineChart></ResponsiveContainer></div></section>
              </div> : <p className="panel-note">再保存一条不同日期的记录后，将显示每日收益和累计目标曲线。</p>}

              <details className="performance-history secondary-disclosure" aria-label="每日收益历史">
                <summary><span>每日账户快照</span><small>最近60条</small></summary>
                <div className="performance-row performance-head"><span>日期</span><span>总市值</span><span>净入金</span><span>当日收益</span><span>日收益率</span><span>累计收益率</span><span>操作</span></div>
                {performance.points.slice().reverse().slice(0, 60).map((point) => <div className="performance-row" key={point.date}>
                  <span data-label="日期"><strong>{point.date}</strong>{point.note && <small title={point.note}>{point.note}</small>}</span>
                  <span data-label="总市值">{money(point.totalValue)}</span>
                  <span data-label="净入金">{signedMoney(point.netFlow)}</span>
                  <span data-label="当日收益" className={(point.profit ?? 0) >= 0 ? "positive" : "negative"}>{point.profit === null ? "基准" : signedMoney(point.profit)}</span>
                  <span data-label="日收益率">{point.dailyReturn === null ? "—" : percent(point.dailyReturn * 100)}</span>
                  <span data-label="累计收益率" className={point.cumulativeReturn >= 0 ? "positive" : "negative"}>{percent(point.cumulativeReturn * 100)}</span>
                  <span className="performance-row-actions">{registrationEntries.some((entry) => entry.date === point.date) ? <small>按次修改见审计记录</small> : <><button type="button" onClick={() => editPerformanceRecord(point)}>修改</button><button type="button" onClick={() => deletePerformanceRecord(point.date)}>删除</button></>}</span>
                </div>)}
              </details>
            </> : <div className="performance-empty"><Activity size={24} /><strong>先保存一条账户总市值作为基准</strong><p>点击顶部“统一登记”开始记录，保存后即可查看收益。</p></div>)}
            <details className="audit-trail secondary-disclosure" aria-label="逐次登记审计记录">
              <summary className="performance-section-heading"><span>登记审计 · 每次保存独立留痕，可按次修正</span><small>{registrationEntries.length} 条登记记录</small></summary>
              {auditEntries.length ? <div className="audit-list">{auditEntries.map((entry) => {
                const itemized = HOLDING_ACCOUNTS.filter((asset) => (entry.assetFlows[asset.key] ?? 0) !== 0 || (entry.assetEarnings[asset.key] ?? 0) !== 0)
                  .map((asset) => `${asset.name}：净出入 ${signedMoney(entry.assetFlows[asset.key] ?? 0)}，收益 ${signedMoney(entry.assetEarnings[asset.key] ?? 0)}`).join("；");
                const platformRows = HOLDING_ACCOUNTS.flatMap((asset) => (entry.platformBreakdown?.[asset.key] ?? []).map((row) => ({ asset, row })));
                return <article className="audit-entry" key={entry.id}>
                  <div className="audit-entry-meta"><strong>{entry.date}</strong><span>{timeFormat.format(new Date(entry.createdAt))} 保存</span>{entry.revisions?.length ? <small>已修正 {entry.revisions.length} 次 · 保留修正前快照</small> : <small>原始登记</small>}</div>
                  <div className="audit-entry-values"><span>净出入 <strong>{signedMoney(entry.netFlow)}</strong></span><span>收益 <strong className={sumAssetBreakdown(entry.assetEarnings) >= 0 ? "positive" : "negative"}>{signedMoney(sumAssetBreakdown(entry.assetEarnings))}</strong></span><span>登记后总市值 <strong>{money(entry.totalValue)}</strong></span></div>
                  <p>{itemized || "各资产本次均为 0"}{entry.note && ` · 备注：${entry.note}`}</p>
                  {platformRows.length ? <details className="audit-platform-details"><summary>查看 {platformRows.length} 条平台明细</summary><div>{platformRows.map(({ asset, row }) => <p key={row.id}><strong>{asset.name} · {row.platform}</strong><span>净出入 {signedMoney(row.netFlow)}</span><span>收益 {signedMoney(row.earnings)}</span></p>)}</div></details> : null}
                  <button type="button" aria-label={`修改 ${entry.date} ${entry.createdAt} 登记`} onClick={() => editRegistrationEntry(entry)}><PencilLine size={13} />修改此次登记</button>
                </article>;
              })}</div> : <p className="audit-empty">新版逐次登记会显示在这里。早期汇总记录仍可在每日账户快照中修改，不会虚构分项审计流水。</p>}
            </details>

          </div>}

          {tab === "chart" && <div className="chart-panel" role="tabpanel">
            <div className="trend-switch" role="group" aria-label="走势资产"><button className={trendGroup === "csi300" ? "active" : ""} onClick={() => selectTrendGroup("csi300")}>沪深300</button><button className={trendGroup === "nasdaq" ? "active" : ""} onClick={() => selectTrendGroup("nasdaq")}>纳指100</button><button className={trendGroup === "sp500" ? "active" : ""} onClick={() => selectTrendGroup("sp500")}>标普500</button><button className={trendGroup === "dividend" ? "active" : ""} onClick={() => selectTrendGroup("dividend")}>红利低波 · 515450</button></div>
            {(trendGroup === "nasdaq" || trendGroup === "sp500") && <div className="trend-related">
              <span>{trendGroup === "nasdaq" ? "纳指100关联曲线" : "标普500关联曲线"}</span>
              <div className="range-switch trend-related-switch" role="group" aria-label={trendGroup === "nasdaq" ? "纳指100关联曲线" : "标普500关联曲线"}>
                <button className={trendAsset === trendGroup ? "active" : ""} onClick={() => selectTrendAsset(trendGroup)}>{trendGroup === "nasdaq" ? "QQQ" : "SPY"}</button>
                <button className={trendAsset === "vix" ? "active" : ""} onClick={() => selectTrendAsset("vix")}>VIX</button>
                <button className={trendAsset === "vxn" ? "active" : ""} onClick={() => selectTrendAsset("vxn")}>VXN</button>
              </div>
            </div>}
            <div className="range-switch" role="group" aria-label="走势周期">{(["intraday", "week", "year", "10y", "20y"] as const).filter((range) => !isVolatilityTrend || range !== "intraday").map((range) => <button key={range} className={trendRange === range ? "active" : ""} onClick={() => setTrendRange(range)}>{rangeLabels[range]}</button>)}</div>
            <div className="panel-heading"><div><strong>{trendName}{rangeLabels[trendRange]}走势</strong><span>{trendRange === "intraday" ? isChinaTrend ? "1分钟K线＋最新报价" : "北京时间 · 分钟行情" : isVolatilityTrend ? "官方日线收盘记录 · 20／50／200日均线" : "日线收盘价＋当日最新价 · 20／50／200日均线"} · {currency}</span></div>{trendData && (trendRange === "intraday" ? <div className="intraday-quote-status"><span className={`intraday-live-state ${intradayIsError || liveIntraday?.stale ? "warning" : ""}`}>{intradayIsFetching ? <RefreshCw size={12} className="pulse-icon" /> : <i className="status-dot" />}{intradayIsError ? "刷新失败" : liveIntraday?.stale ? "最近成功行情" : !isChinaTrend && !trendHistory.length ? "等待常规开盘" : "实时刷新 · 5秒"}</span>{!trendHistory.length ? <span>{!isChinaTrend ? "21:30起展示 · 冬令时22:30" : "今日暂无日内行情"}</span> : <span>行情时间 {!isChinaTrend ? trendTick(new Date(trendHistory.at(-1)!.date).getTime()) : trendData.quoteTime}</span>}</div> : <span>{trendData.quoteTime}</span>)}</div>
            <div className="index-inline-metrics"><span>最新 <strong>{displayedTrendPrice !== null ? displayedTrendPrice.toFixed(2) : "—"}</strong></span><span>{rangeLabels[trendRange]}涨跌 <strong>{trendHistory.length ? percent(periodReturn) : "—"}</strong></span><span>区间高点回撤 <strong>{trendHistory.length ? `−${periodDrawdown.toFixed(2)}%` : "—"}</strong></span>{trendRange === "intraday" ? <span>昨收 <strong>{intradayPrevClose !== null ? intradayPrevClose.toFixed(2) : "—"}</strong></span> : <span>200日偏离 <strong>{periodMa200Deviation !== null ? percent(periodMa200Deviation) : "数据不足"}</strong></span>}</div>
            {isLoading || (!snapshotTrendData && trendHistoryIsLoading) ? <div className="chart-loading"><Activity size={24} /><span>载入历史行情</span></div> : trendData && (trendHistory.length > 0 || (trendRange === "intraday" && intradaySession)) ? <>
              {trendHistory.length > 0 ? <div className="trend-reading"><div><span>趋势</span><strong>{indicatorSummary.trend}</strong><small>{trendRange === "intraday" ? isChinaTrend ? "按1分钟K线＋最新价" : "按分钟周期" : "按日周期"}：价格、MA20与MA50</small></div><div><span>冷热</span><strong>{indicatorSummary.rsi}</strong><small>RSI14：70以上偏热，30以下偏弱</small></div><div><span>动能</span><strong>{indicatorSummary.momentum}</strong><small>DIF在DEA上方为偏强，下方为偏弱</small></div></div> : <p className="panel-note premarket-empty-note">盘前行情不参与展示。常规交易尚未开始，北京时间21:30起生成曲线（冬令时22:30）。</p>}
              {trendHistory.length > 0 && <div className="chart-legend"><span><i className="legend-price" />{trendRange === "intraday" ? "最新价" : "收盘价"}</span>{trendRange === "intraday" ? <span><i className="legend-ma200" />昨收</span> : <><span><i className="legend-ma20" />MA20</span><span><i className="legend-ma50" />MA50</span><span><i className="legend-ma200" />MA200</span></>}</div>}
              <div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><LineChart data={mainChartPoints} margin={{ top: 16, right: 16, left: 0, bottom: 0 }}>
                <XAxis dataKey={trendRange === "intraday" ? "timestamp" : "date"} type={trendRange === "intraday" ? "number" : "category"} domain={trendRange === "intraday" && intradaySession ? [intradaySession.start, intradaySession.end] : ["auto", "auto"]} ticks={trendRange === "intraday" ? intradaySession?.ticks : undefined} interval={trendRange === "intraday" ? 0 : undefined} tickFormatter={chartTick} minTickGap={trendRange === "intraday" ? 0 : 48} tick={{ fill: "var(--text-muted)", fontSize: 11 }} axisLine={{ stroke: "var(--border-strong)" }} tickLine={false} /><YAxis domain={intradayYDomain} width={52} hide={!trendHistory.length} tick={{ fill: "var(--text-muted)", fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ background: "var(--panel-raised)", border: "1px solid var(--border-strong)", borderRadius: 0, color: "var(--text-primary)" }} labelStyle={{ color: "var(--text-secondary)" }} labelFormatter={(label, payload) => {
                  if (trendRange !== "intraday") return String(label);
                  const originalDate = payload[0]?.payload?.date;
                  return originalDate ? trendTick(new Date(originalDate).getTime()) : chartTick(Number(label));
                }} formatter={(value, name) => [Number(value).toFixed(2), String(name).toUpperCase()]} />
                {trendHistory.length > 0 && <ReferenceLine y={periodHigh} stroke="var(--warning)" strokeDasharray="4 4" label={{ value: "区间高点", fill: "var(--warning)", fontSize: 11, position: "insideTopRight" }} />}
                <Line type="monotone" dataKey="value" name={trendRange === "intraday" ? "最新价" : "收盘价"} stroke="var(--text-primary)" strokeWidth={1.8} dot={false} isAnimationActive={false} />{trendRange === "intraday"
                  ? (intradayPrevClose !== null && <ReferenceLine y={intradayPrevClose} ifOverflow="extendDomain" stroke="var(--warning)" strokeDasharray="5 4" label={{ value: `昨收 ${intradayPrevClose.toFixed(2)}`, position: "insideTopRight", fill: "var(--text-muted)", fontSize: 11 }} />)
                  : <><Line type="monotone" dataKey="ma20" stroke="var(--accent)" strokeWidth={1.4} dot={false} connectNulls isAnimationActive={false} /><Line type="monotone" dataKey="ma50" stroke="var(--positive)" strokeWidth={1.4} dot={false} connectNulls isAnimationActive={false} /><Line type="monotone" dataKey="ma200" stroke="var(--warning)" strokeWidth={1.4} dot={false} connectNulls isAnimationActive={false} /></>}
              </LineChart></ResponsiveContainer></div>
              {trendHistory.length > 0 && <details className="indicator-details secondary-disclosure"><summary><span>RSI 与 MACD 技术指标</span><small>按需展开</small></summary><div className="indicator-charts"><section><div className="indicator-title"><strong>RSI14 强弱指标</strong><span>{latestIndicators?.rsi14?.toFixed(1) ?? "—"}</span></div><div className="mini-chart"><ResponsiveContainer width="100%" height="100%"><LineChart data={mainChartPoints} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}><XAxis dataKey={trendRange === "intraday" ? "timestamp" : "date"} type={trendRange === "intraday" ? "number" : "category"} domain={trendRange === "intraday" && intradaySession ? [intradaySession.start, intradaySession.end] : ["auto", "auto"]} hide /><YAxis domain={[0, 100]} ticks={[30, 70]} width={32} tick={{ fill: "var(--text-muted)", fontSize: 10 }} axisLine={false} tickLine={false} /><Tooltip formatter={(value) => [Number(value).toFixed(1), "RSI14"]} labelFormatter={(label) => String(label)} contentStyle={{ background: "var(--panel-raised)", border: "1px solid var(--border-strong)" }} /><ReferenceLine y={70} stroke="var(--danger)" strokeDasharray="3 3" /><ReferenceLine y={30} stroke="var(--positive)" strokeDasharray="3 3" /><Line dataKey="rsi14" stroke="var(--series-3)" dot={false} isAnimationActive={false} /></LineChart></ResponsiveContainer></div></section>
                <section><div className="indicator-title"><strong>MACD 动能指标</strong><span>DIF {latestIndicators?.dif?.toFixed(2) ?? "—"} · DEA {latestIndicators?.dea?.toFixed(2) ?? "—"}</span></div><div className="mini-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={mainChartPoints} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}><XAxis dataKey={trendRange === "intraday" ? "timestamp" : "date"} type={trendRange === "intraday" ? "number" : "category"} domain={trendRange === "intraday" && intradaySession ? [intradaySession.start, intradaySession.end] : ["auto", "auto"]} hide /><YAxis width={42} tick={{ fill: "var(--text-muted)", fontSize: 10 }} axisLine={false} tickLine={false} /><Tooltip formatter={(value, name) => [Number(value).toFixed(2), String(name).toUpperCase()]} labelFormatter={(label) => String(label)} contentStyle={{ background: "var(--panel-raised)", border: "1px solid var(--border-strong)" }} /><ReferenceLine y={0} stroke="var(--border-strong)" /><Bar dataKey="macd" name="MACD柱" fill="var(--series-3)" isAnimationActive={false} /><Line dataKey="dif" stroke="var(--accent)" dot={false} isAnimationActive={false} /><Line dataKey="dea" stroke="var(--warning)" dot={false} isAnimationActive={false} /></BarChart></ResponsiveContainer></div></section></div></details>}
              {trendHistory.length > 0 ? <div className="chart-footer"><span>{rangeLabels[trendRange]}区间 · {isChinaTrend && trendData.history.at(-1)?.date === trendData.quoteTime.slice(0, 10) ? "日线／当日行情截至" : "日线截至"} {trendData.history.at(-1)?.date ?? "—"}</span><strong>{periodLow.toFixed(2)} — {periodHigh.toFixed(2)}</strong><span>{trendHistoryIsError && trendRange !== "intraday" ? "历史直连失败 · 最近快照 · " : ""}数据源：{trendData.source}</span></div> : <div className="chart-footer"><span>非交易时段数据已隐藏</span><span>{trendHistoryIsError && trendRange !== "intraday" ? "历史直连失败 · 最近快照 · " : ""}数据源：{trendData.source}</span></div>}
            </> : <div className="chart-loading"><AlertTriangle size={24} /><span>{isVolatilityTrend ? `${trendName}官方历史日线暂不可用，请稍后重试` : trendRange === "intraday" && isChinaTrend ? `今日暂无${trendName}日内行情，旧日期数据不会作为今日走势展示` : "当前备用数据源暂无日内数据，请稍后重试或查看其他周期"}</span></div>}

            <details className="penetration-panel secondary-market-panel secondary-disclosure" aria-label="头部沪深300ETF穿透率">
              <summary><span>头部沪深300ETF穿透率</span><small>{penetrationLatest ? `${penetrationLatest.ratio.toFixed(2)}% · ${penetrationLatest.date}${penetrationIsReference ? " 跨日参考" : ""}` : penetrationLoading || isLoading ? "载入历史快照" : "暂无可用快照"}</small></summary>
              {penetrationAllHistory.length > 0 ? <>
                <div className="penetration-content">
                  <div className="penetration-heading"><div><span>LEADING PASSIVE OWNERSHIP · 真实快照曲线</span><strong>头部沪深300ETF穿透率</strong></div><small>{penetrationLatest?.date}</small></div>
                  <p>当前总市值前4只沪深300ETF合计市值 ÷ 沪深300自由流通市值</p>
                  <div className="penetration-metrics">
                    <div><span>头部ETF合计市值</span><strong>{penetrationLatest ? moneyFormatter.format(penetrationLatest.etfMarketValue) : "—"} 亿元</strong><small>总市值前{data?.csi300Penetration?.etfCount ?? 4}只{data?.csi300Penetration ? ` · 当前全部${data.csi300Penetration.totalEtfCount ?? data.csi300Penetration.etfCount}只` : " · 历史行情快照"}</small></div>
                    <div><span>指数自由流通市值</span><strong>{penetrationLatest ? moneyFormatter.format(penetrationLatest.freeFloatMarketValue) : "—"} 亿元</strong><small>中证指数官方指数特征{penetrationLatest?.indexTradeDate ? ` · 截至 ${penetrationLatest.indexTradeDate}` : ""}</small></div>
                  </div>
                </div>
                <div className="penetration-chart-heading">
                  <div className="range-switch" role="group" aria-label="穿透率曲线周期">{(["week", "year", "10y"] as const).map((range) => <button type="button" key={range} className={penetrationRange === range ? "active" : ""} aria-pressed={penetrationRange === range} onClick={() => setPenetrationRange(range)}>{rangeLabels[range]}</button>)}</div>
                  <div><span>最新穿透率{penetrationIsReference ? " · 跨日参考" : ""}</span><strong className={penetrationIsReference ? "warning-text" : ""}>{penetrationLatest?.ratio.toFixed(2)}%</strong></div>
                </div>
                <div className="penetration-history-chart">
                  <ResponsiveContainer width="100%" height="100%"><LineChart data={penetrationHistory} margin={{ top: 18, right: 20, left: 0, bottom: 2 }}>
                    <XAxis dataKey="date" tickFormatter={(value) => penetrationRange === "10y" ? String(value).slice(0, 4) : shortDate(String(value))} minTickGap={44} tick={{ fill: "var(--text-muted)", fontSize: 11 }} axisLine={{ stroke: "var(--border-strong)" }} tickLine={false} />
                    <YAxis domain={["auto", "auto"]} width={58} tickFormatter={(value) => `${Number(value).toFixed(2)}%`} tick={{ fill: "var(--text-muted)", fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip content={({ active, payload, label }) => {
                      if (!active || !payload?.length) return null;
                      const point = payload[0].payload;
                      return <div style={performanceTooltipContentStyle}><div style={performanceTooltipLabelStyle}>{String(label)} · {point.aligned === false ? "跨日参考" : "日期对齐快照"}</div><div style={performanceTooltipItemStyle}>穿透率 {Number(point.ratio).toFixed(2)}%</div><div className="penetration-tooltip-detail">头部ETF {moneyFormatter.format(Number(point.etfMarketValue))} 亿元</div><div className="penetration-tooltip-detail">自由流通市值 {moneyFormatter.format(Number(point.freeFloatMarketValue))} 亿元{point.indexTradeDate ? `（${point.indexTradeDate}）` : ""}</div></div>;
                    }} />
                    <Line type="monotone" dataKey="ratio" name="头部ETF穿透率" stroke="var(--accent)" strokeWidth={2} dot={{ r: 3, fill: "var(--accent)", strokeWidth: 0 }} activeDot={{ r: 5, fill: "var(--accent)", stroke: "var(--ink-950)", strokeWidth: 2 }} isAnimationActive={false} />
                    {penetrationIsReference && penetrationLatest && <ReferenceDot x={penetrationLatest.date} y={penetrationLatest.ratio} r={5} fill="var(--warning)" stroke="var(--panel)" strokeWidth={2} />}
                  </LineChart></ResponsiveContainer>
                </div>
                <div className="penetration-chart-footer"><span>{rangeLabels[penetrationRange]} · {penetrationHistory.length}个日期{penetrationIsReference ? " · 最新为跨日参考" : ""}</span><strong>{penetrationPeriodLow.toFixed(2)}% — {penetrationPeriodHigh.toFixed(2)}%</strong></div>
                <p className="penetration-coverage">{penetrationIsReference && penetrationLatest ? `该指标没有分钟频官方数据，不提供日内周期。ETF行情已更新至${penetrationLatest.date}，指数自由流通市值仍截至${penetrationLatest.indexTradeDate ?? "上一官方日期"}；最新点为跨日参考，不写入日期一致的正式历史，待官方日期补齐后替换为正式快照。` : `该指标没有分钟频官方数据，不提供日内周期；可核验的完整历史序列尚未开放，曲线自${penetrationAllHistory[0].date}起按真实行情快照积累，不按指数点位反推或补造历史。`}</p>
                <small className="penetration-source">{data?.csi300Penetration?.source ?? "历史真实行情快照"}。分子随ETF价格与份额变化，分母随指数自由流通市值变化；头部名单可能变化，跨日参考不写入正式历史。仅作资金结构观察，不直接构成买卖信号。</small>
                {data?.csi300Penetration && <div className="penetration-funds" aria-label="当前头部ETF名单">{(data.csi300Penetration.topFunds ?? []).map((fund) => <span key={fund.code} title={fund.name}><strong>{fund.code}</strong><small>{fund.name.replace(/交易型开放式.*/, "")}</small><b>{moneyFormatter.format(fund.marketValue ?? fund.aum)}亿</b></span>)}</div>}
              </> : <div className="penetration-empty"><span>LEADING PASSIVE OWNERSHIP</span><strong>头部沪深300ETF穿透率</strong><p>{isLoading ? "正在核验头部ETF规模与指数自由流通市值" : "该模块暂未刷新，不影响走势行情和定投判断"}</p></div>}
            </details>
          </div>}

          {tab === "paper" && <QuantPaperPanel isAuthenticated={isAuthenticated} />}

          

          {tab === "method" && <div className="method-panel" role="tabpanel">
            <div className="method-actions"><button type="button" className="secondary-action" onClick={exportSnapshot} disabled={!data}><Download size={15} />导出当前数据</button><span>{data ? `行情更新于 ${timeFormat.format(new Date(data.fetchedAt))}` : "等待行情"}</span></div>
            <details className="secondary-disclosure method-sources"><summary><span>数据源与更新状态</span><small>{data?.stale ? "历史快照" : "自动更新"}</small></summary><div className="feed-list">{(data?.sources ?? []).map((source) => <div className="feed-item" key={source.name}>{data && !data.stale ? <Check size={14} /> : <Database size={14} />}<div><strong>{source.name}</strong><span>{source.detail}</span></div></div>)}</div></details>
            <div><span>走势与指标</span><p>打开“日内”时约每5秒自动刷新，离开该视图后停止高频请求。沪深300与南方515450由1分钟行情叠加最新报价，仅显示当前北京时间日期的数据，移除11:30—13:00午间休盘，尚未有数据的时间仅保留坐标；跨日缓存不会作为今日走势展示。QQQ与SPY剔除盘前、盘后数据，仅按北京时间展示常规交易跨夜时段并标记次日，常规交易为21:30—次日04:00（夏令时）或22:30—次日05:00（冬令时），并显示最近常规交易日的盘中数据。最新价、曲线和指标同步更新，实际时点以页面展示的行情时间为准。其他周期使用日线；515450日线自2020年上市起，早于上市日的近20年区间不会补造。MA观察趋势，RSI衡量强弱，MACD观察动能；指标会滞后，仅用于理解市场状态。纳指100使用QQQ作参考，标普500使用SPY作参考；SPY不是标普500指数官方点位，二者也不等同于A股ETF实时走势。VIX与VXN分别记录标普500和纳指100波动率指数，使用CBOE官方日线收盘数据，不展示日内周期；VIX历史自1990年起，VXN官方文件自2009年起，均不补造更早记录。波动率指数是预期波动指标，不是基金价格或收益率。</p></div>
            <div><span>收益目标</span><p>{`年化${RETURN_TARGET}%是长期争取目标，不是每年达标要求。规划情景假设为沪深300 8%、纳指100 12%、标普500 9%、标普红利低波50 7%、其他科技12%、债基3%、黄金4%，按目标权重加权得到${SCENARIO_RETURNS.planning.toFixed(2)}%；保守、规划、乐观情景分别为${SCENARIO_RETURNS.conservative.toFixed(2)}%、${SCENARIO_RETURNS.planning.toFixed(2)}%、${SCENARIO_RETURNS.optimistic.toFixed(2)}%。均为模型假设，未扣除全部费用和税费。`}</p></div>
            <div><span>统一登记、收益与审计</span><p>九个账户可按平台逐行登记外部净出入和收益，系统自动计算资产小计与账户合计，保存前必须逐项确认。每次保存独立写入审计记录并保留平台明细；同日多次登记分别累加分项并保留最新总市值。在审计区修正某次登记会同步调整当前持仓、当日及后续市值，并保留修正前快照。首条旧汇总记录仅作基准，明确分项收益立即计入总收益；累计收益率采用时间加权（TWR）。满30天后折算年化，与10%长期目标比较；不足一年时仅为阶段指标。</p></div>
            <div><span>配置原则</span><p>{`目标模型为沪深300 ${TARGET.csi300}%、纳指100 ${TARGET.nasdaq}%、标普500 ${TARGET.sp500}%、标普红利低波50 ${TARGET.dividend}%、其他科技${TARGET.tech}%、债基${TARGET.bond}%、黄金${TARGET.gold}%。权益合计${EQUITY_TARGET}%，科技合计${TECH_TARGET}%。现金仅登记和统计，计入持仓总市值与收益跟踪，不设目标比例，也不参与每月定投分配。压力情景年度收益假设为${SCENARIO_RETURNS.stress.toFixed(2)}%，不是最大回撤；实际阶段性浮亏仍可能超过40%。`}</p></div>
            <div><span>低配优先</span><p>按“月末目标市值 − 当前市值”计算缺口。缺口超过本月资金时按比例分配；缺口不足时，剩余资金在未超配资产中按目标权重分配。</p></div>
            <div><span>估值调节</span><p>沪深300采用中证指数近10年PE-TTM分位，并以“100÷PE−10年期国债收益率”的股债收益差修正；其他科技采用科创50发布以来PE-TTM分位作代理。20%—75%分位正常投，低位增投、高位减投而非盲目清仓。估值代理不等于主动基金真实持仓估值，数据缺失不自动加仓。</p></div>
            <div><span>实时AI研究</span><p>新闻每5分钟抓取近三日A股、海外宏观与科技产业信息；新闻先返回，AI在服务端后台分析且最多每30分钟发起一次，分析期间页面每10秒接收状态。手动刷新有10分钟频控，失败不会自动重复发起AI计费请求。AI只输出条件性趋势、风险和资产观点，不直接修改定投金额；新闻、AI和金融模型分别降级并显示真实状态。</p></div>
            <div><span>暂缓恢复</span><p>实际比例高于目标5个百分点时自动暂停新增。经理、信用、风格、异常溢价等风险事件使用手动暂缓；暂缓资金保留现金，恢复时分2—3个月投入，不一次性补投。</p></div>
            <div><span>再平衡</span><p>每半年检查，或实际比例偏离目标达到5个百分点时检查。优先使用新增资金，不频繁卖出。</p></div>
            <div><span>科技基金</span><p>其他科技主选嘉实科技创新混合（007343），备选易方达信息产业混合A（001513），默认只持有一只。筛选结论为静态研究卡，不自动更新基金净值、经理或持仓状态。</p></div>
            <div><span>参考行情</span><p>沪深300ETF、南方红利低波50ETF（515450）、黄金ETF和国债ETF仅作为对应资产的行情参考，不代表你的实际基金收益。你买入的场外联接A（008163）归入标普红利低波50资产；如同时持有场内ETF，也可合并登记。515450只作行情参考，不作为008163或其他实际份额的每日净值。其他科技基金不设置统一行情代理。</p></div>
            <div><span>数据与同步</span><p>{syncNotice}云端按账户隔离，每15秒检查其他设备更新，本机修改在停止输入后自动保存；若两个版本同时修改，会要求手动选择，避免静默覆盖。纳指100按单一分类登记，合并计算45%目标仓位；场外基金未提供具体代码，不自动获取净值。</p></div>
          </div>}
        </section>

      </main>

      <footer className="footer"><span>年化10%为长期争取目标，不构成收益承诺。</span></footer>

      <dialog ref={dialogRef} className="holdings-dialog registration-dialog">
        <form method="dialog" onSubmit={(event) => { event.preventDefault(); saveRegistration(); }}>
          <div className="dialog-heading"><div><span className="section-label">统一登记 / UNIFIED LEDGER</span><h2>{editingEntry ? `修正 ${editingEntry.date} 此次登记` : editingRecord ? `修改 ${editingRecord.date} 汇总记录` : "分资产登记资金与收益"}</h2></div><button type="button" className="dialog-close" onClick={() => dialogRef.current?.close()} aria-label="关闭"><X size={18} /></button></div>
          <p>按实际持有平台逐行填写，无需先手算。<strong>外部净出入</strong>记录真实买入与赎回，<strong>收益</strong>记录持有期间盈亏；系统自动汇总每个资产和整个账户。</p>

          <datalist id="registration-platform-options">{PLATFORM_SUGGESTIONS.map((platform) => <option key={platform} value={platform} />)}</datalist>
          <div className="registration-ledger" aria-label="按平台分资产登记外部净出入与收益">
            {HOLDING_ACCOUNTS.map((asset) => <section className="registration-asset-block" key={asset.key}>
              <div className="registration-asset-heading">
                <div className="registration-asset-name"><span><i style={{ background: asset.series }} />{asset.name}</span><small>当前 {money(holdings[asset.key])} · {asset.targetLabel}</small></div>
                <output className={`registration-after-value${editingRecord ? " editing" : ""}`} aria-label={`${asset.name}${editingRecord ? "当前持仓" : "登记后市值"}`}><small>{editingRecord ? "当前持仓（不改）" : "登记后市值"}</small>{editingRecord ? money(holdings[asset.key]) : Number.isFinite(nextHoldings[asset.key]) ? money(nextHoldings[asset.key]) : "—"}</output>
              </div>
              <div className="registration-platform-head" aria-hidden="true"><span>平台 / 账户</span><span>外部净出入</span><span>收益</span><span /></div>
              <div className="registration-platform-rows">
                {platformDraft[asset.key].map((row, index) => <div className="registration-platform-row" key={row.id}>
                  <label className="registration-platform-name"><span>平台 / 账户</span><input aria-label={`${asset.name}第${index + 1}行平台名称`} type="text" list="registration-platform-options" maxLength={40} placeholder="如：支付宝" value={row.platform} onChange={(event) => updatePlatformRow(asset.key, row.id, "platform", event.target.value)} /></label>
                  <label><span>外部净出入</span><div className="money-input"><span>¥</span><input aria-label={`${asset.name}${row.platform || `第${index + 1}行`}外部净出入金额`} type="number" step="any" inputMode="decimal" value={row.netFlow} placeholder="0.00" onChange={(event) => updatePlatformRow(asset.key, row.id, "netFlow", event.target.value)} /><button type="button" className="sign-toggle" aria-label={`切换${asset.name}${row.platform || `第${index + 1}行`}外部净出入正负号`} title="切换正负号" disabled={!row.netFlow.trim()} onClick={() => updatePlatformRow(asset.key, row.id, "netFlow", toggleAmountSign(row.netFlow))}>±</button></div></label>
                  <label><span>收益</span><div className="money-input"><span>¥</span><input aria-label={`${asset.name}${row.platform || `第${index + 1}行`}收益金额`} type="number" step="any" inputMode="decimal" value={row.earnings} placeholder="0.00" onChange={(event) => updatePlatformRow(asset.key, row.id, "earnings", event.target.value)} /><button type="button" className="sign-toggle" aria-label={`切换${asset.name}${row.platform || `第${index + 1}行`}收益正负号`} title="切换正负号" disabled={!row.earnings.trim()} onClick={() => updatePlatformRow(asset.key, row.id, "earnings", toggleAmountSign(row.earnings))}>±</button></div></label>
                  <button type="button" className="registration-remove-row" aria-label={`删除${asset.name}第${index + 1}行平台`} title="删除此行" onClick={() => removePlatformRow(asset.key, row.id)}><Trash2 size={15} /></button>
                </div>)}
              </div>
              <div className="registration-asset-footer">
                <button type="button" className="registration-add-row" onClick={() => addPlatformRow(asset.key)}><Plus size={14} />添加平台</button>
                <div className="registration-asset-subtotal" aria-live="polite"><span>净出入小计 <strong>{signedMoney(draftFlows[asset.key])}</strong></span><span>收益小计 <strong className={draftEarnings[asset.key] >= 0 ? "positive" : "negative"}>{signedMoney(draftEarnings[asset.key])}</strong></span></div>
              </div>
            </section>)}
          </div>
          <p className="holding-scope-note">资产小计＝该资产全部平台行之和；登记后市值＝当前市值＋净出入小计＋收益小计。买入、盈利填正数，赎回、亏损可点“±”切换为负数（适用于iPhone）。空行和两项均为0的行不会保存。账户内部转换不产生外部净出入；纳指100按单一分类登记，统一计算45%目标仓位。</p>
          {editingRecord && (!editingRecord.assetFlows || !editingRecord.assetEarnings) && <p className="registration-legacy-note">这条历史记录含有早期汇总数据。未分项的合计差额会继续保留，不会被自动归到任何资产。</p>}

          <section className="registration-record" aria-label="登记日期与汇总">
            <div className="performance-form-grid">
              <label><span>日期</span><input aria-label="统一登记日期" type="date" required disabled={Boolean(editingRecord || editingEntry)} max={shanghaiDate()} value={recordDraft.date} onChange={(event) => setRecordDraft((current) => ({ ...current, date: event.target.value }))} /></label>
              <label className="performance-note-input"><span>备注（可选）</span><input aria-label="统一登记备注" type="text" maxLength={60} placeholder="如：本月定投、赎回或收盘收益" value={recordDraft.note} onChange={(event) => setRecordDraft((current) => ({ ...current, note: event.target.value }))} /></label>
            </div>
            <div className="registration-summary" aria-live="polite">
              <div><span>本次外部净出入</span><strong>{Number.isFinite(draftFlowTotal) ? signedMoney(draftFlowTotal) : "—"}</strong></div>
              <div><span>本次收益</span><strong className={draftEarningsTotal >= 0 ? "positive" : "negative"}>{Number.isFinite(draftEarningsTotal) ? signedMoney(draftEarningsTotal) : "—"}</strong></div>
              <div><span>{editingEntry ? "修正后当日总市值" : editingRecord ? "修改后记录总市值" : "登记后账户总市值"}</span><strong>{Number.isFinite(previewTotal) ? money(previewTotal) : "—"}</strong></div>
            </div>
            <p className="registration-form-note">{editingEntry ? "修正此次登记会同步调整当前持仓、当日及后续市值，并保留修正前快照。" : editingRecord ? "修改早期汇总记录会替换原记录并重算后续收益，但不会回写当前持仓。" : "同日多次登记会分别累加各资产净出入和收益，保留最新总市值；每次保存也会独立写入审计记录。"}</p>
            {registrationError && <p className="registration-error" role="alert">{registrationError}</p>}
          </section>

          <div className="dialog-actions"><button type="button" className="secondary-action" onClick={() => dialogRef.current?.close()}>取消</button>{!editingRecord && <button type="button" className="secondary-action" onClick={() => { setPlatformDraft(createEmptyPlatformDraft()); setRegistrationError(""); }}>清空本次登记</button>}<button type="submit" className="primary-action">核对并保存</button></div>
          <small className="privacy-note">{isAuthenticated ? "保存后作为同一份账户数据自动同步；仅登录同一账户的设备可读取。" : "当前仅保存到此浏览器；登录后可上传并跨设备同步。"}</small>
        </form>
      </dialog>

      <dialog ref={confirmationDialogRef} className="holdings-dialog confirmation-dialog" onClick={(event) => { if (event.target === event.currentTarget) returnToRegistration(); }}>
        <form method="dialog" onSubmit={(event) => { event.preventDefault(); confirmRegistration(); }}>
          <div className="dialog-heading"><div><span className="section-label">确认审计 / CONFIRM ENTRY</span><h2>{editingEntry ? "确认修正此次登记" : editingRecord ? "确认修改汇总记录" : "确认本次登记"}</h2></div><button type="button" className="dialog-close" onClick={returnToRegistration} aria-label="返回登记"><X size={18} /></button></div>
          <div className="confirmation-notice"><Check size={18} /><p>{editingEntry ? "确认后将修正当前持仓和相关收益记录，并保留本次修正前的完整快照。" : editingRecord ? "确认后将替换这条早期汇总记录并重算后续收益。" : "请逐项核对。确认后才会更新持仓与收益，并生成一条独立审计记录。"}</p></div>
          <div className="confirmation-date"><span>登记日期</span><strong>{recordDraft.date}</strong></div>
          <div className="confirmation-assets" aria-label="本次登记逐项核对">
            <div className="confirmation-assets-head"><span>资产类型</span><span>外部净出入</span><span>收益</span><span>{editingRecord ? "当前持仓" : "保存后持仓"}</span></div>
            {HOLDING_ACCOUNTS.map((asset) => <div className="confirmation-asset-group" key={asset.key}>
              <div className="confirmation-asset-row">
                <span><i style={{ background: asset.series }} />{asset.name}</span>
                <strong>{signedMoney(draftFlows[asset.key])}</strong>
                <strong className={draftEarnings[asset.key] >= 0 ? "positive" : "negative"}>{signedMoney(draftEarnings[asset.key])}</strong>
                <span>{editingRecord ? money(holdings[asset.key]) : money(nextHoldings[asset.key])}</span>
              </div>
              {draftPlatformBreakdown[asset.key]?.length ? <div className="confirmation-platforms" aria-label={`${asset.name}平台明细`}>{draftPlatformBreakdown[asset.key]?.map((row) => <div className="confirmation-platform-row" key={row.id}><span>{row.platform}</span><span>净出入 {signedMoney(row.netFlow)}</span><span>收益 {signedMoney(row.earnings)}</span></div>)}</div> : null}
            </div>)}
          </div>
          <div className="registration-summary confirmation-summary">
            <div><span>本次外部净出入</span><strong>{signedMoney(draftFlowTotal)}</strong></div>
            <div><span>本次收益</span><strong className={draftEarningsTotal >= 0 ? "positive" : "negative"}>{signedMoney(draftEarningsTotal)}</strong></div>
            <div><span>{editingEntry ? "修正后当日总市值" : "保存后记录总市值"}</span><strong>{money(previewTotal)}</strong></div>
          </div>
          {recordDraft.note && <p className="confirmation-note"><strong>备注：</strong>{recordDraft.note}</p>}
          <div className="dialog-actions"><button type="button" className="secondary-action" onClick={returnToRegistration}>返回检查</button><button type="submit" className="primary-action">{editingEntry ? "确认修正并留痕" : "确认保存并留痕"}</button></div>
        </form>
      </dialog>
    </div>
  );
}

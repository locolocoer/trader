export const formatMoney = (value: number): string =>
  `¥${new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number.isFinite(value) ? value : 0)}`;

export const formatSignedMoney = (value: number): string => {
  if (!Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}¥${new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(value))}`;
};

/** 收益率按小数传入（0.12 = 12%） */
export const formatPercent = (value: number, signed = true, digits = 2): string => {
  if (!Number.isFinite(value)) return "—";
  const sign = signed && value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${Math.abs(value * 100).toFixed(digits)}%`;
};

/** 行情接口返回的涨跌幅/回撤/偏离已经是百分数（-1.28 即 -1.28%） */
export const formatPercentPoints = (value: number, signed = true, digits = 2): string => {
  if (!Number.isFinite(value)) return "—";
  const sign = signed && value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${Math.abs(value).toFixed(digits)}%`;
};

export const formatWeight = (value: number, digits = 1): string =>
  `${(Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0)) * 100).toFixed(digits)}%`;

export const formatNumber = (value: number, digits = 2): string =>
  Number.isFinite(value)
    ? value.toLocaleString("zh-CN", { minimumFractionDigits: digits, maximumFractionDigits: digits })
    : "—";

export const formatShortDate = (date: string): string => date.slice(5).replace("-", "/");

export const formatDateTime = (value: string | Date | null | undefined): string => {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("zh-CN", { hour12: false });
};

export const toneClass = (value: number): string => (value > 0 ? "is-positive" : value < 0 ? "is-negative" : "");

export const todayShanghai = (): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

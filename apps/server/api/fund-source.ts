import type { FundAssetClass } from "@trader/shared/contracts/fund";
import { inferFundAssetClass } from "@trader/shared/fund";
import { log } from "./lib/logger";

const UA = "Mozilla/5.0";
const EASTMONEY_SEARCH = "https://fundsuggest.eastmoney.com/FundSearch/api/FundSearchAPI.ashx?m=1&key=";
const EASTMONEY_HISTORY = "https://api.fund.eastmoney.com/f10/lsjz";
const EASTMONEY_PINGZHONG = "https://fund.eastmoney.com/pingzhongdata/";

export type FundProfile = {
  code: string;
  name: string;
  category: string;
  company: string | null;
  assetClass: FundAssetClass;
  latestNav: number | null;
  navDate: string | null;
};

export type FundNavSourcePoint = {
  date: string;
  nav: number;
  cumulativeNav?: number | null;
  changePercent?: number | null;
};

async function request(url: string, headers: Record<string, string> = {}): Promise<Response> {
  const response = await fetch(url, {
    headers: { "User-Agent": UA, ...headers },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`上游返回 ${response.status}`);
  return response;
}

type SearchPayload = {
  Datas?: {
    CODE?: string;
    NAME?: string;
    FundBaseInfo?: {
      FTYPE?: string;
      JJGS?: string;
      DWJZ?: string;
      FSRQ?: string;
    };
  }[];
};

export async function fetchFundProfile(code: string): Promise<FundProfile> {
  const response = await request(`${EASTMONEY_SEARCH}${encodeURIComponent(code)}`, {
    Referer: "https://fund.eastmoney.com/",
  });
  const payload = await response.json() as SearchPayload;
  const matched = (payload.Datas ?? []).find((item) => item.CODE === code && item.FundBaseInfo?.FTYPE);
  if (!matched || !matched.NAME) throw new Error(`未找到基金 ${code}，请确认是 6 位基金代码`);

  const category = matched.FundBaseInfo?.FTYPE ?? "未知";
  const assetClass = inferFundAssetClass(matched.NAME, category);
  // 货币基金 DWJZ 是万份收益，不是单位净值；统一按 1 元净值记账，收益需另行统计。
  const isMoneyFund = assetClass === "cash";
  const rawNav = Number(matched.FundBaseInfo?.DWJZ);
  return {
    code,
    name: matched.NAME,
    category,
    company: matched.FundBaseInfo?.JJGS ?? null,
    assetClass,
    latestNav: !isMoneyFund && Number.isFinite(rawNav) && rawNav > 0 ? rawNav : null,
    navDate: matched.FundBaseInfo?.FSRQ ?? null,
  };
}

type LsjzPayload = {
  ErrCode?: number;
  Data?: {
    LSJZList?: {
      FSRQ?: string;
      DWJZ?: string;
      LJJZ?: string;
      JZZZL?: string;
    }[];
  };
};

function toPoint(record: { FSRQ?: string; DWJZ?: string; LJJZ?: string; JZZZL?: string }, assetClass?: FundAssetClass): FundNavSourcePoint | null {
  const date = record.FSRQ;
  const rawNav = Number(record.DWJZ);
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  if (assetClass === "cash") {
    return { date, nav: 1, cumulativeNav: 1, changePercent: 0 };
  }
  if (!Number.isFinite(rawNav) || rawNav <= 0) return null;
  const cumulative = Number(record.LJJZ);
  const change = Number(record.JZZZL);
  return {
    date,
    nav: rawNav,
    cumulativeNav: Number.isFinite(cumulative) ? cumulative : null,
    changePercent: Number.isFinite(change) ? change : null,
  };
}

/** 拉取最近一页（约 20 个交易日）的净值，供每日增量更新。 */
export async function fetchRecentNav(code: string, assetClass?: FundAssetClass): Promise<FundNavSourcePoint[]> {
  const url = `${EASTMONEY_HISTORY}?fundCode=${encodeURIComponent(code)}&pageIndex=1&pageSize=20`;
  const response = await request(url, { Referer: "https://fundf10.eastmoney.com/" });
  const payload = await response.json() as LsjzPayload;
  const list = payload.Data?.LSJZList ?? [];
  return list.map((item) => toPoint(item, assetClass)).filter((item): item is FundNavSourcePoint => item !== null)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function parsePingzhongData(text: string, assetClass?: FundAssetClass): FundNavSourcePoint[] {
  const points: FundNavSourcePoint[] = [];
  const cumulativeByDate = new Map<string, number>();
  const cumulativeTrend = text.match(/var Data_ACWorthTrend\s*=\s*(\[[\s\S]*?\]);/);
  if (cumulativeTrend) {
    try {
      const rows = JSON.parse(cumulativeTrend[1]) as [number, number][];
      for (const row of rows) {
        if (!Array.isArray(row) || typeof row[0] !== "number" || typeof row[1] !== "number" || !Number.isFinite(row[1]) || row[1] <= 0) continue;
        const date = new Date(row[0] + 8 * 3600 * 1000).toISOString().slice(0, 10);
        cumulativeByDate.set(date, row[1]);
      }
    } catch (error) {
      log.warn("基金累计净值解析失败", { error: String(error) });
    }
  }
  const trend = text.match(/var Data_netWorthTrend\s*=\s*(\[[\s\S]*?\]);/);
  if (trend) {
    try {
      const rows = JSON.parse(trend[1]) as { x?: number; y?: number; equityReturn?: number }[];
      for (const row of rows) {
        if (typeof row.x !== "number" || typeof row.y !== "number" || !Number.isFinite(row.y) || row.y <= 0) continue;
        // 天天基金的时间戳是北京时间零点，转成北京时间日期
        const date = new Date(row.x + 8 * 3600 * 1000).toISOString().slice(0, 10);
        points.push({ date, nav: row.y, cumulativeNav: cumulativeByDate.get(date) ?? null, changePercent: typeof row.equityReturn === "number" ? row.equityReturn : null });
      }
    } catch (error) {
      log.warn("基金净值解析失败", { error: String(error) });
    }
  }
  if (!points.length && assetClass === "cash") {
    // 货币基金没有单位净值，只有每万份收益；按 1 元净值记日期。
    const trendMoney = text.match(/var Data_millionCopiesIncome\s*=\s*(\[[\s\S]*?\]);/);
    if (trendMoney) {
      try {
        const rows = JSON.parse(trendMoney[1]) as [number, number][];
        for (const row of rows) {
          if (!Array.isArray(row) || typeof row[0] !== "number") continue;
          const date = new Date(row[0] + 8 * 3600 * 1000).toISOString().slice(0, 10);
          points.push({ date, nav: 1, cumulativeNav: 1, changePercent: 0 });
        }
      } catch (error) {
        log.warn("货币基金收益解析失败", { error: String(error) });
      }
    }
  }
  const byDate = new Map<string, FundNavSourcePoint>();
  for (const point of points) byDate.set(point.date, point);
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** 拉取完整历史净值（用于新基金首次回填/长期停机后的补齐），一次请求。 */
export async function fetchFullNavHistory(code: string, assetClass?: FundAssetClass): Promise<FundNavSourcePoint[]> {
  const response = await request(`${EASTMONEY_PINGZHONG}${encodeURIComponent(code)}.js`, {
    Referer: `https://fund.eastmoney.com/${code}.html`,
  });
  const text = await response.text();
  const points = parsePingzhongData(text, assetClass);
  if (!points.length) {
    // 部分基金没有 pingzhongdata（或结构变化），回退到分页接口。
    const pages: FundNavSourcePoint[] = [];
    for (let page = 1; page <= 25; page += 1) {
      const url = `${EASTMONEY_HISTORY}?fundCode=${encodeURIComponent(code)}&pageIndex=${page}&pageSize=20`;
      const pageResponse = await request(url, { Referer: "https://fundf10.eastmoney.com/" });
      const payload = await pageResponse.json() as LsjzPayload;
      const rows = payload.Data?.LSJZList ?? [];
      const mapped = rows.map((item) => toPoint(item, assetClass)).filter((item): item is FundNavSourcePoint => item !== null);
      pages.push(...mapped);
      if (rows.length < 20) break;
    }
    const byDate = new Map<string, FundNavSourcePoint>();
    for (const point of pages) byDate.set(point.date, point);
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  }
  // 限制体量：只保留最近约 12 年（覆盖绝大多数定投回测/计划补执行需求）。
  return points.filter((point) => point.date >= "2014-01-01");
}

import { and, eq, gte, lte, sql } from "drizzle-orm";
import { FUND_ASSET_CLASS_LABELS, type FundAssetClass } from "@trader/shared/contracts/fund";
import type {
  FundBacktestFundOption,
  FundBacktestInput,
  FundBacktestResult,
} from "@trader/shared/contracts/backtest";
import { calculateFundDcaBacktest } from "@trader/shared/backtest";
import { fundNavHistory, funds } from "../db/schema";
import { getDb } from "./queries/connection";
import { ensureCumulativeNavHistory, shanghaiToday } from "./fund-service";
import { log } from "./lib/logger";

export async function listBacktestFunds(): Promise<FundBacktestFundOption[]> {
  const db = getDb();
  const [fundRows, historyRows] = await Promise.all([
    db.select({
      code: funds.code,
      name: funds.name,
      category: funds.category,
      assetClass: funds.assetClass,
    }).from(funds).orderBy(funds.code),
    db.select({
      fundCode: fundNavHistory.fundCode,
      navStart: sql<string>`min(${fundNavHistory.date})`,
      navEnd: sql<string>`max(${fundNavHistory.date})`,
      navCount: sql<number>`count(*)`,
    }).from(fundNavHistory).groupBy(fundNavHistory.fundCode),
  ]);
  const historyByCode = new Map(historyRows.map((row) => [row.fundCode, row]));
  return fundRows.flatMap((fund) => {
    const history = historyByCode.get(fund.code);
    if (!history || Number(history.navCount) <= 0) return [];
    const assetClass = fund.assetClass as FundAssetClass;
    return [{
      code: fund.code,
      name: fund.name,
      category: fund.category,
      assetClass,
      assetClassLabel: FUND_ASSET_CLASS_LABELS[assetClass],
      navStart: history.navStart,
      navEnd: history.navEnd,
      navCount: Number(history.navCount),
    }];
  });
}

export async function runFundBacktest(input: FundBacktestInput): Promise<FundBacktestResult> {
  if (input.endDate > shanghaiToday()) throw new Error("结束日期不能晚于今天");
  const db = getDb();
  const [fund] = await db.select().from(funds).where(eq(funds.code, input.fundCode)).limit(1);
  if (!fund) throw new Error("基金不存在，请先在资产配置中添加基金");

  try {
    await ensureCumulativeNavHistory(input.fundCode);
  } catch (error) {
    log.warn("回测前补齐累计净值失败，使用现有净值", { code: input.fundCode, error: error instanceof Error ? error.message : String(error) });
  }

  const rows = await db.select({
    date: fundNavHistory.date,
    nav: fundNavHistory.nav,
    cumulativeNav: fundNavHistory.cumulativeNav,
  }).from(fundNavHistory).where(and(
    eq(fundNavHistory.fundCode, input.fundCode),
    gte(fundNavHistory.date, input.startDate),
    lte(fundNavHistory.date, input.endDate),
  )).orderBy(fundNavHistory.date);

  const result = calculateFundDcaBacktest(input, rows.map((row) => ({
    date: row.date,
    unitNav: row.nav,
    cumulativeNav: row.cumulativeNav,
  })));
  return { ...result, fundName: fund.name };
}

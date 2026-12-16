import { eq, sql } from "drizzle-orm";
import type { CashAccount, CashAccountCalibrateInput } from "@trader/shared/contracts/cash";
import { cashAccounts, type CashAccountRow } from "../db/schema";
import { getDb } from "./queries/connection";

type DbClient = ReturnType<typeof getDb>;
type TxClient = Parameters<Parameters<DbClient["transaction"]>[0]>[0];
export type CashExecutor = DbClient | TxClient;

function iso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function cashAccountRowToAccount(row: CashAccountRow): CashAccount {
  return {
    balance: row.balance,
    calibratedAt: iso(row.calibratedAt),
    updatedAt: iso(row.updatedAt),
  };
}

export async function getCashAccount(userId: number): Promise<CashAccount> {
  const [row] = await getDb().select().from(cashAccounts).where(eq(cashAccounts.userId, userId)).limit(1);
  return row ? cashAccountRowToAccount(row) : { balance: 0, calibratedAt: null, updatedAt: null };
}

export async function calibrateCashAccount(userId: number, input: CashAccountCalibrateInput): Promise<CashAccount> {
  const db = getDb();
  const now = new Date();
  await db.insert(cashAccounts).values({
    userId,
    balance: input.balance,
    calibratedAt: now,
    updatedAt: now,
  }).onDuplicateKeyUpdate({
    set: {
      balance: input.balance,
      calibratedAt: now,
      updatedAt: now,
    },
  });
  const [row] = await db.select().from(cashAccounts).where(eq(cashAccounts.userId, userId)).limit(1);
  if (!row) throw new Error("现金账户保存失败");
  return cashAccountRowToAccount(row);
}

/** 定投扣款传负数，撤销/重置退款传正数。 */
export async function applyCashDelta(executor: CashExecutor, userId: number, delta: number): Promise<void> {
  if (!delta) return;
  await executor.insert(cashAccounts).values({
    userId,
    balance: delta,
    updatedAt: new Date(),
  }).onDuplicateKeyUpdate({
    set: {
      balance: sql`${cashAccounts.balance} + ${delta}`,
      updatedAt: new Date(),
    },
  });
}

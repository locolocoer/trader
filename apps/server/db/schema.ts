import {
  mysqlTable,
  serial,
  varchar,
  longtext,
  timestamp,
  mysqlEnum,
  text,
  bigint,
  int,
  double,
  boolean,
  uniqueIndex,
  index,
} from "drizzle-orm/mysql-core";

export const marketSnapshots = mysqlTable("market_snapshots", {
  id: serial("id").primaryKey(),
  snapshotKey: varchar("snapshot_key", { length: 32 }).notNull().unique(),
  payload: longtext("payload").notNull(),
  fetchedAt: timestamp("fetched_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const users = mysqlTable("users", {
  id: serial("id").primaryKey(),
  unionId: varchar("unionId", { length: 255 }).notNull().unique(),
  name: varchar("name", { length: 255 }),
  email: varchar("email", { length: 320 }),
  avatar: text("avatar"),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt")
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
  lastSignInAt: timestamp("lastSignInAt").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

/**
 * 基金主数据：按 6 位基金代码识别一只基金，资产分类可细分到宽基/行业/债券/商品等。
 */
export const funds = mysqlTable("funds", {
  id: serial("id").primaryKey(),
  code: varchar("code", { length: 16 }).notNull().unique(),
  name: varchar("name", { length: 120 }).notNull(),
  assetClass: varchar("asset_class", { length: 40 }).notNull().default("other"),
  allocationKey: varchar("allocation_key", { length: 16 }),
  category: varchar("category", { length: 80 }).notNull().default(""),
  company: varchar("company", { length: 120 }),
  currency: varchar("currency", { length: 8 }).notNull().default("CNY"),
  navSource: varchar("nav_source", { length: 40 }).notNull().default("eastmoney"),
  latestNav: double("latest_nav"),
  navDate: varchar("nav_date", { length: 10 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
});

export type FundRow = typeof funds.$inferSelect;

/** 基金历史净值（每个基金每个交易日一条）。 */
export const fundNavHistory = mysqlTable("fund_nav_history", {
  id: serial("id").primaryKey(),
  fundCode: varchar("fund_code", { length: 16 }).notNull(),
  date: varchar("date", { length: 10 }).notNull(),
  nav: double("nav").notNull(),
  cumulativeNav: double("cumulative_nav"),
  changePercent: double("change_percent"),
  fetchedAt: timestamp("fetched_at").notNull().defaultNow(),
}, (table) => [
  uniqueIndex("fund_nav_code_date_unique").on(table.fundCode, table.date),
  index("fund_nav_date_idx").on(table.date),
]);

export type FundNavRow = typeof fundNavHistory.$inferSelect;

/** 用户设定的基金定投计划。 */
export const fundPlans = mysqlTable("fund_plans", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number", unsigned: true }).notNull(),
  fundCode: varchar("fund_code", { length: 16 }).notNull(),
  amount: double("amount").notNull(),
  frequency: varchar("frequency", { length: 16 }).notNull(),
  weekday: int("weekday", { unsigned: true }),
  dayOfMonth: int("day_of_month", { unsigned: true }),
  startDate: varchar("start_date", { length: 10 }).notNull(),
  endDate: varchar("end_date", { length: 10 }),
  enabled: boolean("enabled").notNull().default(true),
  autoExecute: boolean("auto_execute").notNull().default(true),
  platform: varchar("platform", { length: 60 }),
  note: varchar("note", { length: 120 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  index("fund_plans_user_idx").on(table.userId),
  index("fund_plans_fund_idx").on(table.fundCode),
]);

export type FundPlanRow = typeof fundPlans.$inferSelect;

/** 基金交易账本；source=plan 的记录由定投计划自动生成。 */
export const fundTransactions = mysqlTable("fund_transactions", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number", unsigned: true }).notNull(),
  fundCode: varchar("fund_code", { length: 16 }).notNull(),
  planId: bigint("plan_id", { mode: "number", unsigned: true }),
  scheduledDate: varchar("scheduled_date", { length: 10 }),
  date: varchar("date", { length: 10 }).notNull(),
  kind: varchar("kind", { length: 8 }).notNull(),
  amount: double("amount").notNull(),
  shares: double("shares").notNull(),
  nav: double("nav").notNull(),
  fee: double("fee").notNull().default(0),
  platform: varchar("platform", { length: 60 }),
  note: varchar("note", { length: 120 }),
  source: varchar("source", { length: 8 }).notNull().default("manual"),
  /** 该笔定投交易是否已自动从现金账户扣款；历史旧交易保持 false。 */
  cashApplied: boolean("cash_applied").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("fund_tx_user_idx").on(table.userId),
  index("fund_tx_fund_idx").on(table.fundCode),
  index("fund_tx_date_idx").on(table.date),
  uniqueIndex("fund_tx_plan_schedule_unique").on(table.planId, table.scheduledDate, table.kind),
]);

export type FundTransactionRow = typeof fundTransactions.$inferSelect;

/** 被撤销的定投期次；定时任务不会再为这些 planId + scheduledDate 补记买入。 */
export const fundPlanSkips = mysqlTable("fund_plan_skips", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number", unsigned: true }).notNull(),
  planId: bigint("plan_id", { mode: "number", unsigned: true }).notNull(),
  scheduledDate: varchar("scheduled_date", { length: 10 }).notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("fund_plan_skip_user_idx").on(table.userId),
  uniqueIndex("fund_plan_skip_plan_date_unique").on(table.planId, table.scheduledDate),
]);

export type FundPlanSkipRow = typeof fundPlanSkips.$inferSelect;

/**
 * 已发起但份额尚未确认的定投订单。金额创建时已从现金账户扣除，
 * 等可用净值公布后转为 fund_transactions 并删除此记录。
 */
export const fundPlanPendingOrders = mysqlTable("fund_plan_pending_orders", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number", unsigned: true }).notNull(),
  planId: bigint("plan_id", { mode: "number", unsigned: true }).notNull(),
  fundCode: varchar("fund_code", { length: 16 }).notNull(),
  scheduledDate: varchar("scheduled_date", { length: 10 }).notNull(),
  amount: double("amount").notNull(),
  platform: varchar("platform", { length: 60 }),
  note: varchar("note", { length: 120 }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("fund_pending_user_idx").on(table.userId),
  index("fund_pending_fund_idx").on(table.fundCode),
  uniqueIndex("fund_pending_plan_date_unique").on(table.planId, table.scheduledDate),
]);

export type FundPlanPendingOrderRow = typeof fundPlanPendingOrders.$inferSelect;

/** 用户级现金账户：只记录余额和校准时间，定投执行/退回时自动调整余额。 */
export const cashAccounts = mysqlTable("cash_accounts", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number", unsigned: true }).notNull(),
  balance: double("balance").notNull().default(0),
  calibratedAt: timestamp("calibrated_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  uniqueIndex("cash_account_user_unique").on(table.userId),
]);

export type CashAccountRow = typeof cashAccounts.$inferSelect;

/** 每日报告的发送尝试记录，用于展示状态和避免同一天重复自动发送。 */
export const dailyReportLogs = mysqlTable("daily_report_logs", {
  id: serial("id").primaryKey(),
  userId: bigint("user_id", { mode: "number", unsigned: true }).notNull(),
  reportDate: varchar("report_date", { length: 10 }).notNull(),
  recipient: varchar("recipient", { length: 320 }).notNull(),
  kind: varchar("kind", { length: 16 }).notNull(),
  status: varchar("status", { length: 16 }).notNull(),
  messageId: varchar("message_id", { length: 255 }),
  error: varchar("error", { length: 500 }),
  attemptedAt: timestamp("attempted_at").notNull().defaultNow(),
  sentAt: timestamp("sent_at"),
}, (table) => [
  index("daily_report_user_date_idx").on(table.userId, table.reportDate),
]);

export type DailyReportLogRow = typeof dailyReportLogs.$inferSelect;

import { z } from "zod";
import { createRouter, publicQuery } from "./middleware";
import { getDashboardQuotes, getIntradaySnapshot, getMarketHistory, getMarketSnapshot, getPenetrationSnapshot } from "./market";
import { getIntelligence } from "./news";
import { getTradingAssistant } from "./trading-assistant";
import { authRouter } from "./auth-router";
import { portfolioRouter } from "./portfolio-router";
import { getQuantPaperDashboard, resolvePaperUserId } from "./quant-paper";
import { fundRouter } from "./fund-router";

export const appRouter = createRouter({
  ping: publicQuery.query(() => ({ ok: true, ts: Date.now() })),
  auth: authRouter,
  portfolio: portfolioRouter,
  fund: fundRouter,
  quantPaper: createRouter({
    // 模拟盘为虚拟账户：未登录时回落到固定账户，不再要求先登录/初始化
    dashboard: publicQuery.query(async ({ ctx }) =>
      getQuantPaperDashboard(await resolvePaperUserId(ctx.user?.id)),
    ),
    refresh: publicQuery.mutation(async ({ ctx }) =>
      getQuantPaperDashboard(await resolvePaperUserId(ctx.user?.id), true),
    ),
  }),
  market: createRouter({
    snapshot: publicQuery
      .input(z.object({ force: z.boolean().default(false) }))
      .query(({ input }) => getMarketSnapshot(input.force)),
    quotes: publicQuery.query(() => getDashboardQuotes()),
    penetration: publicQuery.query(() => getPenetrationSnapshot()),
    intraday: publicQuery
      .input(z.object({ asset: z.enum(["csi300", "nasdaq", "sp500", "dividend"]) }))
      .query(({ input }) => getIntradaySnapshot(input.asset)),
    history: publicQuery
      .input(z.object({ asset: z.enum(["csi300", "nasdaq", "sp500", "dividend", "vix", "vxn"]) }))
      .query(({ input }) => getMarketHistory(input.asset)),
  }),
  intelligence: createRouter({
    snapshot: publicQuery
      .input(z.object({ force: z.boolean().default(false) }))
      .query(({ input }) => getIntelligence(input.force)),
  }),
  tradingAssistant: createRouter({
    snapshot: publicQuery
      .input(z.object({ force: z.boolean().default(false) }))
      .query(({ input }) => getTradingAssistant(input.force)),
    refresh: publicQuery.mutation(() => getTradingAssistant(true)),
  }),
});

export type AppRouter = typeof appRouter;

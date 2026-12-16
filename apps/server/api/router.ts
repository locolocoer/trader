import { z } from "zod";
import { createRouter, publicQuery } from "./middleware";
import { getDashboardQuotes, getIntradaySnapshot, getMarketHistory } from "./market";
import { authRouter } from "./auth-router";
import { fundRouter } from "./fund-router";
import { legacyRouter } from "./legacy-router";

export const appRouter = createRouter({
  ping: publicQuery.query(() => ({ ok: true, ts: Date.now() })),

  auth: authRouter,
  fund: fundRouter,

  market: createRouter({
    quotes: publicQuery.query(() => getDashboardQuotes()),
    intraday: publicQuery
      .input(z.object({ asset: z.enum(["csi300", "nasdaq", "sp500", "dividend"]) }))
      .query(({ input }) => getIntradaySnapshot(input.asset)),
    history: publicQuery
      .input(z.object({ asset: z.enum(["csi300", "nasdaq", "sp500", "dividend", "vix", "vxn"]) }))
      .query(({ input }) => getMarketHistory(input.asset)),
  }),

  /** 旧版持仓与历史收益只读保留，不迁移到基金账本。 */
  legacy: legacyRouter,
});

export type AppRouter = typeof appRouter;

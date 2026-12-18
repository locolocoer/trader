import { z } from "zod";
import { createRouter, publicQuery } from "./middleware";
import { getDashboardQuotes, getIntradaySnapshot, getMarketHistory } from "./market";
import { authRouter } from "./auth-router";
import { backtestRouter } from "./backtest-router";
import { cashRouter } from "./cash-router";
import { fundRouter } from "./fund-router";
import { reportRouter } from "./report-router";

export const appRouter = createRouter({
  ping: publicQuery.query(() => ({ ok: true, ts: Date.now() })),

  auth: authRouter,
  backtest: backtestRouter,
  cash: cashRouter,
  fund: fundRouter,
  report: reportRouter,

  market: createRouter({
    quotes: publicQuery.query(() => getDashboardQuotes()),
    intraday: publicQuery
      .input(z.object({ asset: z.enum(["csi300", "nasdaq", "sp500", "dividend"]) }))
      .query(({ input }) => getIntradaySnapshot(input.asset)),
    history: publicQuery
      .input(z.object({ asset: z.enum(["csi300", "nasdaq", "sp500", "dividend", "vix", "vxn"]) }))
      .query(({ input }) => getMarketHistory(input.asset)),
  }),
});

export type AppRouter = typeof appRouter;

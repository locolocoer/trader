import { fundBacktestInputSchema } from "@trader/shared/contracts/backtest";
import { authedQuery, createRouter } from "./middleware";
import { listBacktestFunds, runFundBacktest } from "./backtest-service";

export const backtestRouter = createRouter({
  funds: authedQuery.query(() => listBacktestFunds()),
  run: authedQuery
    .input(fundBacktestInputSchema)
    .query(({ input }) => runFundBacktest(input)),
});

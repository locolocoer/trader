import { cashAccountCalibrateInputSchema } from "@trader/shared/contracts/cash";
import { authedQuery, createRouter } from "./middleware";
import { calibrateCashAccount, getCashAccount } from "./cash-service";

export const cashRouter = createRouter({
  get: authedQuery.query(({ ctx }) => getCashAccount(ctx.user.id)),
  calibrate: authedQuery
    .input(cashAccountCalibrateInputSchema)
    .mutation(({ ctx, input }) => calibrateCashAccount(ctx.user.id, input)),
});

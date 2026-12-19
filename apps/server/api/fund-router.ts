import { z } from "zod";
import {
  fundAllocationInputSchema,
  fundManualTransactionInputSchema,
  fundOpeningPositionInputSchema,
  fundOpeningPositionsInputSchema,
  fundPlanInputSchema,
  fundResolveInputSchema,
  fundTransactionDeleteInputSchema,
} from "@trader/shared/contracts/fund";
import { authedQuery, createRouter } from "./middleware";
import { getFundEstimates } from "./fund-estimates";
import {
  addManualFundTransaction,
  createFundOpeningPosition,
  createFundOpeningPositions,
  createFundPlan,
  deleteFundPlan,
  deleteManualFundTransaction,
  getFundAudit,
  getFundDashboard,
  refreshFundData,
  resetFundPlan,
  resolveFund,
  setFundAllocation,
  updateFundPlan,
} from "./fund-service";

export const fundRouter = createRouter({
  dashboard: authedQuery.query(({ ctx }) => getFundDashboard(ctx.user.id)),
  estimates: authedQuery.query(({ ctx }) => getFundEstimates(ctx.user.id)),
  audit: authedQuery.query(({ ctx }) => getFundAudit(ctx.user.id)),
  resolve: authedQuery
    .input(fundResolveInputSchema)
    .mutation(({ input }) => resolveFund(input.code)),
  refresh: authedQuery.mutation(async ({ ctx }) => {
    await refreshFundData(ctx.user.id);
    return getFundDashboard(ctx.user.id);
  }),
  setAllocation: authedQuery
    .input(fundAllocationInputSchema)
    .mutation(async ({ input }) => {
      await setFundAllocation(input.code, input.allocationKey);
      return { ok: true };
    }),
  plan: createRouter({
    create: authedQuery
      .input(fundPlanInputSchema)
      .mutation(({ ctx, input }) => createFundPlan(ctx.user.id, input)),
    update: authedQuery
      .input(z.object({
        id: z.number().int().positive(),
        plan: fundPlanInputSchema,
      }))
      .mutation(async ({ ctx, input }) => {
        await updateFundPlan(ctx.user.id, input.id, input.plan);
        return { ok: true };
      }),
  delete: authedQuery
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      await deleteFundPlan(ctx.user.id, input.id);
      return { ok: true };
    }),
  reset: authedQuery
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ ctx, input }) => {
      await resetFundPlan(ctx.user.id, input.id);
      return { ok: true };
    }),
  }),
  transaction: createRouter({
    add: authedQuery
      .input(fundManualTransactionInputSchema)
      .mutation(({ ctx, input }) => addManualFundTransaction(ctx.user.id, input)),
    delete: authedQuery
      .input(fundTransactionDeleteInputSchema)
      .mutation(async ({ ctx, input }) => {
        await deleteManualFundTransaction(ctx.user.id, input.id);
        return { ok: true };
      }),
  }),
  opening: createRouter({
    create: authedQuery
      .input(fundOpeningPositionInputSchema)
      .mutation(({ ctx, input }) => createFundOpeningPosition(ctx.user.id, input)),
    createMany: authedQuery
      .input(fundOpeningPositionsInputSchema)
      .mutation(({ ctx, input }) => createFundOpeningPositions(ctx.user.id, input)),
  }),
});

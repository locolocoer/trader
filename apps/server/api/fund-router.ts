import { z } from "zod";
import {
  fundAllocationInputSchema,
  fundImportLegacyInputSchema,
  fundManualTransactionInputSchema,
  fundPlanInputSchema,
  fundResolveInputSchema,
  fundTransactionDeleteInputSchema,
} from "@trader/shared/contracts/fund";
import { authedQuery, createRouter } from "./middleware";
import {
  addManualFundTransaction,
  createFundPlan,
  deleteFundPlan,
  deleteManualFundTransaction,
  getFundDashboard,
  importLegacyCategory,
  refreshFundData,
  resolveFund,
  setFundAllocation,
  updateFundPlan,
} from "./fund-service";

export const fundRouter = createRouter({
  dashboard: authedQuery.query(({ ctx }) => getFundDashboard(ctx.user.id)),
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
  importLegacy: authedQuery
    .input(fundImportLegacyInputSchema)
    .mutation(({ ctx, input }) => importLegacyCategory(ctx.user.id, input.categoryKey, input.code, input.amount)),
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
});

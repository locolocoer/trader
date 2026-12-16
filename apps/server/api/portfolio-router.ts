import { z } from "zod";
import { portfolioPayloadSchema } from "@trader/shared/contracts/portfolio";
import { authedQuery, createRouter } from "./middleware";
import { findPortfolioByUser, savePortfolioForUser } from "./queries/portfolio";

export const portfolioRouter = createRouter({
  get: authedQuery.query(({ ctx }) => findPortfolioByUser(ctx.user.id)),
  save: authedQuery.input(z.object({
    expectedRevision: z.number().int().min(0),
    payload: portfolioPayloadSchema,
  })).mutation(({ ctx, input }) => savePortfolioForUser(
    ctx.user.id,
    input.payload,
    input.expectedRevision,
  )),
});

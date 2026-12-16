import { authedQuery, createRouter } from "./middleware";
import { findPortfolioByUser } from "./queries/portfolio";
import type { LegacySnapshot } from "@trader/shared/api";

/** 旧版持仓/收益数据只读接口；不提供保存。 */
export const legacyRouter = createRouter({
  get: authedQuery.query(async ({ ctx }): Promise<LegacySnapshot | null> => {
    const snapshot = await findPortfolioByUser(ctx.user.id);
    if (!snapshot) return null;
    return {
      payload: snapshot.payload,
      revision: snapshot.revision,
      updatedAt: snapshot.updatedAt instanceof Date ? snapshot.updatedAt.toISOString() : String(snapshot.updatedAt),
    };
  }),
});

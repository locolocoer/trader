import { authedQuery, createRouter } from "./middleware";
import { getDailyReportStatus, sendDailyReportNow } from "./daily-report-service";

export const reportRouter = createRouter({
  status: authedQuery.query(({ ctx }) => getDailyReportStatus(ctx.user.id)),
  sendNow: authedQuery.mutation(({ ctx }) => sendDailyReportNow(ctx.user.id)),
});

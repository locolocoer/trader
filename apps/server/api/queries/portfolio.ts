import { and, eq } from "drizzle-orm";
import { portfolioStates } from "../../db/schema";
import { portfolioPayloadSchema, serializePortfolioPayload, type PortfolioPayload, type PortfolioSnapshot } from "@trader/shared/contracts/portfolio";
import { getDb } from "./connection";

type PortfolioRow = typeof portfolioStates.$inferSelect;

function toSnapshot(row: PortfolioRow): PortfolioSnapshot {
  return {
    payload: portfolioPayloadSchema.parse(JSON.parse(row.payload)),
    revision: row.revision,
    updatedAt: row.updatedAt,
  };
}

export type SavePortfolioResult =
  | { status: "saved"; snapshot: PortfolioSnapshot }
  | { status: "conflict"; snapshot: PortfolioSnapshot | null };

export async function findPortfolioByUser(userId: number): Promise<PortfolioSnapshot | null> {
  const [row] = await getDb().select().from(portfolioStates)
    .where(eq(portfolioStates.userId, userId)).limit(1);
  return row ? toSnapshot(row) : null;
}

export async function savePortfolioForUser(
  userId: number,
  payload: PortfolioPayload,
  expectedRevision: number,
): Promise<SavePortfolioResult> {
  return getDb().transaction(async (tx) => {
    const [existing] = await tx.select().from(portfolioStates)
      .where(eq(portfolioStates.userId, userId)).limit(1).for("update");

    if (!existing) {
      if (expectedRevision !== 0) return { status: "conflict", snapshot: null };
      const now = new Date();
      await tx.insert(portfolioStates).values({
        userId,
        payload: JSON.stringify(payload),
        revision: 1,
        createdAt: now,
        updatedAt: now,
      });
      return { status: "saved", snapshot: { payload, revision: 1, updatedAt: now } };
    }

    const snapshot = toSnapshot(existing);
    // 两端保存了相同内容时直接确认当前云端版本，不制造冲突或空版本。
    if (serializePortfolioPayload(snapshot.payload) === serializePortfolioPayload(payload)) {
      return { status: "saved", snapshot };
    }

    if (existing.revision !== expectedRevision) {
      return { status: "conflict", snapshot };
    }

    const now = new Date();
    const revision = existing.revision + 1;
    const result = await tx.update(portfolioStates).set({
      payload: JSON.stringify(payload),
      revision,
      updatedAt: now,
    }).where(and(
      eq(portfolioStates.userId, userId),
      eq(portfolioStates.revision, expectedRevision),
    ));
    if (result[0].affectedRows !== 1) {
      return { status: "conflict", snapshot: toSnapshot(existing) };
    }
    return { status: "saved", snapshot: { payload, revision, updatedAt: now } };
  });
}

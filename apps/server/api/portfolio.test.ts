import { afterAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { portfolioStates } from "../db/schema";
import type { PortfolioPayload } from "@trader/shared/contracts/portfolio";
import { getDb } from "./queries/connection";
import { findPortfolioByUser, savePortfolioForUser } from "./queries/portfolio";

const primaryUser = 900_000_001;
const otherUser = 900_000_002;

const payload: PortfolioPayload = {
  holdings: { csi300: 1000, nasdaq: 5500, nasdaqOtc: 500, sp500: 800, dividend: 0, cash: 0, tech: 1500, bond: 1500, gold: 500 },
  surplus: 10000,
  riskPauses: { csi300: false, nasdaq: false, sp500: false, dividend: false, tech: false, bond: false, gold: false },
  performanceRecords: [{ date: "2026-01-01", totalValue: 11300, netFlow: 0, note: "基准" }],
  registrationEntries: [],
};

async function cleanup() {
  await getDb().delete(portfolioStates).where(inArray(portfolioStates.userId, [primaryUser, otherUser]));
}

afterAll(cleanup);

describe("账户组合云端同步", () => {
  it("首次上传后可由另一设备读取，并按修订号继续保存", async () => {
    await cleanup();
    const first = await savePortfolioForUser(primaryUser, payload, 0);
    expect(first.status).toBe("saved");
    expect(first.snapshot?.revision).toBe(1);

    const secondDevice = await findPortfolioByUser(primaryUser);
    expect(secondDevice?.payload).toEqual(payload);

    const changed = { ...payload, surplus: 12000 };
    const saved = await savePortfolioForUser(primaryUser, changed, secondDevice!.revision);
    expect(saved.status).toBe("saved");
    expect(saved.snapshot?.revision).toBe(2);
    expect((await findPortfolioByUser(primaryUser))?.payload.surplus).toBe(12000);
  });

  it("云端保存并读取多平台明细及审计快照", async () => {
    await cleanup();
    const zero = { csi300: 0, nasdaq: 0, nasdaqOtc: 0, sp500: 0, dividend: 0, cash: 0, tech: 0, bond: 0, gold: 0 };
    const platformPayload: PortfolioPayload = {
      ...payload,
      registrationEntries: [{
        id: "registration-browser-test-platform-cloud",
        createdAt: "2026-11-02T01:00:00.000Z",
        date: "2026-11-02",
        totalValue: 1187,
        netFlow: 180,
        assetFlows: { ...zero, nasdaq: 80, sp500: 100 },
        assetEarnings: { ...zero, nasdaq: 3, sp500: 4 },
        platformBreakdown: {
          nasdaq: [
            { id: "registration-browser-test-row-1", platform: "支付宝", netFlow: 50, earnings: 2 },
            { id: "registration-browser-test-row-2", platform: "微众银行", netFlow: 30, earnings: 1 },
          ],
          sp500: [{ id: "registration-browser-test-sp500-row", platform: "南方基金", netFlow: 100, earnings: 4 }],
        },
        note: "云端多平台测试",
        revisions: [{
          savedAt: "2026-11-02T01:00:00.000Z",
          date: "2026-11-02",
          totalValue: 1180,
          netFlow: 180,
          assetFlows: { ...zero, nasdaq: 80, sp500: 100 },
          assetEarnings: { ...zero, nasdaq: 0 },
          platformBreakdown: { nasdaq: [{ id: "registration-browser-test-old-row", platform: "支付宝", netFlow: 80, earnings: 0 }] },
          note: "修正前",
        }],
      }],
    };
    await savePortfolioForUser(primaryUser, platformPayload, 0);
    const restored = await findPortfolioByUser(primaryUser);
    expect(restored?.payload.registrationEntries[0].platformBreakdown?.nasdaq).toHaveLength(2);
    expect(restored?.payload.registrationEntries[0].platformBreakdown?.sp500?.[0]).toMatchObject({ platform: "南方基金", netFlow: 100, earnings: 4 });
    expect(restored?.payload.registrationEntries[0].revisions?.[0].platformBreakdown?.nasdaq?.[0].platform).toBe("支付宝");
  });

  it("相同内容即使修订号较旧也直接确认云端版本，不产生假冲突", async () => {
    await cleanup();
    await savePortfolioForUser(primaryUser, payload, 0);
    const reordered: PortfolioPayload = {
      registrationEntries: [],
      performanceRecords: payload.performanceRecords,
      riskPauses: { gold: false, bond: false, tech: false, sp500: false, dividend: false, nasdaq: false, csi300: false },
      surplus: 10000,
      holdings: { gold: 500, bond: 1500, tech: 1500, sp500: 800, dividend: 0, cash: 0, nasdaqOtc: 500, nasdaq: 5500, csi300: 1000 },
    };
    const repeated = await savePortfolioForUser(primaryUser, reordered, 0);
    expect(repeated.status).toBe("saved");
    expect(repeated.snapshot?.revision).toBe(1);
    expect((await findPortfolioByUser(primaryUser))?.revision).toBe(1);
  });

  it("拒绝旧设备静默覆盖新版本，且不同账户相互隔离", async () => {
    await cleanup();
    await savePortfolioForUser(primaryUser, payload, 0);
    await savePortfolioForUser(primaryUser, { ...payload, surplus: 12000 }, 1);

    const stale = await savePortfolioForUser(primaryUser, { ...payload, surplus: 8000 }, 1);
    expect(stale.status).toBe("conflict");
    expect(stale.snapshot?.payload.surplus).toBe(12000);
    expect((await findPortfolioByUser(primaryUser))?.payload.surplus).toBe(12000);

    expect(await findPortfolioByUser(otherUser)).toBeNull();
    await savePortfolioForUser(otherUser, { ...payload, surplus: 6000 }, 0);
    expect((await findPortfolioByUser(otherUser))?.payload.surplus).toBe(6000);
    expect((await findPortfolioByUser(primaryUser))?.payload.surplus).toBe(12000);
  });

  it("清理测试账户数据", async () => {
    await cleanup();
    expect(await getDb().select().from(portfolioStates).where(eq(portfolioStates.userId, primaryUser))).toEqual([]);
    expect(await findPortfolioByUser(otherUser)).toBeNull();
  });
});

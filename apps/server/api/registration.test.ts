import { describe, expect, it } from "vitest";
import { applyRegistrationEntryCorrection, applyRegistrationEntryCorrectionToEntries, calculateNextHoldings, calculateRegistrationTotals, EMPTY_ASSET_BREAKDOWN, mergeRegistrationRecord, reviseRegistrationEntry, type RegistrationEntry } from "@trader/shared/registration";
import type { AssetPerformanceBreakdown } from "@trader/shared/performance";
import { calculateMonthlyBaseContributions, subtractMonthlyNetFlows, type ExecutionValues } from "@trader/shared/strategy";

const amounts = (values: Partial<AssetPerformanceBreakdown>): AssetPerformanceBreakdown => ({
  ...EMPTY_ASSET_BREAKDOWN,
  ...values,
});

const existing = {
  date: "2026-10-24",
  totalValue: 11000,
  netFlow: 1000,
  assetFlows: amounts({ csi300: 600, nasdaq: 400 }),
  assetEarnings: amounts({ csi300: 10, nasdaq: -5 }),
  note: "上午定投",
};

describe("分资产统一登记", () => {
  it("分别累加同日各资产净出入和收益，并保留最新总市值", () => {
    const result = mergeRegistrationRecord({
      date: "2026-10-24",
      totalValue: 12000,
      netFlow: 500,
      assetFlows: amounts({ csi300: -100, nasdaqOtc: 600 }),
      assetEarnings: amounts({ csi300: 20, bond: 3 }),
      note: "下午调整",
    }, existing);

    expect(result.netFlow).toBe(1500);
    expect(result.totalValue).toBe(12000);
    expect(result.assetFlows).toEqual(amounts({ csi300: 500, nasdaq: 400, nasdaqOtc: 600 }));
    expect(result.assetEarnings).toEqual(amounts({ csi300: 30, nasdaq: -5, bond: 3 }));
    expect(result.note).toBe("上午定投；下午调整");
  });

  it("买入、赎回和盈亏逐资产联动持仓", () => {
    const result = calculateNextHoldings(
      amounts({ csi300: 1000, nasdaq: 2000, bond: 500 }),
      amounts({ csi300: 300, nasdaq: -500 }),
      amounts({ csi300: 12, nasdaq: -20, bond: 2 }),
    );
    expect(result).toEqual(amounts({ csi300: 1312, nasdaq: 1480, bond: 502 }));
  });

  it("新登记自动汇总外部净出入和登记后总市值", () => {
    const result = calculateRegistrationTotals(
      10000,
      amounts({ csi300: 1000, nasdaq: -200 }),
      amounts({ csi300: 30, gold: -10 }),
    );
    expect(result).toEqual({ totalValue: 10820, netFlow: 800 });
  });

  it("修改早期汇总记录时保留未分项差额", () => {
    const legacy = { date: "2026-10-23", totalValue: 11000, netFlow: 1000 };
    const result = calculateRegistrationTotals(
      99999,
      amounts({ csi300: 200 }),
      amounts({ csi300: 30 }),
      legacy,
    );
    expect(result).toEqual({ totalValue: 11230, netFlow: 1200 });
  });

  it("修改已有分项时只按分项差额调整汇总", () => {
    const result = calculateRegistrationTotals(
      99999,
      amounts({ csi300: 700, nasdaq: 400 }),
      amounts({ csi300: 15, nasdaq: -5 }),
      existing,
    );
    expect(result).toEqual({ totalValue: 11105, netFlow: 1100 });
  });

  it("修正某次审计登记时保留前快照并调整当日和后续市值", () => {
    const original: RegistrationEntry = {
      id: "entry-1", createdAt: "2026-10-24T01:00:00.000Z",
      date: "2026-10-24", totalValue: 900, netFlow: 1000,
      assetFlows: amounts({ csi300: 1000 }), assetEarnings: amounts({ csi300: -100 }), note: "原登记",
    };
    const corrected = reviseRegistrationEntry(original, {
      date: "2026-10-24", assetFlows: amounts({ csi300: 800 }),
      assetEarnings: amounts({ csi300: -114.38 }), note: "修正",
    }, "2026-10-24T02:00:00.000Z");
    expect(corrected.totalValue).toBeCloseTo(685.62);
    expect(corrected.netFlow).toBe(800);
    expect(corrected.revisions).toHaveLength(1);
    expect(corrected.revisions?.[0].assetEarnings.csi300).toBe(-100);

    const records = applyRegistrationEntryCorrection([
      { date: "2026-10-24", totalValue: 900, netFlow: 1000, assetFlows: original.assetFlows, assetEarnings: original.assetEarnings },
      { date: "2026-10-25", totalValue: 1000, netFlow: 0 },
    ], original, corrected);
    expect(records[0].totalValue).toBeCloseTo(685.62);
    expect(records[0].netFlow).toBe(800);
    expect(records[0].assetEarnings?.csi300).toBeCloseTo(-114.38);
    expect(records[1].totalValue).toBeCloseTo(785.62);

    const later: RegistrationEntry = {
      ...original,
      id: "entry-2",
      createdAt: "2026-10-24T03:00:00.000Z",
      totalValue: 1900,
    };
    const entries = applyRegistrationEntryCorrectionToEntries([original, later], original, corrected);
    expect(entries[0].totalValue).toBeCloseTo(685.62);
    expect(entries[1].totalValue).toBeCloseTo(1685.62);
  });

  it("同日登记保留逐平台明细，空明细的历史记录继续兼容", () => {
    const first = {
      ...existing,
      platformBreakdown: {
        csi300: [{ id: "broker-a", platform: "券商A", netFlow: 600, earnings: 10 }],
        nasdaq: [{ id: "alipay-a", platform: "支付宝", netFlow: 400, earnings: -5 }],
      },
    };
    const result = mergeRegistrationRecord({
      date: "2026-10-24",
      totalValue: 12000,
      netFlow: 80,
      assetFlows: amounts({ nasdaq: 80 }),
      assetEarnings: amounts({ nasdaq: 3 }),
      platformBreakdown: {
        nasdaq: [{ id: "broker-b", platform: "券商B", netFlow: 80, earnings: 3 }],
      },
    }, first);

    expect(result.assetFlows).toEqual(amounts({ csi300: 600, nasdaq: 480 }));
    expect(result.assetEarnings).toEqual(amounts({ csi300: 10, nasdaq: -2 }));
    expect(result.platformBreakdown?.nasdaq?.map((row) => row.id)).toEqual(["alipay-a", "broker-b"]);
    expect(mergeRegistrationRecord({ ...existing }, undefined).platformBreakdown).toBeUndefined();
  });

  it("修正平台行时保留前快照，并且不覆盖同日其他登记的平台明细", () => {
    const original: RegistrationEntry = {
      id: "entry-platform-1", createdAt: "2026-10-24T01:00:00.000Z",
      date: "2026-10-24", totalValue: 1105, netFlow: 100,
      assetFlows: amounts({ nasdaq: 100 }), assetEarnings: amounts({ nasdaq: 5 }), note: "两平台",
      platformBreakdown: {
        nasdaq: [
          { id: "platform-a", platform: "支付宝", netFlow: 70, earnings: 3 },
          { id: "platform-b", platform: "微众银行", netFlow: 30, earnings: 2 },
        ],
      },
    };
    const corrected = reviseRegistrationEntry(original, {
      date: original.date,
      assetFlows: amounts({ nasdaq: 120 }),
      assetEarnings: amounts({ nasdaq: -1 }),
      platformBreakdown: {
        nasdaq: [
          { id: "platform-a", platform: "支付宝", netFlow: 90, earnings: -4 },
          { id: "platform-b", platform: "微众银行", netFlow: 30, earnings: 3 },
        ],
      },
      note: "修正支付宝收益",
    }, "2026-10-24T02:00:00.000Z");
    expect(corrected.revisions?.[0].platformBreakdown).toEqual(original.platformBreakdown);
    expect(corrected.totalValue).toBe(1119);

    const laterRow = { id: "platform-c", platform: "券商", netFlow: 50, earnings: 1 };
    const records = applyRegistrationEntryCorrection([{
      date: "2026-10-24", totalValue: 1156, netFlow: 150,
      assetFlows: amounts({ nasdaq: 150 }), assetEarnings: amounts({ nasdaq: 6 }),
      platformBreakdown: { nasdaq: [...original.platformBreakdown!.nasdaq!, laterRow] },
    }], original, corrected);
    expect(records[0].totalValue).toBe(1170);
    expect(records[0].platformBreakdown?.nasdaq).toEqual([laterRow, ...corrected.platformBreakdown!.nasdaq!]);
  });
});

const executionAssets = [
  { key: "csi300", target: 5 },
  { key: "nasdaq", target: 45 },
  { key: "sp500", target: 10 },
  { key: "dividend", target: 5 },
  { key: "tech", target: 15 },
  { key: "bond", target: 15 },
  { key: "gold", target: 5 },
] as const;
const executionAmounts = (values: Partial<ExecutionValues> = {}): ExecutionValues => ({
  csi300: 0, nasdaq: 0, sp500: 0, dividend: 0, tech: 0, bond: 0, gold: 0, ...values,
});
const noOverweight = { csi300: false, nasdaq: false, sp500: false, dividend: false, tech: false, bond: false, gold: false };

describe("统一登记与本月执行计划联动", () => {
  it("黄金登记20元后原计划保持不变，待执行金额精确减少20元", () => {
    const before = calculateMonthlyBaseContributions(executionAssets, executionAmounts(), executionAmounts(), 10000, noOverweight);
    const goldFlow = executionAmounts({ gold: 20 });
    const after = calculateMonthlyBaseContributions(executionAssets, executionAmounts({ gold: 20 }), goldFlow, 10000, noOverweight);

    expect(before.gold).toBe(500);
    expect(after).toEqual(before);
    const remaining = subtractMonthlyNetFlows(after, goldFlow);
    expect(remaining.gold).toBe(480);
    expect(remaining.csi300).toBe(before.csi300);
    expect(Object.values(remaining).reduce((sum, value) => sum + value, 0)).toBe(9980);
  });

  it("赎回会增加同资产待执行额度，估值调整后再扣净出入", () => {
    const redemption = executionAmounts({ gold: -20 });
    const before = calculateMonthlyBaseContributions(executionAssets, executionAmounts({ gold: 20 }), executionAmounts(), 10000, noOverweight);
    const after = calculateMonthlyBaseContributions(executionAssets, executionAmounts(), redemption, 10000, noOverweight);
    expect(after).toEqual(before);
    expect(subtractMonthlyNetFlows(after, redemption).gold).toBe(before.gold + 20);

    const csiFlow = executionAmounts({ csi300: 20 });
    const adjusted = subtractMonthlyNetFlows(before, csiFlow, {
      csi300: 1.25, nasdaq: 1, sp500: 1, dividend: 1, tech: 1, bond: 1, gold: 1,
    });
    expect(adjusted.csi300).toBe(580);
  });

  it("标普500按10%生成基础计划，并扣减已登记净出入", () => {
    const before = calculateMonthlyBaseContributions(executionAssets, executionAmounts(), executionAmounts(), 10000, noOverweight);
    expect(before.sp500).toBe(1000);
    expect(before.nasdaq).toBe(4500);

    const sp500Flow = executionAmounts({ sp500: 200 });
    const after = calculateMonthlyBaseContributions(executionAssets, executionAmounts({ sp500: 200 }), sp500Flow, 10000, noOverweight);
    expect(after).toEqual(before);
    expect(subtractMonthlyNetFlows(after, sp500Flow).sp500).toBe(800);
  });

  it("现金仅登记统计，不改变七类投资资产的定投计划", () => {
    const before = calculateMonthlyBaseContributions(executionAssets, executionAmounts(), executionAmounts(), 10000, noOverweight);
    const after = calculateMonthlyBaseContributions(executionAssets, amounts({ cash: 20000 }), executionAmounts(), 10000, noOverweight);
    expect(after).toEqual(before);
    expect(Object.values(after).reduce((sum, value) => sum + value, 0)).toBe(10000);
    expect("cash" in after).toBe(false);
  });

  it("标普红利低波50按5%生成计划，沪深300同步降为5%", () => {
    const before = calculateMonthlyBaseContributions(executionAssets, executionAmounts(), executionAmounts(), 10000, noOverweight);
    expect(before.dividend).toBe(500);
    expect(before.csi300).toBe(500);
    expect(Object.values(before).reduce((sum, value) => sum + value, 0)).toBe(10000);

    const dividendFlow = executionAmounts({ dividend: 120.5 });
    const after = calculateMonthlyBaseContributions(executionAssets, executionAmounts({ dividend: 120.5 }), dividendFlow, 10000, noOverweight);
    expect(after).toEqual(before);
    expect(subtractMonthlyNetFlows(after, dividendFlow).dividend).toBe(379.5);
  });
});

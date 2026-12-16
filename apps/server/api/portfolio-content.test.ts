import { describe, expect, it } from "vitest";
import { portfolioVersionHash, serializePortfolioPayload, type PortfolioPayload } from "@trader/shared/contracts/portfolio";

const payload: PortfolioPayload = {
  holdings: { csi300: 1000, nasdaq: 5500, nasdaqOtc: 500, sp500: 0, dividend: 0, cash: 0, tech: 1500, bond: 1500, gold: 500 },
  surplus: 10000,
  riskPauses: { csi300: false, nasdaq: false, sp500: false, dividend: false, tech: false, bond: false, gold: false },
  performanceRecords: [],
  registrationEntries: [],
};

describe("组合同步内容比较", () => {
  it("忽略字段顺序和旧数据缺省的审计字段", () => {
    const reordered = {
      registrationEntries: [],
      performanceRecords: [],
      riskPauses: { gold: false, bond: false, tech: false, sp500: false, dividend: false, nasdaq: false, csi300: false },
      surplus: 10000,
      holdings: { gold: 500, bond: 1500, tech: 1500, nasdaqOtc: 500, sp500: 0, dividend: 0, cash: 0, nasdaq: 5500, csi300: 1000 },
    } satisfies PortfolioPayload;
    expect(serializePortfolioPayload(reordered)).toBe(serializePortfolioPayload(payload));

    const legacy = { ...reordered } as Partial<PortfolioPayload>;
    delete legacy.registrationEntries;
    expect(serializePortfolioPayload(legacy as PortfolioPayload)).toBe(serializePortfolioPayload(payload));

    const legacyWithoutNewAssets = JSON.parse(JSON.stringify(payload)) as {
      holdings: Record<string, number>;
      riskPauses: Record<string, boolean>;
    };
    delete legacyWithoutNewAssets.holdings.sp500;
    delete legacyWithoutNewAssets.holdings.dividend;
    delete legacyWithoutNewAssets.holdings.cash;
    delete legacyWithoutNewAssets.riskPauses.sp500;
    delete legacyWithoutNewAssets.riskPauses.dividend;
    expect(serializePortfolioPayload(legacyWithoutNewAssets as unknown as PortfolioPayload)).toBe(serializePortfolioPayload(payload));
  });

  it("保留有业务意义的记录顺序", () => {
    const first = { ...payload, performanceRecords: [
      { date: "2026-01-01", totalValue: 10000, netFlow: 10000 },
      { date: "2026-01-02", totalValue: 10100, netFlow: 0 },
    ] };
    const second = { ...first, performanceRecords: [...first.performanceRecords].reverse() };
    expect(serializePortfolioPayload(first)).not.toBe(serializePortfolioPayload(second));
  });

  it("相同业务内容生成相同的八位短哈希", () => {
    const reordered = {
      registrationEntries: [],
      performanceRecords: [],
      riskPauses: { gold: false, bond: false, tech: false, sp500: false, dividend: false, nasdaq: false, csi300: false },
      surplus: 10000,
      holdings: { gold: 500, bond: 1500, tech: 1500, nasdaqOtc: 500, sp500: 0, dividend: 0, cash: 0, nasdaq: 5500, csi300: 1000 },
    } satisfies PortfolioPayload;
    expect(portfolioVersionHash(reordered)).toBe(portfolioVersionHash(payload));
    expect(portfolioVersionHash(payload)).toMatch(/^[0-9a-f]{8}$/);
  });

  it("业务内容变化后短哈希随之变化", () => {
    const changed = { ...payload, holdings: { ...payload.holdings, csi300: 1000.01 } };
    expect(portfolioVersionHash(changed)).not.toBe(portfolioVersionHash(payload));
  });

  it("同步契约保留平台明细和修正前快照，旧记录缺省字段仍可解析", () => {
    const entry = {
      id: "entry-1", createdAt: "2026-10-24T01:00:00.000Z",
      date: "2026-10-24", totalValue: 1080, netFlow: 80,
      assetFlows: { ...payload.holdings, csi300: 0, nasdaq: 80, nasdaqOtc: 0, sp500: 0, dividend: 0, cash: 0, tech: 0, bond: 0, gold: 0 },
      assetEarnings: { csi300: 0, nasdaq: 3, nasdaqOtc: 0, sp500: 0, dividend: 0, cash: 0, tech: 0, bond: 0, gold: 0 },
      platformBreakdown: { nasdaq: [
        { id: "row-1", platform: "支付宝", netFlow: 50, earnings: 2 },
        { id: "row-2", platform: "微众银行", netFlow: 30, earnings: 1 },
      ] },
      note: "多平台",
      revisions: [],
    };
    const withPlatforms = { ...payload, registrationEntries: [entry] };
    const serialized = serializePortfolioPayload(withPlatforms);
    expect(serialized).toContain("微众银行");
    expect(serialized).toContain("platformBreakdown");
    expect(() => serializePortfolioPayload(payload)).not.toThrow();
  });
});

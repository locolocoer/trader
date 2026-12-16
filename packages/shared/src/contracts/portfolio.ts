import { z } from "zod";

const money = z.number().finite().min(0).max(1_000_000_000_000);
const flow = z.number().finite().min(-1_000_000_000_000).max(1_000_000_000_000);
const assetBreakdown = z.object({
  csi300: flow,
  nasdaq: flow,
  nasdaqOtc: flow,
  sp500: flow.default(0),
  dividend: flow.default(0),
  cash: flow.default(0),
  tech: flow,
  bond: flow,
  gold: flow,
});
const registrationPlatformEntry = z.object({
  id: z.string().min(1).max(80),
  platform: z.string().min(1).max(40),
  netFlow: flow,
  earnings: flow,
});
const registrationPlatformBreakdown = z.object({
  csi300: z.array(registrationPlatformEntry).max(100).optional(),
  nasdaq: z.array(registrationPlatformEntry).max(100).optional(),
  nasdaqOtc: z.array(registrationPlatformEntry).max(100).optional(),
  sp500: z.array(registrationPlatformEntry).max(100).optional(),
  dividend: z.array(registrationPlatformEntry).max(100).optional(),
  cash: z.array(registrationPlatformEntry).max(100).optional(),
  tech: z.array(registrationPlatformEntry).max(100).optional(),
  bond: z.array(registrationPlatformEntry).max(100).optional(),
  gold: z.array(registrationPlatformEntry).max(100).optional(),
});
const registrationRevision = z.object({
  savedAt: z.string().datetime(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  totalValue: money,
  netFlow: flow,
  assetFlows: assetBreakdown,
  assetEarnings: assetBreakdown,
  platformBreakdown: registrationPlatformBreakdown.optional(),
  note: z.string().max(60),
});
const registrationEntry = registrationRevision.omit({ savedAt: true }).extend({
  id: z.string().min(1).max(80),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime().optional(),
  revisions: z.array(registrationRevision).max(100).optional(),
});

export const portfolioPayloadSchema = z.object({
  holdings: z.object({
    csi300: money,
    nasdaq: money,
    nasdaqOtc: money,
    sp500: money.default(0),
    dividend: money.default(0),
    cash: money.default(0),
    tech: money,
    bond: money,
    gold: money,
  }),
  surplus: money,
  riskPauses: z.object({
    csi300: z.boolean(),
    nasdaq: z.boolean(),
    sp500: z.boolean().default(false),
    dividend: z.boolean().default(false),
    tech: z.boolean(),
    bond: z.boolean(),
    gold: z.boolean(),
  }),
  performanceRecords: z.array(z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    totalValue: money,
    netFlow: flow,
    assetFlows: assetBreakdown.optional(),
    assetEarnings: assetBreakdown.optional(),
    platformBreakdown: registrationPlatformBreakdown.optional(),
    note: z.string().max(60).optional(),
  })).max(5000),
  registrationEntries: z.array(registrationEntry).max(10000).default([]),
});

export type PortfolioPayload = z.infer<typeof portfolioPayloadSchema>;

function sortObjectKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortObjectKeys);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => [key, sortObjectKeys(item)]));
  }
  return value;
}

/** 同步比较只关注业务内容，不受字段顺序和旧数据缺省字段影响。 */
export function serializePortfolioPayload(payload: PortfolioPayload): string {
  return JSON.stringify(sortObjectKeys(portfolioPayloadSchema.parse(payload)));
}

/** 仅用于界面展示的内容短哈希；数字修订号仍专门负责并发控制。 */
export function serializedPortfolioVersionHash(serialized: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < serialized.length; index += 1) {
    hash ^= serialized.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export function portfolioVersionHash(payload: PortfolioPayload): string {
  return serializedPortfolioVersionHash(serializePortfolioPayload(payload));
}

export type PortfolioSnapshot = {
  payload: PortfolioPayload;
  revision: number;
  updatedAt: Date;
};

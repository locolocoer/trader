import type { AssetPerformanceBreakdown, DailyPerformanceRecord, PerformanceAssetKey, RegistrationPlatformBreakdown } from "./performance";

export const EMPTY_ASSET_BREAKDOWN: AssetPerformanceBreakdown = {
  csi300: 0,
  nasdaq: 0,
  nasdaqOtc: 0,
  sp500: 0,
  dividend: 0,
  cash: 0,
  tech: 0,
  bond: 0,
  gold: 0,
};

export function sumAssetBreakdown(breakdown?: AssetPerformanceBreakdown) {
  if (!breakdown) return 0;
  return Object.values(breakdown).reduce((sum, value) => sum + value, 0);
}

const assetKeys = Object.keys(EMPTY_ASSET_BREAKDOWN) as PerformanceAssetKey[];

export function clonePlatformBreakdown(breakdown?: RegistrationPlatformBreakdown) {
  if (!breakdown) return undefined;
  return Object.fromEntries(Object.entries(breakdown).map(([key, rows]) => [
    key,
    rows?.map((row) => ({ ...row })) ?? [],
  ])) as RegistrationPlatformBreakdown;
}

function mergePlatformBreakdowns(
  first?: RegistrationPlatformBreakdown,
  second?: RegistrationPlatformBreakdown,
) {
  if (!first && !second) return undefined;
  const merged = clonePlatformBreakdown(first) ?? {};
  assetKeys.forEach((key) => {
    if (second?.[key]?.length) merged[key] = [...(merged[key] ?? []), ...second[key].map((row) => ({ ...row }))];
  });
  return merged;
}

function correctPlatformBreakdown(
  record: DailyPerformanceRecord,
  original: RegistrationEntry,
  corrected: RegistrationEntry,
) {
  if (!record.platformBreakdown && !original.platformBreakdown && !corrected.platformBreakdown) return undefined;
  const result = clonePlatformBreakdown(record.platformBreakdown) ?? {};
  assetKeys.forEach((key) => {
    const originalIds = new Set((original.platformBreakdown?.[key] ?? []).map((row) => row.id));
    const remaining = (result[key] ?? []).filter((row) => !originalIds.has(row.id));
    const replacement = corrected.platformBreakdown?.[key] ?? [];
    if (remaining.length || replacement.length) {
      result[key] = [...remaining, ...replacement.map((row) => ({ ...row }))];
    } else {
      delete result[key];
    }
  });
  return result;
}

export function addAssetBreakdowns(
  first?: AssetPerformanceBreakdown,
  second?: AssetPerformanceBreakdown,
) {
  if (!first && !second) return undefined;
  return Object.fromEntries(Object.keys(EMPTY_ASSET_BREAKDOWN).map((key) => [
    key,
    (first?.[key as keyof AssetPerformanceBreakdown] ?? 0) +
      (second?.[key as keyof AssetPerformanceBreakdown] ?? 0),
  ])) as AssetPerformanceBreakdown;
}

export function calculateNextHoldings(
  holdings: AssetPerformanceBreakdown,
  flows: AssetPerformanceBreakdown,
  earnings: AssetPerformanceBreakdown,
) {
  return Object.fromEntries(Object.keys(EMPTY_ASSET_BREAKDOWN).map((key) => {
    const assetKey = key as keyof AssetPerformanceBreakdown;
    return [assetKey, holdings[assetKey] + flows[assetKey] + earnings[assetKey]];
  })) as AssetPerformanceBreakdown;
}

export function calculateRegistrationTotals(
  portfolioTotal: number,
  flows: AssetPerformanceBreakdown,
  earnings: AssetPerformanceBreakdown,
  editing?: DailyPerformanceRecord,
) {
  const flowTotal = sumAssetBreakdown(flows);
  const earningsTotal = sumAssetBreakdown(earnings);
  if (!editing) {
    return {
      totalValue: portfolioTotal + flowTotal + earningsTotal,
      netFlow: flowTotal,
    };
  }

  // Preserve any aggregate residual from records created before per-asset entry.
  const flowDelta = flowTotal - sumAssetBreakdown(editing.assetFlows);
  const earningsDelta = earningsTotal - sumAssetBreakdown(editing.assetEarnings);
  return {
    totalValue: editing.totalValue + flowDelta + earningsDelta,
    netFlow: editing.netFlow + flowDelta,
  };
}

export function mergeRegistrationRecord(
  draft: DailyPerformanceRecord,
  existing?: DailyPerformanceRecord,
): DailyPerformanceRecord {
  if (!existing) return draft;
  const notes = [existing.note?.trim(), draft.note?.trim()]
    .filter((note, index, all): note is string => Boolean(note) && all.indexOf(note) === index);
  return {
    ...draft,
    netFlow: existing.netFlow + draft.netFlow,
    assetFlows: addAssetBreakdowns(existing.assetFlows, draft.assetFlows),
    assetEarnings: addAssetBreakdowns(existing.assetEarnings, draft.assetEarnings),
    platformBreakdown: mergePlatformBreakdowns(existing.platformBreakdown, draft.platformBreakdown),
    note: notes.join("；").slice(0, 60),
  };
}

export type RegistrationEntryRevision = {
  savedAt: string;
  date: string;
  totalValue: number;
  netFlow: number;
  assetFlows: AssetPerformanceBreakdown;
  assetEarnings: AssetPerformanceBreakdown;
  platformBreakdown?: RegistrationPlatformBreakdown;
  note: string;
};

export type RegistrationEntry = Omit<RegistrationEntryRevision, "savedAt"> & {
  id: string;
  createdAt: string;
  updatedAt?: string;
  revisions?: RegistrationEntryRevision[];
};

export function subtractAssetBreakdowns(
  first?: AssetPerformanceBreakdown,
  second?: AssetPerformanceBreakdown,
) {
  return Object.fromEntries(Object.keys(EMPTY_ASSET_BREAKDOWN).map((key) => {
    const assetKey = key as keyof AssetPerformanceBreakdown;
    return [assetKey, (first?.[assetKey] ?? 0) - (second?.[assetKey] ?? 0)];
  })) as AssetPerformanceBreakdown;
}

export function reviseRegistrationEntry(
  original: RegistrationEntry,
  input: Pick<RegistrationEntry, "date" | "assetFlows" | "assetEarnings" | "platformBreakdown" | "note">,
  savedAt: string,
): RegistrationEntry {
  const flowDelta = sumAssetBreakdown(input.assetFlows) - sumAssetBreakdown(original.assetFlows);
  const earningsDelta = sumAssetBreakdown(input.assetEarnings) - sumAssetBreakdown(original.assetEarnings);
  const previous: RegistrationEntryRevision = {
    savedAt: original.updatedAt ?? original.createdAt,
    date: original.date,
    totalValue: original.totalValue,
    netFlow: original.netFlow,
    assetFlows: original.assetFlows,
    assetEarnings: original.assetEarnings,
    platformBreakdown: clonePlatformBreakdown(original.platformBreakdown),
    note: original.note,
  };
  return {
    ...original,
    ...input,
    totalValue: original.totalValue + flowDelta + earningsDelta,
    netFlow: sumAssetBreakdown(input.assetFlows),
    updatedAt: savedAt,
    revisions: [...(original.revisions ?? []), previous],
  };
}

export function applyRegistrationEntryCorrection(
  records: DailyPerformanceRecord[],
  original: RegistrationEntry,
  corrected: RegistrationEntry,
) {
  const flowDeltas = subtractAssetBreakdowns(corrected.assetFlows, original.assetFlows);
  const earningsDeltas = subtractAssetBreakdowns(corrected.assetEarnings, original.assetEarnings);
  const flowDelta = sumAssetBreakdown(flowDeltas);
  const totalDelta = flowDelta + sumAssetBreakdown(earningsDeltas);
  return records.map((record) => {
    if (record.date < original.date) return record;
    const shifted = { ...record, totalValue: record.totalValue + totalDelta };
    if (record.date !== original.date) return shifted;
    return {
      ...shifted,
      netFlow: record.netFlow + flowDelta,
      assetFlows: addAssetBreakdowns(record.assetFlows, flowDeltas),
      assetEarnings: addAssetBreakdowns(record.assetEarnings, earningsDeltas),
      platformBreakdown: correctPlatformBreakdown(record, original, corrected),
    };
  });
}

export function applyRegistrationEntryCorrectionToEntries(
  entries: RegistrationEntry[],
  original: RegistrationEntry,
  corrected: RegistrationEntry,
) {
  const totalDelta = corrected.totalValue - original.totalValue;
  return entries.map((entry) => {
    if (entry.id === original.id) return corrected;
    if (entry.createdAt > original.createdAt) {
      return { ...entry, totalValue: entry.totalValue + totalDelta };
    }
    return entry;
  });
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { portfolioVersionHash, serializePortfolioPayload, serializedPortfolioVersionHash, type PortfolioPayload, type PortfolioSnapshot } from "@trader/shared/contracts/portfolio";
import { trpc } from "@/providers/trpc";
import { useAuth } from "@/hooks/useAuth";

export type PortfolioSyncStatus = "local" | "loading" | "saving" | "synced" | "error" | "conflict";

function hasLocalContent(payload: PortfolioPayload) {
  return Object.values(payload.holdings).some((value) => value > 0) ||
    payload.performanceRecords.length > 0 ||
    payload.registrationEntries.length > 0 ||
    Object.values(payload.riskPauses).some(Boolean) ||
    payload.surplus !== 10000;
}

type LocalSyncMetadata = {
  revision: number;
  serialized: string;
  updatedAt: string;
};

const syncMetadataKey = (userId: number) => `multi-asset-portfolio-sync:${userId}`;

function readSyncMetadata(userId: number): LocalSyncMetadata | null {
  try {
    const value = JSON.parse(localStorage.getItem(syncMetadataKey(userId)) ?? "null");
    return value && Number.isInteger(value.revision) && value.revision >= 0 &&
      typeof value.serialized === "string" && typeof value.updatedAt === "string"
      ? value as LocalSyncMetadata
      : null;
  } catch { return null; }
}

function writeSyncMetadata(userId: number, snapshot: PortfolioSnapshot, serialized: string) {
  const metadata: LocalSyncMetadata = {
    revision: snapshot.revision,
    serialized,
    updatedAt: snapshot.updatedAt.toISOString(),
  };
  localStorage.setItem(syncMetadataKey(userId), JSON.stringify(metadata));
}

export function usePortfolioSync(
  payload: PortfolioPayload,
  applyPayload: (payload: PortfolioPayload) => void,
) {
  const { user, isAuthenticated, isLoading: authLoading, logout } = useAuth();
  const utils = trpc.useUtils();
  const saveMutation = trpc.portfolio.save.useMutation();
  const cloudQuery = trpc.portfolio.get.useQuery(undefined, {
    enabled: isAuthenticated,
    refetchInterval: isAuthenticated ? 15_000 : false,
    refetchOnWindowFocus: true,
    retry: 1,
  });

  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<PortfolioSyncStatus>("local");
  const [revision, setRevision] = useState(0);
  const [versionHash, setVersionHash] = useState("");
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [conflict, setConflict] = useState<PortfolioSnapshot | null>(null);
  const [saveCycle, setSaveCycle] = useState(0);

  const serialized = useMemo(() => serializePortfolioPayload(payload), [payload]);
  const payloadRef = useRef(payload);
  const serializedRef = useRef(serialized);
  const applyRef = useRef(applyPayload);
  const saveRef = useRef(saveMutation.mutateAsync);
  const readyRef = useRef(false);
  const revisionRef = useRef(0);
  const lastSyncedRef = useRef("");
  const inflightRef = useRef(false);
  const activeUserRef = useRef<number | null>(null);

  payloadRef.current = payload;
  serializedRef.current = serialized;
  applyRef.current = applyPayload;
  saveRef.current = saveMutation.mutateAsync;

  const updateRevision = useCallback((snapshot: PortfolioSnapshot, syncedSerialized = serializePortfolioPayload(snapshot.payload)) => {
    revisionRef.current = snapshot.revision;
    lastSyncedRef.current = syncedSerialized;
    setRevision(snapshot.revision);
    setVersionHash(serializedPortfolioVersionHash(syncedSerialized));
    setUpdatedAt(snapshot.updatedAt);
    if (activeUserRef.current !== null) writeSyncMetadata(activeUserRef.current, snapshot, syncedSerialized);
    utils.portfolio.get.setData(undefined, snapshot);
  }, [utils]);

  const adoptCloud = useCallback((snapshot: PortfolioSnapshot) => {
    updateRevision(snapshot);
    applyRef.current(snapshot.payload);
    readyRef.current = true;
    setReady(true);
    setConflict(null);
    setStatus("synced");
  }, [updateRevision]);

  useEffect(() => {
    const userId = user?.id ?? null;
    if (!isAuthenticated || userId === null) {
      activeUserRef.current = null;
      readyRef.current = false;
      revisionRef.current = 0;
      lastSyncedRef.current = "";
      inflightRef.current = false;
      setReady(false);
      setRevision(0);
      setVersionHash("");
      setUpdatedAt(null);
      setConflict(null);
      setStatus("local");
      return;
    }
    if (activeUserRef.current !== userId) {
      activeUserRef.current = userId;
      const metadata = readSyncMetadata(userId);
      readyRef.current = false;
      revisionRef.current = metadata?.revision ?? 0;
      lastSyncedRef.current = metadata?.serialized ?? "";
      setReady(false);
      setRevision(metadata?.revision ?? 0);
      setVersionHash(metadata ? serializedPortfolioVersionHash(metadata.serialized) : "");
      setUpdatedAt(null);
      setConflict(null);
      setStatus("loading");
      utils.portfolio.get.reset();
    }
  }, [isAuthenticated, user?.id, utils]);

  useEffect(() => {
    if (!isAuthenticated || authLoading || activeUserRef.current === null) return;
    if (cloudQuery.isError) {
      setStatus("error");
      return;
    }
    if (!cloudQuery.isSuccess || status === "conflict") return;
    const cloud = cloudQuery.data;

    if (!readyRef.current) {
      if (!cloud) {
        revisionRef.current = 0;
        // 空组合不需要先创建一个云端空版本；首次真实登记应从 v1 开始。
        lastSyncedRef.current = hasLocalContent(payloadRef.current) ? "" : serializedRef.current;
        if (activeUserRef.current !== null) localStorage.removeItem(syncMetadataKey(activeUserRef.current));
        setRevision(0);
        setVersionHash("");
        setUpdatedAt(null);
        readyRef.current = true;
        setReady(true);
        setStatus("synced");
        setSaveCycle((value) => value + 1);
        return;
      }
      const cloudSerialized = serializePortfolioPayload(cloud.payload);
      const localIsUnchanged = lastSyncedRef.current !== "" && serializedRef.current === lastSyncedRef.current;
      if (hasLocalContent(payloadRef.current) && cloudSerialized !== serializedRef.current && !localIsUnchanged) {
        setConflict(cloud);
        setStatus("conflict");
        return;
      }
      adoptCloud(cloud);
      return;
    }

    if (cloud && cloud.revision > revisionRef.current) {
      const cloudSerialized = serializePortfolioPayload(cloud.payload);
      if (cloudSerialized === serializedRef.current || cloudSerialized === lastSyncedRef.current) {
        // 内容一致时只推进云端版本号；本机尚未保存的新修改仍会继续上传。
        updateRevision(cloud, cloudSerialized);
        setConflict(null);
        setStatus("synced");
      } else if (inflightRef.current || serializedRef.current !== lastSyncedRef.current) {
        setConflict(cloud);
        setStatus("conflict");
      } else {
        adoptCloud(cloud);
      }
    }
  }, [adoptCloud, authLoading, cloudQuery.data, cloudQuery.isError, cloudQuery.isSuccess, isAuthenticated, status, updateRevision]);

  const saveCurrent = useCallback(async () => {
    if (!readyRef.current || inflightRef.current || !isAuthenticated) return;
    const savingPayload = payloadRef.current;
    const savingSerialized = serializedRef.current;
    if (savingSerialized === lastSyncedRef.current) {
      setStatus("synced");
      return;
    }

    inflightRef.current = true;
    setStatus("saving");
    try {
      const result = await saveRef.current({
        expectedRevision: revisionRef.current,
        payload: savingPayload,
      });
      if (result.status === "conflict") {
        if (result.snapshot && serializePortfolioPayload(result.snapshot.payload) === savingSerialized) {
          updateRevision(result.snapshot, savingSerialized);
          setConflict(null);
          setStatus("synced");
          return;
        }
        setConflict(result.snapshot);
        setStatus("conflict");
        return;
      }
      updateRevision(result.snapshot, savingSerialized);
      setConflict(null);
      setStatus("synced");
    } catch {
      setStatus("error");
    } finally {
      inflightRef.current = false;
      setSaveCycle((value) => value + 1);
    }
  }, [isAuthenticated, updateRevision]);

  useEffect(() => {
    if (!ready || !isAuthenticated || status === "conflict" || status === "error" || inflightRef.current) return;
    if (serialized === lastSyncedRef.current) return;
    const timer = window.setTimeout(() => { void saveCurrent(); }, 800);
    return () => window.clearTimeout(timer);
  }, [isAuthenticated, ready, revision, saveCycle, serialized, saveCurrent, status]);

  const chooseCloud = useCallback(() => {
    if (conflict) adoptCloud(conflict);
  }, [adoptCloud, conflict]);

  const chooseLocal = useCallback(() => {
    if (!conflict) {
      revisionRef.current = 0;
      lastSyncedRef.current = "";
      setRevision(0);
      setVersionHash("");
      setUpdatedAt(null);
      if (activeUserRef.current !== null) localStorage.removeItem(syncMetadataKey(activeUserRef.current));
    } else {
      // 以云端当前版本为基准，再保存本机内容，避免用旧修订号覆盖。
      updateRevision(conflict);
    }
    readyRef.current = true;
    setReady(true);
    setConflict(null);
    setStatus("synced");
    setSaveCycle((value) => value + 1);
  }, [conflict, updateRevision]);

  const retry = useCallback(() => {
    setConflict(null);
    setStatus(readyRef.current ? "synced" : "loading");
    setSaveCycle((value) => value + 1);
    void cloudQuery.refetch();
  }, [cloudQuery.refetch]);

  return {
    user,
    isAuthenticated,
    authLoading,
    logout,
    status,
    revision,
    versionHash,
    updatedAt,
    conflict,
    conflictVersionHash: conflict ? portfolioVersionHash(conflict.payload) : null,
    chooseCloud,
    chooseLocal,
    retry,
  };
}

import type { TraderApi } from "@trader/shared/api";

const CACHE_NAMESPACE = "trader-ui-cache:v1";
const CACHE_VERSION_KEY = `${CACHE_NAMESPACE}:invalidation`;

/** 页面数据缓存时间；读取接口只负责生成数据，网络更新由定时器在过期后触发。 */
export const QUERY_CACHE_TTL_MS = 5 * 60_000;

type CacheEnvelope<T> = {
  version: number;
  at: number;
  data: T;
};

export type QueryCacheReadOptions = {
  ttlMs?: number;
  /** 行情数据等公共数据不受基金写操作影响。 */
  ignoreInvalidation?: boolean;
};

function getStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function entryKey(scope: string, name: string): string {
  return `${CACHE_NAMESPACE}:${encodeURIComponent(scope)}:${name}`;
}

function getInvalidationVersion(storage: Storage): number {
  const raw = storage.getItem(CACHE_VERSION_KEY);
  const parsed = raw === null ? 0 : Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** 缓存数据标记；版本变化意味着该条数据已被写操作淘汰。 */
export function readQueryCache<T>(scope: string, name: string, options: QueryCacheReadOptions = {}): { data: T; at: number; fresh: boolean } | null {
  const storage = getStorage();
  if (!storage) return null;
  const key = entryKey(scope, name);
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CacheEnvelope<T>>;
    if (!parsed || typeof parsed.version !== "number" || typeof parsed.at !== "number" || !("data" in parsed)) {
      throw new Error("invalid cache envelope");
    }
    const fresh = (options.ignoreInvalidation === true || parsed.version === getInvalidationVersion(storage))
      && Date.now() - parsed.at < (options.ttlMs ?? QUERY_CACHE_TTL_MS);
    return { data: parsed.data as T, at: parsed.at, fresh };
  } catch {
    try {
      storage.removeItem(key);
    } catch {
      // ignore
    }
    return null;
  }
}

export function writeQueryCache<T>(scope: string, name: string, data: T): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(entryKey(scope, name), JSON.stringify({
      version: getInvalidationVersion(storage),
      at: Date.now(),
      data,
    }));
  } catch {
    // localStorage 不可用或配额已满时继续使用内存中的页面状态。
  }
}

/** 任意写操作成功后调用，让所有旧的页面缓存失效。 */
export function invalidateQueryCache(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(CACHE_VERSION_KEY, String(getInvalidationVersion(storage) + 1));
  } catch {
    // ignore
  }
}

/** 退出登录时清掉当前账号写入本机的页面缓存。 */
export function clearQueryCacheForScope(scope: string): void {
  const storage = getStorage();
  if (!storage) return;
  const prefix = `${CACHE_NAMESPACE}:${encodeURIComponent(scope)}:`;
  const keys: string[] = [];
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(prefix)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  } catch {
    // localStorage 不可用时忽略清理。
  }
}

const READ_ONLY_METHODS = new Set([
  "session",
  "getFundDashboard",
  "getFundEstimates",
  "getFundAudit",
  "getCashAccount",
  "getMarketQuotes",
  "getMarketHistory",
  "getMarketIntraday",
  "getBacktestFunds",
  "runFundBacktest",
  "openExternal",
]);

/** 包装 API：写操作成功后立即淘汰前端缓存，读操作保持原实现。 */
export function wrapApiWithCacheInvalidation(api: TraderApi, scope: string): TraderApi {
  const wrapped: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(api)) {
    if (typeof value !== "function" || READ_ONLY_METHODS.has(name)) {
      wrapped[name] = value;
      continue;
    }
    wrapped[name] = (...args: unknown[]): unknown => {
      const result = (value as (...args: unknown[]) => unknown).apply(api, args);
      const finish = (resolved: unknown): unknown => {
        if (name === "logout") clearQueryCacheForScope(scope);
        else invalidateQueryCache();
        return resolved;
      };
      if (result && typeof (result as { then?: unknown }).then === "function") {
        return (result as Promise<unknown>).then(finish);
      }
      return finish(result);
    };
  }
  return wrapped as unknown as TraderApi;
}

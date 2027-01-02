"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getSupabasePublicConfig, isSupabaseBrowserConfigured } from "@/lib/supabase-config";
import {
  getBenchmarkDataCacheVersion,
  invalidateBenchmarkDataCache,
} from "@/modules/community/benchmark-cache-epoch";
import { fetchPublicBenchmarks, type PublicBenchmarksResult } from "@/modules/community/client-api";
import type { ModelSecurityPolicy } from "@/modules/community/model-security";
import {
  fetchOfficialCatalogIfChanged,
  type CatalogArtifactMeta,
  type OfficialBenchmarkEntry,
  type OfficialCatalogData,
} from "@/modules/community/official-catalog";

export { invalidateBenchmarkDataCache };

type CommunityIdleStatus = "unconfigured" | "idle";
type CommunitySettledStatus = "error" | "ready";
export type CommunityStatus = CommunityIdleStatus | "loading" | CommunitySettledStatus;
export type CommunityFetchState = "idle" | "ready" | "error";

export const COMMUNITY_LOAD_FAILED = "COMMUNITY_LOAD_FAILED" as const;

export function resolveCommunityErrorMessage(error: string | null, fallback: string): string {
  if (!error || error === COMMUNITY_LOAD_FAILED) return fallback;
  return error;
}

export interface UseBenchmarkDataOptions {
  initialCatalogSha256?: string | null;
  initialSecurityPolicy?: ModelSecurityPolicy | null;
  loadCommunity?: boolean;
}

const EMPTY_COMMUNITY: PublicBenchmarksResult = {
  aggregates: [],
  submissions: [],
  aggregateTotal: 0,
  submissionTotal: 0,
};

const BENCHMARK_CLIENT_CACHE_TTL_MS = 60_000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

interface BenchmarkFetchCacheBucket {
  catalogEntries: Map<string, CacheEntry<OfficialCatalogData | null>>;
  catalogInFlight: Map<string, Promise<OfficialCatalogData | null>>;
  communityEntries: Map<string, CacheEntry<PublicBenchmarksResult>>;
  communityInFlight: Map<string, Promise<PublicBenchmarksResult>>;
}

const fetchCacheBuckets = new WeakMap<typeof fetch, BenchmarkFetchCacheBucket>();

export function resetBenchmarkDataCacheForTests(): void {
  invalidateBenchmarkDataCache();
}

function getCurrentFetchBucket(): BenchmarkFetchCacheBucket | null {
  const fetchRef = typeof globalThis.fetch === "function" ? globalThis.fetch : null;
  if (!fetchRef) return null;
  let bucket = fetchCacheBuckets.get(fetchRef);
  if (!bucket) {
    bucket = {
      catalogEntries: new Map(),
      catalogInFlight: new Map(),
      communityEntries: new Map(),
      communityInFlight: new Map(),
    };
    fetchCacheBuckets.set(fetchRef, bucket);
  }
  return bucket;
}

function buildCatalogCacheKey(
  initialCatalogSha256: string | null,
  hasInitialOfficial: boolean,
): string {
  const version = getBenchmarkDataCacheVersion();
  const bundleEnv = process.env.NEXT_PUBLIC_INFERYARD_CATALOG_BUNDLE_URL?.trim() ?? "";
  const metaEnv = process.env.NEXT_PUBLIC_INFERYARD_CATALOG_META_URL?.trim() ?? "";
  return `${version}|${initialCatalogSha256 ?? ""}|${hasInitialOfficial ? "1" : "0"}|${bundleEnv}|${metaEnv}`;
}

function buildCommunityCacheKey(): string | null {
  const config = getSupabasePublicConfig();
  if (!config) return null;
  return `${getBenchmarkDataCacheVersion()}|${config.url}|${config.publishableKey}`;
}

function peekCachedCatalog(key: string): { hit: boolean; value: OfficialCatalogData | null } {
  const bucket = getCurrentFetchBucket();
  const entry = bucket?.catalogEntries.get(key);
  if (!entry || Date.now() >= entry.expiresAt) {
    return { hit: false, value: null };
  }
  return { hit: true, value: entry.value };
}

function loadCachedCatalog(
  key: string,
  initialCatalogSha256: string | null,
  hasInitialOfficial: boolean,
): Promise<OfficialCatalogData | null> {
  const bucket = getCurrentFetchBucket();
  if (!bucket) {
    return fetchOfficialCatalogIfChanged({
      knownSha256: initialCatalogSha256,
      hasInitialData: hasInitialOfficial,
    });
  }
  const existing = bucket.catalogEntries.get(key);
  if (existing && Date.now() < existing.expiresAt) {
    return Promise.resolve(existing.value);
  }
  const inFlight = bucket.catalogInFlight.get(key);
  if (inFlight) return inFlight;

  const pending = fetchOfficialCatalogIfChanged({
    knownSha256: initialCatalogSha256,
    hasInitialData: hasInitialOfficial,
  })
    .then((fresh) => {
      bucket.catalogEntries.set(key, {
        value: fresh,
        expiresAt: Date.now() + BENCHMARK_CLIENT_CACHE_TTL_MS,
      });
      return fresh;
    })
    .finally(() => {
      if (bucket.catalogInFlight.get(key) === pending) {
        bucket.catalogInFlight.delete(key);
      }
    });
  bucket.catalogInFlight.set(key, pending);
  return pending;
}

function peekCachedCommunity(key: string | null): PublicBenchmarksResult | null {
  if (!key) return null;
  const bucket = getCurrentFetchBucket();
  const entry = bucket?.communityEntries.get(key);
  if (!entry || Date.now() >= entry.expiresAt) return null;
  return entry.value;
}

function loadCachedCommunity(
  key: string,
  bypassCache: boolean,
): Promise<PublicBenchmarksResult> {
  const bucket = getCurrentFetchBucket();
  if (!bucket) return fetchPublicBenchmarks();
  if (bypassCache) {
    bucket.communityEntries.delete(key);
  } else {
    const existing = bucket.communityEntries.get(key);
    if (existing && Date.now() < existing.expiresAt) {
      return Promise.resolve(existing.value);
    }
  }
  const inFlight = bucket.communityInFlight.get(key);
  if (inFlight) return inFlight;

  const pending = fetchPublicBenchmarks()
    .then((res) => {
      bucket.communityEntries.set(key, {
        value: res,
        expiresAt: Date.now() + BENCHMARK_CLIENT_CACHE_TTL_MS,
      });
      return res;
    })
    .finally(() => {
      if (bucket.communityInFlight.get(key) === pending) {
        bucket.communityInFlight.delete(key);
      }
    });
  bucket.communityInFlight.set(key, pending);
  return pending;
}

export function resolveCommunityStatus(
  configured: boolean,
  fetchState: CommunityFetchState,
  loadCommunity: boolean,
): CommunityStatus {
  if (!configured) return "unconfigured";
  if (fetchState !== "idle") return fetchState;
  return loadCommunity ? "loading" : "idle";
}

export function useBenchmarkData(
  initialOfficial: OfficialBenchmarkEntry[],
  initialMeta: Record<string, CatalogArtifactMeta>,
  options?: UseBenchmarkDataOptions,
) {
  const configured = isSupabaseBrowserConfigured();
  const initialCatalogSha256 = options?.initialCatalogSha256 ?? null;
  const loadCommunity = options?.loadCommunity ?? false;
  const hasInitialOfficial = initialOfficial.length > 0;
  const catalogCacheKey = buildCatalogCacheKey(initialCatalogSha256, hasInitialOfficial);
  const communityCacheKey = configured ? buildCommunityCacheKey() : null;

  const [refreshedCatalog, setRefreshedCatalog] = useState<OfficialCatalogData | null>(
    () => peekCachedCatalog(catalogCacheKey).value,
  );
  const [community, setCommunity] = useState<PublicBenchmarksResult>(
    () => (loadCommunity ? (peekCachedCommunity(communityCacheKey) ?? EMPTY_COMMUNITY) : EMPTY_COMMUNITY),
  );
  const [fetchState, setFetchState] = useState<CommunityFetchState>(
    () => (loadCommunity && peekCachedCommunity(communityCacheKey) !== null ? "ready" : "idle"),
  );
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const lastStartedKeyRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void loadCachedCatalog(catalogCacheKey, initialCatalogSha256, hasInitialOfficial).then((fresh) => {
      if (active && fresh) setRefreshedCatalog(fresh);
    });
    return () => {
      active = false;
    };
  }, [catalogCacheKey, initialCatalogSha256, hasInitialOfficial]);

  useEffect(() => {
    if (!configured || !loadCommunity || !communityCacheKey) return;
    const runKey = `${communityCacheKey}:${retryTick}`;
    if (lastStartedKeyRef.current === runKey) return;
    lastStartedKeyRef.current = runKey;
    const bypassCache = retryTick > 0;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    void loadCachedCommunity(communityCacheKey, bypassCache)
      .then((res) => {
        if (!mountedRef.current || requestSeqRef.current !== seq) return;
        setCommunity(res);
        setError(null);
        setFetchState("ready");
      })
      .catch((err) => {
        if (!mountedRef.current || requestSeqRef.current !== seq) return;
        const message = err instanceof Error ? err.message.trim() : "";
        setError(message || COMMUNITY_LOAD_FAILED);
        setFetchState("error");
      });
  }, [configured, loadCommunity, communityCacheKey, retryTick]);

  const retry = useCallback(() => {
    if (!configured || !loadCommunity) return;
    setError(null);
    setFetchState("idle");
    setRetryTick((prev) => prev + 1);
  }, [configured, loadCommunity]);

  const warmCatalog = peekCachedCatalog(catalogCacheKey).value;
  const effectiveCatalog = refreshedCatalog ?? warmCatalog;
  const warmCommunity = loadCommunity && retryTick === 0 ? peekCachedCommunity(communityCacheKey) : null;
  const effectiveCommunity = fetchState === "ready" ? community : (warmCommunity ?? community);
  const effectiveFetchState: CommunityFetchState =
    fetchState !== "idle" ? fetchState : warmCommunity !== null ? "ready" : "idle";

  const status = resolveCommunityStatus(configured, effectiveFetchState, loadCommunity);
  const official = effectiveCatalog?.benchmarks ?? initialOfficial;
  const baseMeta = effectiveCatalog?.artifactMeta ?? initialMeta;
  const securityPolicy =
    effectiveCatalog !== null
      ? effectiveCatalog.securityPolicy
      : (options?.initialSecurityPolicy ?? null);

  const artifactMeta = useMemo(() => {
    const map: Record<string, CatalogArtifactMeta> = { ...baseMeta };
    for (const row of official) {
      if (row.artifact_id && !map[row.artifact_id]) {
        map[row.artifact_id] = {
          title: row.model_title || row.artifact_id,
          quantization: row.quantization || "",
          model_publisher: row.model_publisher || "",
          artifact_publisher: row.artifact_publisher || "",
          sources: row.sources ?? [],
        };
      }
    }
    return map;
  }, [baseMeta, official]);

  const partialLoaded =
    effectiveCommunity.aggregateTotal > effectiveCommunity.aggregates.length ||
    effectiveCommunity.submissionTotal > effectiveCommunity.submissions.length;

  return {
    official,
    artifactMeta,
    securityPolicy,
    community: effectiveCommunity,
    status,
    error,
    retry,
    partialLoaded,
  };
}

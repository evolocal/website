"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { isSupabaseBrowserConfigured } from "@/lib/supabase-browser";
import { fetchPublicBenchmarks, type PublicBenchmarksResult } from "@/modules/community/client-api";
import type { ModelSecurityPolicy } from "@/modules/community/model-security";
import {
  fetchOfficialCatalogIfChanged,
  type CatalogArtifactMeta,
  type OfficialBenchmarkEntry,
  type OfficialCatalogData,
} from "@/modules/community/official-catalog";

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

  const [refreshedCatalog, setRefreshedCatalog] = useState<OfficialCatalogData | null>(null);
  const [community, setCommunity] = useState<PublicBenchmarksResult>(EMPTY_COMMUNITY);
  const [fetchState, setFetchState] = useState<CommunityFetchState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const lastStartedTickRef = useRef(-1);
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
    void fetchOfficialCatalogIfChanged({
      knownSha256: initialCatalogSha256,
      hasInitialData: hasInitialOfficial,
    }).then((fresh) => {
      if (active && fresh) setRefreshedCatalog(fresh);
    });
    return () => {
      active = false;
    };
  }, [initialCatalogSha256, hasInitialOfficial]);

  useEffect(() => {
    if (!configured || !loadCommunity) return;
    if (lastStartedTickRef.current === retryTick) return;
    lastStartedTickRef.current = retryTick;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    void fetchPublicBenchmarks()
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
  }, [configured, loadCommunity, retryTick]);

  const retry = useCallback(() => {
    if (!configured || !loadCommunity) return;
    setError(null);
    setFetchState("idle");
    setRetryTick((prev) => prev + 1);
  }, [configured, loadCommunity]);

  const status = resolveCommunityStatus(configured, fetchState, loadCommunity);
  const official = refreshedCatalog?.benchmarks ?? initialOfficial;
  const baseMeta = refreshedCatalog?.artifactMeta ?? initialMeta;
  const securityPolicy =
    refreshedCatalog !== null
      ? refreshedCatalog.securityPolicy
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
    community.aggregateTotal > community.aggregates.length ||
    community.submissionTotal > community.submissions.length;

  return {
    official,
    artifactMeta,
    securityPolicy,
    community,
    status,
    error,
    retry,
    partialLoaded,
  };
}

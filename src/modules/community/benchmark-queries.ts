import {
  fetchPublicBenchmarks,
  type PublicBenchmarksResult,
} from "@/modules/community/client-api";
import type {
  PublicBenchmarkSubmission,
  PublicCommunityAggregate,
} from "@/modules/community/contracts";

export interface PublicBenchmarksEntityFilter {
  suite?: string;
  hardware?: string;
  artifact?: string;
}

export interface PublicBenchmarksRuntimeFilter {
  engine?: string;
}

export interface PublicBenchmarksFetchOptions {
  scope?: "all" | "aggregates" | "submissions";
  excludeSmoke?: boolean;
}

export interface PublicBenchmarksPaginationOptions {
  limit?: number;
  offset?: number;
}

export type PublicBenchmarksFilterParams = PublicBenchmarksEntityFilter &
  PublicBenchmarksRuntimeFilter &
  PublicBenchmarksFetchOptions &
  PublicBenchmarksPaginationOptions;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isValidEntry(entry: unknown): boolean {
  return (
    isPlainObject(entry) &&
    typeof entry.artifact_id === "string" &&
    entry.artifact_id.trim().length > 0
  );
}

function parseFilteredPayload(raw: unknown): PublicBenchmarksResult | null {
  if (!isPlainObject(raw) || !Array.isArray(raw.aggregates) || !Array.isArray(raw.submissions)) {
    return null;
  }
  const aggregates = raw.aggregates;
  const submissions = raw.submissions;
  if (
    !aggregates.every((entry): entry is PublicCommunityAggregate => isValidEntry(entry)) ||
    !submissions.every((entry): entry is PublicBenchmarkSubmission => isValidEntry(entry))
  ) {
    return null;
  }
  return {
    aggregates,
    submissions,
    aggregateTotal:
      typeof raw.aggregateTotal === "number" ? raw.aggregateTotal : aggregates.length,
    submissionTotal:
      typeof raw.submissionTotal === "number" ? raw.submissionTotal : submissions.length,
  };
}

function getEdgeBaseUrl(): string | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !key) return null;
  return url.replace(/\/+$/, "");
}

export async function fetchPublicBenchmarksFiltered(
  params?: PublicBenchmarksFilterParams,
): Promise<PublicBenchmarksResult> {
  if (!params) {
    return fetchPublicBenchmarks();
  }
  const baseUrl = getEdgeBaseUrl();
  if (!baseUrl) {
    return fetchPublicBenchmarks();
  }
  const query = new URLSearchParams();
  if (params.suite) query.set("suite", params.suite);
  if (params.hardware) query.set("hardware", params.hardware);
  if (params.artifact) query.set("artifact", params.artifact);
  if (params.engine) query.set("engine", params.engine);
  if (params.scope && params.scope !== "all") query.set("scope", params.scope);
  if (params.excludeSmoke) query.set("exclude_smoke", "1");
  if (params.limit && params.limit > 0) query.set("limit", String(Math.floor(params.limit)));
  if (params.offset && params.offset > 0) query.set("offset", String(Math.floor(params.offset)));

  const qs = query.toString();
  if (!qs) {
    return fetchPublicBenchmarks();
  }

  try {
    const res = await fetch(`${baseUrl}/functions/v1/public-benchmarks?${qs}`, {
      headers: { Accept: "application/json" },
    });
    if (!res.ok) {
      return fetchPublicBenchmarks();
    }
    const parsed = parseFilteredPayload(await res.json());
    return parsed ?? fetchPublicBenchmarks();
  } catch {
    return fetchPublicBenchmarks();
  }
}

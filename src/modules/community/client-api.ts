"use client";

import type { Session } from "@supabase/supabase-js";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommunityMessages } from "@/lib/i18n/messages/community";
import { detectLocaleFromPathname, localizePath } from "@/lib/i18n/routing";
import { createLogger, serializeError } from "@/lib/logger";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import type {
  MyBenchmarkSubmission,
  PublicBenchmarkSubmission,
  PublicBenchmarkSvg,
  PublicCommunityAggregate,
  PublicUserProfile,
  SubmissionVisibility,
  UserProfileRecord,
} from "@/modules/community/contracts";
import { fetchAllPages } from "@/modules/community/paged-fetch";
import { SVG_SUITE } from "@/modules/community/suites";

const logger = createLogger("community:client-api");

function requireClient(locale: Locale = DEFAULT_LOCALE) {
  const client = getSupabaseBrowserClient();
  if (!client) {
    throw new Error(getCommunityMessages(locale).clientApi.supabaseNotConfigured);
  }
  return client;
}

export async function signInWithGitHub(nextPath = "/me", locale?: Locale): Promise<void> {
  const effectiveLocale = locale ?? detectLocaleFromPathname(nextPath);
  const client = requireClient(effectiveLocale);
  const fallbackNext = localizePath("/me", effectiveLocale);
  const safeNext = nextPath.startsWith("/") && !nextPath.startsWith("//") ? nextPath : fallbackNext;
  const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;
  const { error } = await client.auth.signInWithOAuth({
    provider: "github",
    options: { redirectTo },
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function signOutAccount(): Promise<void> {
  const client = getSupabaseBrowserClient();
  if (!client) return;
  const { error } = await client.auth.signOut();
  if (error) {
    throw new Error(error.message);
  }
}

export async function getBrowserSession(): Promise<Session | null> {
  const client = getSupabaseBrowserClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return data.session;
}

export async function ensureAndFetchMyProfile(
  locale: Locale = DEFAULT_LOCALE,
): Promise<UserProfileRecord | null> {
  const client = requireClient(locale);
  const rpcRes = await client.rpc("ensure_my_profile");
  if (!rpcRes.error && rpcRes.data) {
    return rpcRes.data as UserProfileRecord;
  }
  const { data, error } = await client
    .from("user_profiles")
    .select("id, user_id, github_id, github_login, display_name, avatar_url, bio, trust_level, created_at, updated_at")
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  return (data as UserProfileRecord | null) ?? null;
}

export async function updateMyProfile(
  input: { display_name: string; bio: string },
  locale: Locale = DEFAULT_LOCALE,
): Promise<UserProfileRecord> {
  const client = requireClient(locale);
  const { data: userData } = await client.auth.getUser();
  const uid = userData.user?.id;
  if (!uid) throw new Error(getCommunityMessages(locale).clientApi.signInRequired);
  const { data, error } = await client
    .from("user_profiles")
    .update({
      display_name: input.display_name.trim().slice(0, 80),
      bio: input.bio.trim().slice(0, 280),
    })
    .eq("user_id", uid)
    .select("id, user_id, github_id, github_login, display_name, avatar_url, bio, trust_level, created_at, updated_at")
    .single();
  if (error) throw new Error(error.message);
  return data as UserProfileRecord;
}

const REPORT_METRIC_COLUMNS =
  "peak_gpu_mem_bytes, decode_tps, output_tps, latency_p50_ms, latency_p95_ms, context_size";
const LEGACY_AGGREGATE_COLUMNS =
  "artifact_id, hardware_class, engine, backend, suite, bundle_version, scorer_version, reasoning_mode, speed_metric, median_tps, p25_tps, p75_tps, median_pass_rate, sample_count, contributor_count, updated_at";
const AGGREGATE_COLUMNS = `${LEGACY_AGGREGATE_COLUMNS}, median_peak_mem_bytes, median_peak_gpu_mem_bytes, median_latency_p50_ms`;
export const AGGREGATE_PROJECTIONS = [
  `${AGGREGATE_COLUMNS}, median_category_pass_rates, recommended_launch_config, agent_id, median_agent_metrics`,
  `${AGGREGATE_COLUMNS}, median_category_pass_rates, recommended_launch_config`,
  `${AGGREGATE_COLUMNS}, median_category_pass_rates`,
  AGGREGATE_COLUMNS,
  LEGACY_AGGREGATE_COLUMNS,
] as const;
const LEGACY_SUBMISSION_COLUMNS =
  "id, artifact_id, engine, backend, suite, bundle_version, scorer_version, reasoning_mode, speed_metric, speed_tps, passed, total, pass_rate, peak_mem_bytes, hardware_label, hardware_class, visibility, submitter_login, submitter_avatar_url, verified_at, created_at";
const SUBMISSION_COLUMNS = `${LEGACY_SUBMISSION_COLUMNS}, ${REPORT_METRIC_COLUMNS}`;
export const PUBLIC_SUBMISSION_PROJECTIONS = [
  `${SUBMISSION_COLUMNS}, model_title, model_quantization, model_publisher, category_scores, launch_config, agent_id, agent_metrics`,
  `${SUBMISSION_COLUMNS}, model_title, model_quantization, model_publisher, category_scores, launch_config`,
  `${SUBMISSION_COLUMNS}, model_title, model_quantization, model_publisher, category_scores`,
  `${SUBMISSION_COLUMNS}, model_title, model_quantization, model_publisher`,
  SUBMISSION_COLUMNS,
  LEGACY_SUBMISSION_COLUMNS,
] as const;

const LEGACY_MY_SUBMISSION_COLUMNS =
  "id, artifact_id, engine, backend, suite, bundle_version, scorer_version, reasoning_mode, speed_metric, speed_tps, passed, total, pass_rate, peak_mem_bytes, hardware_label, hardware_class, binding_confidence, visibility, note, note_updated_at, status, reject_reason, reviewed_at, created_at";
const MY_SUBMISSION_COLUMNS = `${LEGACY_MY_SUBMISSION_COLUMNS}, ${REPORT_METRIC_COLUMNS}`;
const MY_SUBMISSION_PROJECTIONS = [
  `${MY_SUBMISSION_COLUMNS}, category_scores, launch_config, agent_id, agent_metrics`,
  `${MY_SUBMISSION_COLUMNS}, category_scores, launch_config`,
  `${MY_SUBMISSION_COLUMNS}, category_scores`,
  MY_SUBMISSION_COLUMNS,
  LEGACY_MY_SUBMISSION_COLUMNS,
] as const;

function isMissingColumnError(err: unknown): boolean {
  return err instanceof Error && /column .* does not exist|42703/i.test(err.message);
}

// Newer columns ship in later migrations (0005 report metrics, 0007 model identity, 0011 category
// scores); static deploys can land before they are applied, so fall back to older projections
// instead of blanking community tabs.
async function withColumnFallbacks<T>(
  source: string,
  projections: readonly string[],
  run: (columns: string) => Promise<T>,
): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await run(projections[i]);
    } catch (err) {
      if (i >= projections.length - 1 || !isMissingColumnError(err)) throw err;
      logger.warn("community_column_fallback", {
        source,
        from_index: i,
        to_index: i + 1,
        error: serializeError(err),
      });
    }
  }
}

export async function fetchMySubmissions(
  locale: Locale = DEFAULT_LOCALE,
): Promise<MyBenchmarkSubmission[]> {
  const client = requireClient(locale);
  return withColumnFallbacks("benchmark_submissions", MY_SUBMISSION_PROJECTIONS, async (columns) => {
    const { data, error } = await client
      .from("benchmark_submissions")
      .select(columns)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as MyBenchmarkSubmission[];
  });
}

export async function updateMySubmission(
  id: number,
  patch: { visibility: SubmissionVisibility; note: string },
  locale: Locale = DEFAULT_LOCALE,
): Promise<Partial<MyBenchmarkSubmission>> {
  const client = requireClient(locale);
  const { data, error } = await client
    .from("benchmark_submissions")
    .update({
      visibility: patch.visibility,
      note: patch.note.trim().slice(0, 280),
    })
    .eq("id", id)
    .select("id, visibility, note, note_updated_at, status")
    .single();
  if (error) throw new Error(error.message);
  return data as Partial<MyBenchmarkSubmission>;
}

export async function withdrawMySubmission(
  id: number,
  locale: Locale = DEFAULT_LOCALE,
): Promise<void> {
  const client = requireClient(locale);
  const { error } = await client.rpc("withdraw_submission", { p_id: id });
  if (error) throw new Error(error.message);
}

export async function deleteMyWithdrawnSubmission(
  id: number,
  locale: Locale = DEFAULT_LOCALE,
): Promise<void> {
  const client = requireClient(locale);
  const t = getCommunityMessages(locale).clientApi;
  const { data, error } = await client.rpc("delete_withdrawn_submission", { p_id: id });
  if (error) throw new Error(t.deleteSubmissionFailed);
  if (data !== true) throw new Error(t.deleteSubmissionNotFound);
}

export async function fetchPublicUserProfile(login: string): Promise<PublicUserProfile | null> {
  const client = getSupabaseBrowserClient();
  if (!client || !login.trim()) return null;
  const { data, error } = await client
    .from("public_user_profiles")
    .select("github_login, display_name, avatar_url, bio, created_at")
    .eq("github_login", login.trim())
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as PublicUserProfile | null) ?? null;
}

export async function fetchPublicUserSubmissions(login: string): Promise<PublicBenchmarkSubmission[]> {
  const client = getSupabaseBrowserClient();
  if (!client || !login.trim()) return [];
  return withColumnFallbacks(
    "public_benchmark_submissions",
    PUBLIC_SUBMISSION_PROJECTIONS,
    async (columns) => {
    const { data, error } = await client
      .from("public_benchmark_submissions")
      .select(columns)
      .neq("suite", SVG_SUITE)
      .eq("visibility", "public")
      .eq("submitter_login", login.trim())
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as PublicBenchmarkSubmission[];
  });
}

export interface PublicBenchmarksResult {
  aggregates: PublicCommunityAggregate[];
  submissions: PublicBenchmarkSubmission[];
  aggregateTotal: number;
  submissionTotal: number;
}

interface CachedPublicBenchmarks {
  url: string;
  etag: string;
  data: PublicBenchmarksResult;
}

let cachedBenchmarks: CachedPublicBenchmarks | null = null;

export function resetPublicBenchmarksCacheForTests(): void {
  cachedBenchmarks = null;
}

function isNonNegativeFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function parsePublicBenchmarksPayload(raw: unknown): PublicBenchmarksResult | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.aggregates) || !Array.isArray(record.submissions)) return null;
  if (
    !isNonNegativeFiniteNumber(record.aggregateTotal) ||
    !isNonNegativeFiniteNumber(record.submissionTotal)
  ) {
    return null;
  }
  return {
    aggregates: record.aggregates as PublicCommunityAggregate[],
    submissions: record.submissions as PublicBenchmarkSubmission[],
    aggregateTotal: record.aggregateTotal,
    submissionTotal: record.submissionTotal,
  };
}

async function fetchPublicBenchmarksFromEdge(
  endpoint: string,
): Promise<PublicBenchmarksResult | null> {
  const startedAt = Date.now();
  const cached = cachedBenchmarks && cachedBenchmarks.url === endpoint ? cachedBenchmarks : null;
  const init: RequestInit = {
    mode: "cors",
    credentials: "omit",
  };
  if (cached) {
    init.headers = { "If-None-Match": cached.etag };
  }

  let response: Response;
  try {
    response = await fetch(endpoint, init);
  } catch (err) {
    logger.warn("public_benchmarks_edge_fallback", {
      endpoint,
      reason: "network_error",
      elapsed_ms: Date.now() - startedAt,
      error: serializeError(err),
    });
    return null;
  }

  if (response.status === 304) {
    if (!cached) {
      logger.warn("public_benchmarks_edge_fallback", {
        endpoint,
        status: 304,
        reason: "unexpected_304_without_cache",
        elapsed_ms: Date.now() - startedAt,
      });
      return null;
    }
    const updatedEtag = response.headers.get("etag")?.trim();
    if (updatedEtag) {
      cachedBenchmarks = { url: endpoint, etag: updatedEtag, data: cached.data };
    }
    return cached.data;
  }

  if (response.status !== 200) {
    logger.warn("public_benchmarks_edge_fallback", {
      endpoint,
      status: response.status,
      reason: "non_200_status",
      elapsed_ms: Date.now() - startedAt,
    });
    return null;
  }

  let raw: unknown;
  try {
    raw = await response.json();
  } catch (err) {
    logger.warn("public_benchmarks_edge_fallback", {
      endpoint,
      status: response.status,
      reason: "invalid_json",
      elapsed_ms: Date.now() - startedAt,
      error: serializeError(err),
    });
    return null;
  }

  const parsed = parsePublicBenchmarksPayload(raw);
  if (!parsed) {
    logger.warn("public_benchmarks_edge_fallback", {
      endpoint,
      status: response.status,
      reason: "invalid_payload_shape",
      elapsed_ms: Date.now() - startedAt,
    });
    return null;
  }

  const etag = response.headers.get("etag")?.trim() ?? "";
  if (etag) {
    cachedBenchmarks = { url: endpoint, etag, data: parsed };
  } else if (cachedBenchmarks?.url === endpoint) {
    cachedBenchmarks = null;
  }
  return parsed;
}

export async function fetchPublicBenchmarks(): Promise<PublicBenchmarksResult> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  if (supabaseUrl) {
    const endpoint = `${supabaseUrl.replace(/\/+$/, "")}/functions/v1/public-benchmarks`;
    const edgeResult = await fetchPublicBenchmarksFromEdge(endpoint);
    if (edgeResult) {
      return edgeResult;
    }
  }

  const client = getSupabaseBrowserClient();
  if (!client) return { aggregates: [], submissions: [], aggregateTotal: 0, submissionTotal: 0 };
  const [aggregates, submissions] = await Promise.all([
    withColumnFallbacks("public_community_aggregates", AGGREGATE_PROJECTIONS, (columns) =>
      fetchAllPages<PublicCommunityAggregate>(async (from, to, withCount) => {
        const res = await client
          .from("public_community_aggregates")
          .select(columns, withCount ? { count: "exact" } : undefined)
          .neq("suite", SVG_SUITE)
          .order("sample_count", { ascending: false })
          .order("artifact_id")
          .order("hardware_class")
          .order("engine")
          .order("backend")
          .order("suite")
          .order("bundle_version")
          .order("reasoning_mode")
          .order("speed_metric")
          .range(from, to);
        return { data: res.data as PublicCommunityAggregate[] | null, error: res.error, count: res.count };
      }),
    ),
    withColumnFallbacks("public_benchmark_submissions", PUBLIC_SUBMISSION_PROJECTIONS, (columns) =>
      fetchAllPages<PublicBenchmarkSubmission>(async (from, to, withCount) => {
        const res = await client
          .from("public_benchmark_submissions")
          .select(columns, withCount ? { count: "exact" } : undefined)
          .neq("suite", SVG_SUITE)
          .order("verified_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to);
        return { data: res.data as PublicBenchmarkSubmission[] | null, error: res.error, count: res.count };
      }),
    ),
  ]);
  return {
    aggregates: aggregates.rows,
    submissions: submissions.rows,
    aggregateTotal: aggregates.total,
    submissionTotal: submissions.total,
  };
}

const LEGACY_SVG_GALLERY_COLUMNS =
  "submission_id, case_id, svg, artifact_id, engine, backend, bundle_version, reasoning_mode, speed_metric, speed_tps, hardware_label, hardware_class, submitter_login, submitter_avatar_url, verified_at";
const SVG_GALLERY_PROJECTIONS = [
  `${LEGACY_SVG_GALLERY_COLUMNS}, model_title, model_quantization, model_publisher`,
  LEGACY_SVG_GALLERY_COLUMNS,
] as const;

export async function fetchPublicBenchmarkSvgs(
  from: number,
  to: number,
): Promise<{ rows: PublicBenchmarkSvg[]; total: number | null }> {
  const client = getSupabaseBrowserClient();
  if (!client) return { rows: [], total: 0 };
  return withColumnFallbacks("public_benchmark_svgs", SVG_GALLERY_PROJECTIONS, async (columns) => {
    const { data, error, count } = await client
      .from("public_benchmark_svgs")
      .select(columns, from === 0 ? { count: "exact" } : undefined)
      .order("verified_at", { ascending: false })
      .order("submission_id", { ascending: false })
      .order("case_id")
      .range(from, to);
    if (error) throw new Error(error.message);
    return { rows: (data ?? []) as unknown as PublicBenchmarkSvg[], total: count };
  });
}

// Pure Web Standards handler for the public anonymous community benchmarks Edge Function.
// Strict public-only boundary:
// - Queries ONLY public_community_aggregates and public_benchmark_submissions via SUPABASE_ANON_KEY.
// - Never reads Authorization or Cookie request headers so CDN/shared caches are safe for all visitors.

import {
  createLogger,
  resolveRequestId,
  serializeError,
  type Logger,
} from "../_shared/logger.ts";

const SVG_SUITE = "zh-svg-pelican";
const PUBLIC_PAGE_SIZE = 1000;
const PUBLIC_BENCHMARK_ROW_CAP = 5000;
const DEFAULT_UPSTREAM_TIMEOUT_MS = 15_000;
const logger = createLogger("edge:public-benchmarks");

export const ALLOW_METHODS = "GET, HEAD, OPTIONS";
export const PUBLIC_CACHE_CONTROL =
  "public, max-age=30, s-maxage=300, stale-while-revalidate=600";
export const NO_STORE_CACHE_CONTROL = "no-store";

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": ALLOW_METHODS,
  "Access-Control-Allow-Headers": "If-None-Match, Accept",
  "Access-Control-Expose-Headers": "ETag, Cache-Control",
} as const;

export const CORS_PREFLIGHT_HEADERS = {
  ...CORS_HEADERS,
  "Access-Control-Max-Age": "86400",
} as const;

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

const AGGREGATE_ORDER =
  "sample_count.desc,artifact_id.asc,hardware_class.asc,engine.asc,backend.asc,suite.asc,bundle_version.asc,reasoning_mode.asc,speed_metric.asc";
const SUBMISSION_ORDER = "verified_at.desc,id.desc";

type PublicBenchmarkView = "public_community_aggregates" | "public_benchmark_submissions";

export interface PublicBenchmarksHandlerDeps {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  fetchImpl?: typeof fetch;
  pageSize?: number;
  rowCap?: number;
  timeoutMs?: number;
}

interface PageResult {
  rows: unknown[];
  count: number | null;
}

class UpstreamQueryError extends Error {
  readonly isMissingColumn: boolean;
  readonly status?: number;
  constructor(message: string, options?: { isMissingColumn?: boolean; status?: number; cause?: unknown }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "UpstreamQueryError";
    this.isMissingColumn = Boolean(options?.isMissingColumn);
    this.status = options?.status;
  }
}

function isNewApiKey(key: string): boolean {
  return key.startsWith("sb_publishable_") || key.startsWith("sb_secret_");
}

function parseContentRangeTotal(header: string | null): number | null {
  if (!header) return null;
  const slash = header.lastIndexOf("/");
  if (slash < 0) return null;
  const rawTotal = header.slice(slash + 1).trim();
  if (!/^\d+$/.test(rawTotal)) return null;
  const parsed = Number.parseInt(rawTotal, 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

function isMissingColumnErrorPayload(code: unknown, message: string): boolean {
  return code === "42703" || /column .* does not exist|42703/i.test(message);
}

function canonicalizeJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeJsonValue);
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      if (record[key] !== undefined) {
        sorted[key] = canonicalizeJsonValue(record[key]);
      }
    }
    return sorted;
  }
  return value;
}

export async function computeStrongEtag(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `"${hex}"`;
}

function stripWeakPrefix(entityTag: string): string {
  return entityTag.startsWith("W/") ? entityTag.slice(2) : entityTag;
}

// RFC 9110 §8.8.3.2 weak comparison for If-None-Match (§13.1.2).
export function matchesIfNoneMatch(headerValue: string | null, currentEtag: string): boolean {
  if (!headerValue) return false;
  const trimmed = headerValue.trim();
  if (!trimmed) return false;
  if (trimmed === "*") return true;

  const currentOpaqueTag = stripWeakPrefix(currentEtag.trim());
  if (!currentOpaqueTag.startsWith('"') || !currentOpaqueTag.endsWith('"')) {
    return false;
  }

  let i = 0;
  const len = trimmed.length;
  while (i < len) {
    while (i < len && (trimmed[i] === " " || trimmed[i] === "\t" || trimmed[i] === ",")) {
      i++;
    }
    if (i >= len) break;

    if (trimmed[i] === "W" && trimmed[i + 1] === "/") {
      i += 2;
    }

    if (trimmed[i] !== '"') {
      while (i < len && trimmed[i] !== ",") i++;
      continue;
    }

    const start = i;
    i++; // consume opening quote
    while (i < len && trimmed[i] !== '"') {
      i++;
    }
    if (i >= len) {
      break;
    }
    i++; // consume closing quote
    const opaqueTag = trimmed.slice(start, i);

    while (i < len && (trimmed[i] === " " || trimmed[i] === "\t")) {
      i++;
    }
    if (i === len || trimmed[i] === ",") {
      if (opaqueTag === currentOpaqueTag) {
        return true;
      }
    } else {
      while (i < len && trimmed[i] !== ",") i++;
    }
  }

  return false;
}

function errorResponse(
  status: number,
  error: string,
  options?: { headOnly?: boolean; requestId?: string; extraHeaders?: Record<string, string> },
): Response {
  const body = options?.headOnly ? null : JSON.stringify({ error });
  return new Response(body, {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": NO_STORE_CACHE_CONTROL,
      ...(options?.requestId ? { "X-Request-Id": options.requestId } : {}),
      ...options?.extraHeaders,
    },
  });
}

async function fetchPostgrestPage(params: {
  baseUrl: string;
  anonKey: string;
  view: PublicBenchmarkView;
  columns: string;
  order: string;
  from: number;
  to: number;
  withCount: boolean;
  fetchImpl: typeof fetch;
  timeoutMs: number;
}): Promise<PageResult> {
  const url = new URL(`${params.baseUrl}/rest/v1/${params.view}`);
  url.searchParams.set("select", params.columns.replace(/\s+/g, ""));
  url.searchParams.set("suite", `neq.${SVG_SUITE}`);
  url.searchParams.set("order", params.order);
  url.searchParams.set("offset", String(params.from));
  url.searchParams.set("limit", String(params.to - params.from + 1));

  const headers = new Headers({
    Accept: "application/json",
    apikey: params.anonKey,
  });
  if (!isNewApiKey(params.anonKey)) {
    headers.set("Authorization", `Bearer ${params.anonKey}`);
  }
  if (params.withCount) {
    headers.set("Prefer", "count=exact");
  }

  let res: Response;
  try {
    res = await params.fetchImpl(url.toString(), {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(params.timeoutMs),
    });
  } catch (err) {
    const isTimeout = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    const detail = err instanceof Error ? err.message : String(err);
    throw new UpstreamQueryError(
      isTimeout ? `timeout:${params.view}:${params.timeoutMs}ms` : `fetch_failed:${params.view}:${detail}`,
      { cause: err },
    );
  }

  const rawText = await res.text();
  if (!res.ok) {
    let code: unknown;
    let message = rawText || `http_${res.status}`;
    try {
      const parsed: unknown = JSON.parse(rawText);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        code = record.code;
        if (typeof record.message === "string" && record.message) {
          message = record.message;
        }
      }
    } catch {
      // Keep rawText fallback for logging; never returned to client.
    }
    throw new UpstreamQueryError(message, {
      isMissingColumn: isMissingColumnErrorPayload(code, message),
      status: res.status,
    });
  }

  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawText);
  } catch (err) {
    throw new UpstreamQueryError(`invalid_json:${params.view}`, { status: res.status, cause: err });
  }
  if (!Array.isArray(parsedBody)) {
    throw new UpstreamQueryError(`unexpected_shape:${params.view}`, { status: res.status });
  }

  return {
    rows: parsedBody,
    count: params.withCount ? parseContentRangeTotal(res.headers.get("content-range")) : null,
  };
}

async function fetchAllViewPages(params: {
  baseUrl: string;
  anonKey: string;
  view: PublicBenchmarkView;
  columns: string;
  order: string;
  fetchImpl: typeof fetch;
  pageSize: number;
  rowCap: number;
  timeoutMs: number;
  log: Logger;
}): Promise<{ rows: unknown[]; total: number }> {
  const rows: unknown[] = [];
  let total: number | null = null;
  while (rows.length < params.rowCap) {
    const from = rows.length;
    const to = Math.min(from + params.pageSize, params.rowCap) - 1;
    const page = await fetchPostgrestPage({
      baseUrl: params.baseUrl,
      anonKey: params.anonKey,
      view: params.view,
      columns: params.columns,
      order: params.order,
      from,
      to,
      withCount: from === 0,
      fetchImpl: params.fetchImpl,
      timeoutMs: params.timeoutMs,
    });
    if (from === 0) total = page.count;
    rows.push(...page.rows);
    if (page.rows.length === 0) break;
    if (total !== null ? rows.length >= total : page.rows.length < to - from + 1) break;
  }
  const computedTotal = Math.max(total ?? rows.length, rows.length);
  if (rows.length >= params.rowCap && computedTotal > rows.length) {
    params.log.warn("public_benchmarks_row_cap_reached", {
      view: params.view,
      returned: rows.length,
      total: computedTotal,
      row_cap: params.rowCap,
    });
  }
  return { rows, total: computedTotal };
}

async function withColumnFallbacks<T>(
  view: PublicBenchmarkView,
  projections: readonly string[],
  log: Logger,
  run: (columns: string) => Promise<T>,
): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await run(projections[i]);
    } catch (err) {
      const canFallback = err instanceof UpstreamQueryError && err.isMissingColumn;
      if (i >= projections.length - 1 || !canFallback) throw err;
      log.warn("public_benchmarks_column_fallback", {
        view,
        from_index: i,
        to_index: i + 1,
        error: serializeError(err),
      });
    }
  }
}

export async function handlePublicBenchmarksRequest(
  req: Request,
  deps: PublicBenchmarksHandlerDeps,
): Promise<Response> {
  const requestId = resolveRequestId(req.headers);
  const startedAt = Date.now();
  const log = logger.child({ request_id: requestId });

  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...CORS_PREFLIGHT_HEADERS,
        "X-Request-Id": requestId,
      },
    });
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    return errorResponse(405, "method_not_allowed", {
      requestId,
      extraHeaders: { Allow: ALLOW_METHODS },
    });
  }

  const headOnly = req.method === "HEAD";
  const rawUrl = deps.supabaseUrl?.trim() ?? "";
  const anonKey = deps.supabaseAnonKey?.trim() ?? "";
  if (!rawUrl || !anonKey) {
    log.error("public_benchmarks_not_configured", { elapsed_ms: Date.now() - startedAt });
    return errorResponse(503, "service_unavailable", { headOnly, requestId });
  }

  let baseUrl: string;
  try {
    baseUrl = new URL(rawUrl).toString().replace(/\/+$/, "");
  } catch {
    log.error("public_benchmarks_invalid_url", { elapsed_ms: Date.now() - startedAt });
    return errorResponse(503, "service_unavailable", { headOnly, requestId });
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  const pageSize = typeof deps.pageSize === "number" && deps.pageSize > 0 ? Math.floor(deps.pageSize) : PUBLIC_PAGE_SIZE;
  const rowCap = typeof deps.rowCap === "number" && deps.rowCap > 0 ? Math.floor(deps.rowCap) : PUBLIC_BENCHMARK_ROW_CAP;
  const timeoutMs =
    typeof deps.timeoutMs === "number" && deps.timeoutMs > 0 ? Math.floor(deps.timeoutMs) : DEFAULT_UPSTREAM_TIMEOUT_MS;

  let aggregates: { rows: unknown[]; total: number };
  let submissions: { rows: unknown[]; total: number };
  try {
    const fetchView = (view: PublicBenchmarkView, projections: readonly string[], order: string) =>
      withColumnFallbacks(view, projections, log, (columns) =>
        fetchAllViewPages({ baseUrl, anonKey, view, columns, order, fetchImpl, pageSize, rowCap, timeoutMs, log }),
      );
    [aggregates, submissions] = await Promise.all([
      fetchView("public_community_aggregates", AGGREGATE_PROJECTIONS, AGGREGATE_ORDER),
      fetchView("public_benchmark_submissions", PUBLIC_SUBMISSION_PROJECTIONS, SUBMISSION_ORDER),
    ]);
  } catch (err) {
    log.error("public_benchmarks_upstream_failed", {
      elapsed_ms: Date.now() - startedAt,
      error: serializeError(err),
    });
    return errorResponse(502, "upstream_unavailable", { headOnly, requestId });
  }

  const bodyText = JSON.stringify({
    aggregates: canonicalizeJsonValue(aggregates.rows),
    submissions: canonicalizeJsonValue(submissions.rows),
    aggregateTotal: aggregates.total,
    submissionTotal: submissions.total,
  });
  const encoded = new TextEncoder().encode(bodyText);
  const bodyBytes = new Uint8Array(new ArrayBuffer(encoded.byteLength));
  bodyBytes.set(encoded);
  const etag = await computeStrongEtag(bodyBytes);

  if (matchesIfNoneMatch(req.headers.get("if-none-match"), etag)) {
    return new Response(null, {
      status: 304,
      headers: {
        ...CORS_HEADERS,
        ETag: etag,
        "Cache-Control": PUBLIC_CACHE_CONTROL,
        Vary: "Accept-Encoding",
        "X-Request-Id": requestId,
      },
    });
  }

  return new Response(headOnly ? null : bodyBytes, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": PUBLIC_CACHE_CONTROL,
      ETag: etag,
      Vary: "Accept-Encoding",
      "X-Request-Id": requestId,
    },
  });
}

import {
  createLogger,
  resolveRequestId,
  serializeError,
  type Logger,
} from "../_shared/logger.ts";
import {
  ALLOW_METHODS,
  CORS_HEADERS,
  CORS_PREFLIGHT_HEADERS,
  NO_STORE_CACHE_CONTROL,
  PUBLIC_CACHE_CONTROL,
  canonicalizeJsonValue,
  computeStrongEtag,
  errorResponse,
  isRecord,
  matchesIfNoneMatch,
  parseContentRangeTotal,
  parsePostgrestErrorBody,
} from "./http.ts";

import {
  applyPostgrestFilters,
  parsePublicBenchmarksQuery,
  type PublicBenchmarksQuery,
} from "./query.ts";
export {
  ALLOW_METHODS,
  CORS_HEADERS,
  CORS_PREFLIGHT_HEADERS,
  NO_STORE_CACHE_CONTROL,
  PUBLIC_CACHE_CONTROL,
  computeStrongEtag,
  matchesIfNoneMatch,
};

const PUBLIC_PAGE_SIZE = 1000;
const PUBLIC_BENCHMARK_ROW_CAP = 5000;
const MAX_PAGINATION_ATTEMPTS = 2;
const DEFAULT_UPSTREAM_TIMEOUT_MS = 15_000;
const logger = createLogger("edge:public-benchmarks");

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
  `${SUBMISSION_COLUMNS}, model_title, model_quantization, model_publisher, category_scores, launch_config, agent_id, agent_metrics, hardware_spec`,
  `${SUBMISSION_COLUMNS}, model_title, model_quantization, model_publisher, category_scores, launch_config, agent_id, agent_metrics`,
  `${SUBMISSION_COLUMNS}, model_title, model_quantization, model_publisher, category_scores, launch_config`,
  `${SUBMISSION_COLUMNS}, model_title, model_quantization, model_publisher, category_scores`,
  `${SUBMISSION_COLUMNS}, model_title, model_quantization, model_publisher`,
  SUBMISSION_COLUMNS,
  LEGACY_SUBMISSION_COLUMNS,
] as const;

const AGGREGATE_ORDER =
  "sample_count.desc,artifact_id.asc,hardware_class.asc,engine.asc,backend.asc,suite.asc,bundle_version.asc,scorer_version.asc,reasoning_mode.asc,speed_metric.asc,agent_id.asc";
const SUBMISSION_ORDER = "verified_at.desc,id.desc";

type PublicBenchmarkView = "public_community_aggregates" | "public_benchmark_submissions";

export interface PublicBenchmarksQueryDeps {
  pageSize?: number;
  rowCap?: number;
  timeoutMs?: number;
}

export interface PublicBenchmarksHandlerDeps extends PublicBenchmarksQueryDeps {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
  fetchImpl?: typeof fetch;
}

interface PageResult {
  rows: unknown[];
  count: number | null;
}

class SnapshotInconsistentError extends Error {
  readonly view: PublicBenchmarkView;
  readonly reason: string;
  constructor(view: PublicBenchmarkView, reason: string) {
    super(`snapshot_inconsistent:${view}:${reason}`);
    this.name = "SnapshotInconsistentError";
    this.view = view;
    this.reason = reason;
  }
}

function rowIdentityKey(view: PublicBenchmarkView, row: unknown): string | null {
  if (!isRecord(row)) return null;
  if (view === "public_benchmark_submissions") {
    return row.id !== undefined && row.id !== null ? String(row.id) : null;
  }
  if (typeof row.artifact_id === "string") {
    const agentMetrics = isRecord(row.median_agent_metrics) ? row.median_agent_metrics : null;
    const launchConfig = isRecord(row.recommended_launch_config)
      ? row.recommended_launch_config
      : null;
    const contextTier =
      agentMetrics?.context_tier ??
      (row.suite === "agent-interaction" ? (launchConfig?.context_size ?? null) : null);
    return JSON.stringify([
      row.artifact_id,
      row.hardware_class ?? "",
      row.engine ?? "",
      row.backend ?? "",
      row.suite ?? "",
      row.bundle_version ?? "",
      row.scorer_version ?? "",
      row.reasoning_mode ?? "",
      row.speed_metric ?? "",
      row.agent_id ?? "",
      contextTier ?? "",
    ]);
  }
  return row.id !== undefined && row.id !== null ? JSON.stringify(["id", row.id]) : null;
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

function isMissingColumnErrorPayload(code: unknown, message: string): boolean {
  return code === "42703" || /column .* does not exist|42703/i.test(message);
}

async function fetchPostgrestPage(params: {
  baseUrl: string;
  anonKey: string;
  view: PublicBenchmarkView;
  columns: string;
  order: string;
  query: PublicBenchmarksQuery;
  from: number;
  to: number;
  withCount: boolean;
  fetchImpl: typeof fetch;
  timeoutMs: number;
}): Promise<PageResult> {
  const url = new URL(`${params.baseUrl}/rest/v1/${params.view}`);
  url.searchParams.set("select", params.columns.replace(/\s+/g, ""));
  applyPostgrestFilters(url, params.query);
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
    const { code, message } = parsePostgrestErrorBody(rawText, res.status);
    if (res.status === 416 && code === "PGRST103") {
      const rangeTotal = parseContentRangeTotal(res.headers.get("content-range"));
      if (rangeTotal !== null && params.from >= rangeTotal) {
        return { rows: [], count: params.withCount ? rangeTotal : null };
      }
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

async function fetchViewPagesOnce(params: {
  baseUrl: string;
  anonKey: string;
  view: PublicBenchmarkView;
  columns: string;
  order: string;
  query: PublicBenchmarksQuery;
  fetchImpl: typeof fetch;
  pageSize: number;
  rowCap: number;
  timeoutMs: number;
}): Promise<{ rows: unknown[]; total: number }> {
  const rows: unknown[] = [];
  const seenKeys = new Set<string>();
  const startOffset = params.query.offset;
  let total: number | null = null;
  let from = startOffset;

  while (rows.length < params.rowCap) {
    const remaining = params.rowCap - rows.length;
    const to = from + Math.min(params.pageSize, remaining) - 1;
    const page = await fetchPostgrestPage({
      baseUrl: params.baseUrl,
      anonKey: params.anonKey,
      view: params.view,
      columns: params.columns,
      order: params.order,
      query: params.query,
      from,
      to,
      withCount: true,
      fetchImpl: params.fetchImpl,
      timeoutMs: params.timeoutMs,
    });

    if (page.count !== null) {
      if (total === null) {
        total = page.count;
      } else if (page.count !== total) {
        throw new SnapshotInconsistentError(params.view, `total_changed:${total}->${page.count}`);
      }
    }

    const expectedAfterOffset =
      total !== null ? Math.min(Math.max(0, total - startOffset), params.rowCap) : null;

    if (page.rows.length === 0) {
      if (expectedAfterOffset !== null && rows.length < expectedAfterOffset) {
        throw new SnapshotInconsistentError(
          params.view,
          `premature_eof:${rows.length}/${expectedAfterOffset}`,
        );
      }
      break;
    }

    if (total !== null && from + page.rows.length > total) {
      throw new SnapshotInconsistentError(
        params.view,
        `row_count_exceeds_total:${from + page.rows.length}>${total}`,
      );
    }

    for (const row of page.rows) {
      const key = rowIdentityKey(params.view, row);
      if (key !== null) {
        if (seenKeys.has(key)) {
          throw new SnapshotInconsistentError(params.view, `duplicate_row:${key}`);
        }
        seenKeys.add(key);
      }
      if (rows.length < params.rowCap) {
        rows.push(row);
      }
    }

    from += page.rows.length;
    if (expectedAfterOffset !== null && rows.length >= expectedAfterOffset) {
      break;
    }
  }

  return { rows, total: total !== null ? Math.max(total, rows.length) : rows.length };
}

async function fetchAllViewPages(params: {
  baseUrl: string;
  anonKey: string;
  view: PublicBenchmarkView;
  columns: string;
  order: string;
  query: PublicBenchmarksQuery;
  fetchImpl: typeof fetch;
  pageSize: number;
  rowCap: number;
  timeoutMs: number;
  log: Logger;
}): Promise<{ rows: unknown[]; total: number }> {
  let result: { rows: unknown[]; total: number } | undefined;
  for (let attempt = 1; ; attempt++) {
    try {
      result = await fetchViewPagesOnce(params);
      break;
    } catch (err) {
      if (!(err instanceof SnapshotInconsistentError) || attempt >= MAX_PAGINATION_ATTEMPTS) {
        throw err;
      }
      params.log.warn("public_benchmarks_pagination_retry", {
        view: params.view,
        attempt,
        reason: err.reason,
      });
    }
  }

  const remainingAfterOffset = Math.max(0, result.total - params.query.offset);
  if (result.rows.length >= params.rowCap && remainingAfterOffset > result.rows.length) {
    params.log.warn("public_benchmarks_row_cap_reached", {
      view: params.view,
      returned: result.rows.length,
      total: result.total,
      row_cap: params.rowCap,
    });
  }
  return result;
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
  const baseCap = typeof deps.rowCap === "number" && deps.rowCap > 0 ? Math.floor(deps.rowCap) : PUBLIC_BENCHMARK_ROW_CAP;
  const query = parsePublicBenchmarksQuery(req.url, baseCap);
  const rowCap = query.rowCapOverride ?? baseCap;
  const timeoutMs =
    typeof deps.timeoutMs === "number" && deps.timeoutMs > 0 ? Math.floor(deps.timeoutMs) : DEFAULT_UPSTREAM_TIMEOUT_MS;

  let aggregates: { rows: unknown[]; total: number } = { rows: [], total: 0 };
  let submissions: { rows: unknown[]; total: number } = { rows: [], total: 0 };
  try {
    const fetchView = (view: PublicBenchmarkView, projections: readonly string[], order: string) =>
      withColumnFallbacks(view, projections, log, (columns) =>
        fetchAllViewPages({ baseUrl, anonKey, view, columns, order: view === "public_community_aggregates" && !columns.includes("agent_id") ? order.replace(/,agent_id\.asc$/, "") : order, query, fetchImpl, pageSize, rowCap, timeoutMs, log }),
      );
    [aggregates, submissions] = await Promise.all([
      query.scope === "submissions"
        ? Promise.resolve({ rows: [], total: 0 })
        : fetchView("public_community_aggregates", AGGREGATE_PROJECTIONS, AGGREGATE_ORDER),
      query.scope === "aggregates"
        ? Promise.resolve({ rows: [], total: 0 })
        : fetchView("public_benchmark_submissions", PUBLIC_SUBMISSION_PROJECTIONS, SUBMISSION_ORDER),
    ]);
  } catch (err) {
    if (err instanceof SnapshotInconsistentError) {
      log.error("public_benchmarks_snapshot_inconsistent", {
        view: err.view,
        reason: err.reason,
        elapsed_ms: Date.now() - startedAt,
        error: serializeError(err),
      });
      return errorResponse(503, "snapshot_inconsistent", { headOnly, requestId });
    }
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

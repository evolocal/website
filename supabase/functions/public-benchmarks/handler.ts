import {
  AGGREGATE_PROJECTIONS,
  PUBLIC_SUBMISSION_PROJECTIONS,
} from "../_shared/contracts/benchmark-projections.ts";
import { createLogger, resolveRequestId, serializeError } from "../_shared/logger.ts";
import {
  SnapshotInconsistentError,
  fetchAllViewPages,
  fetchPostgrestPage,
  withColumnFallbacks,
  type PublicBenchmarkView,
} from "./fetch-view.ts";
import {
  ALLOW_METHODS,
  CORS_HEADERS,
  CORS_PREFLIGHT_HEADERS,
  NO_STORE_CACHE_CONTROL,
  PUBLIC_CACHE_CONTROL,
  canonicalizeJsonValue,
  computeStrongEtag,
  errorResponse,
  matchesIfNoneMatch,
} from "./http.ts";
import { parsePublicBenchmarksQuery } from "./query.ts";
import { fetchSubmissionsPaged, resolveAggregateOrder } from "./submissions-page.ts";

export {
  AGGREGATE_PROJECTIONS,
  ALLOW_METHODS,
  CORS_HEADERS,
  CORS_PREFLIGHT_HEADERS,
  NO_STORE_CACHE_CONTROL,
  PUBLIC_CACHE_CONTROL,
  PUBLIC_SUBMISSION_PROJECTIONS,
  computeStrongEtag,
  matchesIfNoneMatch,
};

const PUBLIC_PAGE_SIZE = 1000;
const PUBLIC_BENCHMARK_ROW_CAP = 5000;
const DEFAULT_UPSTREAM_TIMEOUT_MS = 15_000;
const logger = createLogger("edge:public-benchmarks");

const AGGREGATE_ORDER =
  "sample_count.desc,artifact_id.asc,hardware_class.asc,engine.asc,backend.asc,suite.asc,bundle_version.asc,reasoning_mode.asc,speed_metric.asc,agent_id.asc,context_tier.asc,scenario_id.asc,scorer_version.asc";
const SUBMISSION_ORDER = "verified_at.desc,id.desc";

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
  const pageSize =
    typeof deps.pageSize === "number" && deps.pageSize > 0
      ? Math.floor(deps.pageSize)
      : PUBLIC_PAGE_SIZE;
  const baseCap =
    typeof deps.rowCap === "number" && deps.rowCap > 0
      ? Math.floor(deps.rowCap)
      : PUBLIC_BENCHMARK_ROW_CAP;
  const query = parsePublicBenchmarksQuery(req.url, baseCap);
  if (query.unsupportedSuite) {
    return errorResponse(400, "unsupported_suite", { headOnly, requestId });
  }
  const rowCap = query.rowCapOverride ?? baseCap;
  const timeoutMs =
    typeof deps.timeoutMs === "number" && deps.timeoutMs > 0
      ? Math.floor(deps.timeoutMs)
      : DEFAULT_UPSTREAM_TIMEOUT_MS;

  let aggregates: { rows: unknown[]; total: number } = { rows: [], total: 0 };
  let submissions: { rows: unknown[]; total: number } = { rows: [], total: 0 };
  let pagedMeta: { page: number; pageSize: number; snapshotBefore: string | null } | null = null;
  try {
    const fetchView = (view: PublicBenchmarkView, projections: readonly string[], order: string) =>
      withColumnFallbacks(view, projections, log, (columns) =>
        fetchAllViewPages({
          baseUrl,
          anonKey,
          view,
          columns,
          order: view === "public_community_aggregates" ? resolveAggregateOrder(columns, order) : order,
          query,
          fetchImpl,
          pageSize,
          rowCap,
          timeoutMs,
          log,
        }),
      );
    if (query.scope === "submissions" && query.page !== null) {
      const paged = await withColumnFallbacks(
        "public_benchmark_submissions",
        PUBLIC_SUBMISSION_PROJECTIONS,
        log,
        (columns) =>
          fetchSubmissionsPaged({
            columns,
            order: SUBMISSION_ORDER,
            query,
            fetchPage: (from, to) =>
              fetchPostgrestPage({
                baseUrl,
                anonKey,
                view: "public_benchmark_submissions",
                columns,
                order: SUBMISSION_ORDER,
                query,
                from,
                to,
                withCount: true,
                fetchImpl,
                timeoutMs,
              }),
          }),
      );
      submissions = { rows: paged.rows, total: paged.total };
      pagedMeta = {
        page: paged.page,
        pageSize: paged.pageSize,
        snapshotBefore: paged.snapshotBefore,
      };
    } else {
      [aggregates, submissions] = await Promise.all([
        query.scope === "submissions"
          ? Promise.resolve({ rows: [], total: 0 })
          : fetchView("public_community_aggregates", AGGREGATE_PROJECTIONS, AGGREGATE_ORDER),
        query.scope === "aggregates"
          ? Promise.resolve({ rows: [], total: 0 })
          : fetchView("public_benchmark_submissions", PUBLIC_SUBMISSION_PROJECTIONS, SUBMISSION_ORDER),
      ]);
    }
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

  const payload: Record<string, unknown> = {
    aggregates: canonicalizeJsonValue(aggregates.rows),
    submissions: canonicalizeJsonValue(submissions.rows),
    aggregateTotal: aggregates.total,
    submissionTotal: submissions.total,
  };
  if (pagedMeta) {
    payload.page = pagedMeta.page;
    payload.pageSize = pagedMeta.pageSize;
    payload.snapshotBefore = pagedMeta.snapshotBefore;
  }
  const bodyText = JSON.stringify(payload);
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

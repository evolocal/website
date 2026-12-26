import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AGGREGATE_PROJECTIONS as CLIENT_AGGREGATE_PROJECTIONS,
  PUBLIC_SUBMISSION_PROJECTIONS as CLIENT_SUBMISSION_PROJECTIONS,
  fetchPublicBenchmarks,
  resetPublicBenchmarksCacheForTests,
} from "@/modules/community/client-api";

import {
  AGGREGATE_PROJECTIONS,
  PUBLIC_CACHE_CONTROL,
  PUBLIC_SUBMISSION_PROJECTIONS,
  handlePublicBenchmarksRequest,
  matchesIfNoneMatch,
} from "../supabase/functions/public-benchmarks/handler";

const SUPABASE_URL = "https://supabase.example.test";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.anon-test-token.sig";

const SAMPLE_AGGREGATE = {
  artifact_id: "model-qwen3-8b-q4",
  hardware_class: "apple-m4-max-64g",
  engine: "llama-cpp",
  backend: "metal",
  suite: "zh-core",
  bundle_version: "3.1.0",
  scorer_version: "phase2.v3",
  reasoning_mode: "off",
  speed_metric: "decode_tps",
  median_tps: 62.5,
  p25_tps: 60,
  p75_tps: 65,
  median_pass_rate: 0.92,
  sample_count: 4,
  contributor_count: 3,
  updated_at: "2026-12-18T10:00:00Z",
  median_peak_mem_bytes: 5_000_000_000,
  median_peak_gpu_mem_bytes: null,
  median_latency_p50_ms: 1200,
  median_category_pass_rates: { reasoning: 0.9, writing: 0.95 },
};

const SAMPLE_SUBMISSION = {
  id: 42,
  artifact_id: "model-qwen3-8b-q4",
  engine: "llama-cpp",
  backend: "metal",
  suite: "zh-core",
  bundle_version: "3.1.0",
  scorer_version: "phase2.v3",
  reasoning_mode: "off",
  speed_metric: "decode_tps",
  speed_tps: 62.5,
  passed: 110,
  total: 120,
  pass_rate: 0.9167,
  peak_mem_bytes: 5_000_000_000,
  hardware_label: "Apple M4 Max 64GB",
  hardware_class: "apple-m4-max-64g",
  visibility: "public",
  submitter_login: "alice",
  submitter_avatar_url: "https://avatars.githubusercontent.com/u/1001",
  verified_at: "2026-12-18T10:00:00Z",
  created_at: "2026-12-18T09:50:00Z",
  peak_gpu_mem_bytes: null,
  decode_tps: 62.5,
  output_tps: null,
  latency_p50_ms: 1200,
  latency_p95_ms: 2100,
  context_size: 8192,
  model_title: "Qwen3 8B",
  model_quantization: "Q4_K_M",
  model_publisher: "Qwen",
  category_scores: { reasoning: { passed: 18, total: 20, pass_rate: 0.9 } },
};

function createUpstreamPostgrestMock(options?: {
  aggregates?: unknown[];
  submissions?: unknown[];
  onRequest?: (url: URL, headers: Headers) => Response | null | undefined;
}): typeof fetch {
  const aggregates = options?.aggregates ?? [SAMPLE_AGGREGATE];
  const submissions = options?.submissions ?? [SAMPLE_SUBMISSION];
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const headers = new Headers(init?.headers);
    const override = options?.onRequest?.(url, headers);
    if (override) return override;

    const view = url.pathname.split("/").pop();
    const source =
      view === "public_community_aggregates"
        ? aggregates
        : view === "public_benchmark_submissions"
          ? submissions
          : null;
    if (!source) {
      return Response.json({ message: `unexpected view ${view}` }, { status: 404 });
    }

    const offset = Number(url.searchParams.get("offset") ?? "0");
    const limit = Number(url.searchParams.get("limit") ?? "1000");
    const slice = source.slice(offset, offset + limit);
    const end = slice.length > 0 ? offset + slice.length - 1 : 0;
    const rangeHeader =
      slice.length > 0 ? `${offset}-${end}/${source.length}` : `*/${source.length}`;
    return Response.json(slice, {
      status: 200,
      headers: { "Content-Range": rangeHeader },
    });
  }) as typeof fetch;
}

describe("public-benchmarks Edge Function handler", () => {
  it("keeps column projections synchronized with client-api.ts", () => {
    expect(AGGREGATE_PROJECTIONS).toEqual(CLIENT_AGGREGATE_PROJECTIONS);
    expect(PUBLIC_SUBMISSION_PROJECTIONS).toEqual(CLIENT_SUBMISSION_PROJECTIONS);
  });

  it("returns 200 with deterministic JSON, SHA-256 ETag, public CDN Cache-Control, Vary, and CORS headers while ignoring caller auth/cookies", async () => {
    const seenRequests: Array<{ url: URL; headers: Headers }> = [];
    const fetchImpl = createUpstreamPostgrestMock({
      onRequest(url, headers) {
        seenRequests.push({ url, headers });
        return undefined;
      },
    });

    const res = await handlePublicBenchmarksRequest(
      new Request("https://supabase.example.test/functions/v1/public-benchmarks", {
        method: "GET",
        headers: {
          Authorization: "Bearer user-private-jwt-must-be-ignored",
          Cookie: "sb-access-token=secret-session-cookie",
        },
      }),
      {
        supabaseUrl: SUPABASE_URL,
        supabaseAnonKey: SUPABASE_ANON_KEY,
        fetchImpl,
      },
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/json; charset=utf-8");
    expect(res.headers.get("Cache-Control")).toBe(
      "public, max-age=30, s-maxage=300, stale-while-revalidate=600",
    );
    expect(res.headers.get("Vary")).toBe("Accept-Encoding");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(res.headers.get("Access-Control-Expose-Headers")).toBe("ETag, Cache-Control");

    const rawBody = await res.text();
    const expectedSha = createHash("sha256").update(rawBody, "utf8").digest("hex");
    expect(res.headers.get("ETag")).toBe(`"${expectedSha}"`);

    const parsed = JSON.parse(rawBody);
    expect(parsed).toEqual({
      aggregates: [SAMPLE_AGGREGATE],
      submissions: [SAMPLE_SUBMISSION],
      aggregateTotal: 1,
      submissionTotal: 1,
    });

    expect(seenRequests).toHaveLength(2);
    const paths = seenRequests.map((r) => r.url.pathname).sort();
    expect(paths).toEqual([
      "/rest/v1/public_benchmark_submissions",
      "/rest/v1/public_community_aggregates",
    ]);
    for (const req of seenRequests) {
      expect(req.url.searchParams.get("suite")).toBe("neq.zh-svg-pelican");
      expect(req.headers.get("apikey")).toBe(SUPABASE_ANON_KEY);
      expect(req.headers.get("Authorization")).toBe(`Bearer ${SUPABASE_ANON_KEY}`);
      expect(req.headers.get("Cookie")).toBeNull();
      expect(req.headers.get("Prefer")).toBe("count=exact");
    }

    const aggReq = seenRequests.find((r) => r.url.pathname.endsWith("public_community_aggregates"));
    expect(aggReq?.url.searchParams.get("order")).toBe(
      "sample_count.desc,artifact_id.asc,hardware_class.asc,engine.asc,backend.asc,suite.asc,bundle_version.asc,reasoning_mode.asc,speed_metric.asc",
    );
    const subReq = seenRequests.find((r) => r.url.pathname.endsWith("public_benchmark_submissions"));
    expect(subReq?.url.searchParams.get("order")).toBe("verified_at.desc,id.desc");

    // Reordered keys inside upstream objects still produce the exact same strong ETag.
    const reorderedSubmission = {
      category_scores: { reasoning: { pass_rate: 0.9, total: 20, passed: 18 } },
      ...Object.fromEntries(Object.entries(SAMPLE_SUBMISSION).reverse()),
    };
    const resReordered = await handlePublicBenchmarksRequest(
      new Request("https://supabase.example.test/functions/v1/public-benchmarks"),
      {
        supabaseUrl: SUPABASE_URL,
        supabaseAnonKey: SUPABASE_ANON_KEY,
        fetchImpl: createUpstreamPostgrestMock({
          submissions: [reorderedSubmission],
        }),
      },
    );
    expect(resReordered.headers.get("ETag")).toBe(`"${expectedSha}"`);
  });

  it("handles RFC 9110 weak comparison for If-None-Match (exact, weak W/, list, wildcard) with 304 and returns 200 on mismatch", async () => {
    const fetchImpl = createUpstreamPostgrestMock();
    const initial = await handlePublicBenchmarksRequest(
      new Request("https://supabase.example.test/functions/v1/public-benchmarks"),
      { supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY, fetchImpl },
    );
    const etag = initial.headers.get("ETag")!;
    expect(etag).toMatch(/^"[0-9a-f]{64}"$/);

    const matchingHeaders = [
      etag,
      `W/${etag}`,
      `"other-1", W/${etag}, "other-2"`,
      `"a,b", ${etag}`,
      "*",
      " * ",
    ];

    for (const ifNoneMatch of matchingHeaders) {
      const res = await handlePublicBenchmarksRequest(
        new Request("https://supabase.example.test/functions/v1/public-benchmarks", {
          method: "GET",
          headers: { "If-None-Match": ifNoneMatch },
        }),
        { supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY, fetchImpl },
      );
      expect(res.status, `If-None-Match: ${ifNoneMatch}`).toBe(304);
      expect(await res.text()).toBe("");
      expect(res.headers.get("ETag")).toBe(etag);
      expect(res.headers.get("Cache-Control")).toBe(PUBLIC_CACHE_CONTROL);
      expect(res.headers.get("Vary")).toBe("Accept-Encoding");
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
      expect(res.headers.get("Access-Control-Expose-Headers")).toBe("ETag, Cache-Control");
    }

    // Mismatch & case-sensitive lowercase weak prefix ("w/") return 200 with full body.
    for (const nonMatching of ['"deadbeef"', `w/${etag}`, `"a", "b"`]) {
      const res = await handlePublicBenchmarksRequest(
        new Request("https://supabase.example.test/functions/v1/public-benchmarks", {
          method: "GET",
          headers: { "If-None-Match": nonMatching },
        }),
        { supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY, fetchImpl },
      );
      expect(res.status, `If-None-Match: ${nonMatching}`).toBe(200);
      expect(res.headers.get("ETag")).toBe(etag);
      expect((await res.json()).aggregateTotal).toBe(1);
    }

    expect(matchesIfNoneMatch(null, etag)).toBe(false);
    expect(matchesIfNoneMatch("", etag)).toBe(false);
  });

  it("supports HEAD for both 200 and 304 with empty body and identical caching headers", async () => {
    const fetchImpl = createUpstreamPostgrestMock();
    const getRes = await handlePublicBenchmarksRequest(
      new Request("https://supabase.example.test/functions/v1/public-benchmarks", { method: "GET" }),
      { supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY, fetchImpl },
    );
    const etag = getRes.headers.get("ETag")!;

    const head200 = await handlePublicBenchmarksRequest(
      new Request("https://supabase.example.test/functions/v1/public-benchmarks", { method: "HEAD" }),
      { supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY, fetchImpl },
    );
    expect(head200.status).toBe(200);
    expect(await head200.text()).toBe("");
    expect(head200.headers.get("ETag")).toBe(etag);
    expect(head200.headers.get("Cache-Control")).toBe(PUBLIC_CACHE_CONTROL);
    expect(head200.headers.get("Content-Type")).toBe("application/json; charset=utf-8");
    expect(head200.headers.get("Vary")).toBe("Accept-Encoding");
    expect(head200.headers.get("Access-Control-Expose-Headers")).toBe("ETag, Cache-Control");

    const head304 = await handlePublicBenchmarksRequest(
      new Request("https://supabase.example.test/functions/v1/public-benchmarks", {
        method: "HEAD",
        headers: { "If-None-Match": etag },
      }),
      { supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY, fetchImpl },
    );
    expect(head304.status).toBe(304);
    expect(await head304.text()).toBe("");
    expect(head304.headers.get("ETag")).toBe(etag);
    expect(head304.headers.get("Cache-Control")).toBe(PUBLIC_CACHE_CONTROL);
    expect(head304.headers.get("Vary")).toBe("Accept-Encoding");
  });

  it("responds to OPTIONS preflight with 204 and full CORS headers", async () => {
    const res = await handlePublicBenchmarksRequest(
      new Request("https://supabase.example.test/functions/v1/public-benchmarks", {
        method: "OPTIONS",
      }),
      {},
    );

    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(res.headers.get("Access-Control-Allow-Methods")).toBe("GET, HEAD, OPTIONS");
    expect(res.headers.get("Access-Control-Allow-Headers")).toBe("If-None-Match, Accept");
    expect(res.headers.get("Access-Control-Expose-Headers")).toBe("ETag, Cache-Control");
    expect(res.headers.get("Access-Control-Max-Age")).toBe("86400");
  });

  it("rejects non-GET/HEAD/OPTIONS methods with 405, Allow header, and Cache-Control: no-store", async () => {
    for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
      const res = await handlePublicBenchmarksRequest(
        new Request("https://supabase.example.test/functions/v1/public-benchmarks", { method }),
        { supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY },
      );
      expect(res.status).toBe(405);
      expect(res.headers.get("Allow")).toBe("GET, HEAD, OPTIONS");
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
      expect(await res.json()).toEqual({ error: "method_not_allowed" });
    }
  });

  it("returns 503 with Cache-Control: no-store when SUPABASE_URL or SUPABASE_ANON_KEY is missing", async () => {
    for (const deps of [
      { supabaseUrl: "", supabaseAnonKey: SUPABASE_ANON_KEY },
      { supabaseUrl: SUPABASE_URL, supabaseAnonKey: "" },
      { supabaseUrl: "not-a-valid-url", supabaseAnonKey: SUPABASE_ANON_KEY },
    ]) {
      const res = await handlePublicBenchmarksRequest(
        new Request("https://supabase.example.test/functions/v1/public-benchmarks"),
        deps,
      );
      expect(res.status).toBe(503);
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      expect(await res.json()).toEqual({ error: "service_unavailable" });
    }

    const head503 = await handlePublicBenchmarksRequest(
      new Request("https://supabase.example.test/functions/v1/public-benchmarks", { method: "HEAD" }),
      { supabaseUrl: "", supabaseAnonKey: "" },
    );
    expect(head503.status).toBe(503);
    expect(head503.headers.get("Cache-Control")).toBe("no-store");
    expect(await head503.text()).toBe("");
  });

  it("returns 502 with redacted error and Cache-Control: no-store on upstream DB or network failure", async () => {
    const secretDbError =
      'permission denied for relation internal_secret_table at host pg-10.0.0.9:5432';
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const dbErrRes = await handlePublicBenchmarksRequest(
        new Request("https://supabase.example.test/functions/v1/public-benchmarks", {
          headers: { "x-request-id": "pb-err-1" },
        }),
        {
          supabaseUrl: SUPABASE_URL,
          supabaseAnonKey: SUPABASE_ANON_KEY,
          fetchImpl: createUpstreamPostgrestMock({
            onRequest() {
              return Response.json({ code: "42501", message: secretDbError }, { status: 403 });
            },
          }),
        },
      );
      expect(dbErrRes.status).toBe(502);
      expect(dbErrRes.headers.get("Cache-Control")).toBe("no-store");
      expect(dbErrRes.headers.get("X-Request-Id")).toBe("pb-err-1");
      const body = await dbErrRes.json();
      expect(body).toEqual({ error: "upstream_unavailable" });
      expect(JSON.stringify(body)).not.toContain("internal_secret_table");
      expect(JSON.stringify(body)).not.toContain("pg-10.0.0.9");
      expect(errSpy).toHaveBeenCalledTimes(1);
      const dbErrLog = JSON.parse(String(errSpy.mock.calls[0]![0]));
      expect(dbErrLog).toMatchObject({
        level: "error",
        component: "edge:public-benchmarks",
        event: "public_benchmarks_upstream_failed",
        request_id: "pb-err-1",
        error: {
          name: "UpstreamQueryError",
          message: secretDbError,
          status: 403,
        },
      });
      expect(typeof dbErrLog.elapsed_ms).toBe("number");

      const netErrRes = await handlePublicBenchmarksRequest(
        new Request("https://supabase.example.test/functions/v1/public-benchmarks"),
        {
          supabaseUrl: SUPABASE_URL,
          supabaseAnonKey: SUPABASE_ANON_KEY,
          fetchImpl: (async () => {
            throw new TypeError("ECONNREFUSED 127.0.0.1:54321");
          }) as typeof fetch,
        },
      );
      expect(netErrRes.status).toBe(502);
      expect(netErrRes.headers.get("Cache-Control")).toBe("no-store");
      const netBody = await netErrRes.json();
      expect(netBody).toEqual({ error: "upstream_unavailable" });
      expect(JSON.stringify(netBody)).not.toContain("ECONNREFUSED");
    } finally {
      errSpy.mockRestore();
    }
  });

  it("falls back to legacy column projections when newer migration columns are absent", async () => {
    const selectsByView = new Map<string, string[]>();
    const fetchImpl = createUpstreamPostgrestMock({
      onRequest(url) {
        const view = url.pathname.split("/").pop() ?? "";
        const select = url.searchParams.get("select") ?? "";
        selectsByView.set(view, [...(selectsByView.get(view) ?? []), select]);

        if (select.includes("median_category_pass_rates")) {
          return Response.json(
            {
              code: "42703",
              message: "column public_community_aggregates.median_category_pass_rates does not exist",
            },
            { status: 400 },
          );
        }
        if (select.includes("category_scores") || select.includes("model_title")) {
          return Response.json(
            {
              code: "42703",
              message: `column ${view}.category_scores does not exist`,
            },
            { status: 400 },
          );
        }
        return undefined;
      },
    });

    const res = await handlePublicBenchmarksRequest(
      new Request("https://supabase.example.test/functions/v1/public-benchmarks"),
      { supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY, fetchImpl },
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe(PUBLIC_CACHE_CONTROL);
    const data = await res.json();
    expect(data.aggregateTotal).toBe(1);
    expect(data.submissionTotal).toBe(1);

    const aggSelects = selectsByView.get("public_community_aggregates") ?? [];
    expect(aggSelects).toHaveLength(4);
    expect(aggSelects[0]).toContain("median_agent_metrics");
    expect(aggSelects[1]).toContain("recommended_launch_config");
    expect(aggSelects[2]).toContain("median_category_pass_rates");
    expect(aggSelects[3]).not.toContain("median_category_pass_rates");

    const subSelects = selectsByView.get("public_benchmark_submissions") ?? [];
    expect(subSelects).toHaveLength(5);
    expect(subSelects[0]).toContain("agent_metrics");
    expect(subSelects[1]).toContain("launch_config");
    expect(subSelects[2]).toContain("category_scores");
    expect(subSelects[3]).toContain("model_title");
    expect(subSelects[4]).not.toContain("model_title");
  });

  it("paginates across multiple pages up to the row cap", async () => {
    const subs = Array.from({ length: 5 }, (_, idx) => ({ ...SAMPLE_SUBMISSION, id: 100 - idx }));
    const offsets: number[] = [];
    const fetchImpl = createUpstreamPostgrestMock({
      aggregates: [SAMPLE_AGGREGATE],
      submissions: subs,
      onRequest(url) {
        if (url.pathname.endsWith("public_benchmark_submissions")) {
          offsets.push(Number(url.searchParams.get("offset") ?? "0"));
        }
        return undefined;
      },
    });

    const res = await handlePublicBenchmarksRequest(
      new Request("https://supabase.example.test/functions/v1/public-benchmarks", {
        headers: { "cf-ray": "ray-pb-cap" },
      }),
      {
        supabaseUrl: SUPABASE_URL,
        supabaseAnonKey: SUPABASE_ANON_KEY,
        fetchImpl,
        pageSize: 2,
        rowCap: 4,
      },
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("X-Request-Id")).toBe("ray-pb-cap");
    const payload = await res.json();
    expect(offsets).toEqual([0, 2]);
    expect(payload.submissions).toHaveLength(4);
    expect(payload.submissionTotal).toBe(5);
  });

  it("enforces upstream fetch timeoutMs and logs structured warnings on column fallback and row cap truncation", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      // 1. Column fallback + row cap warnings
      const subs = Array.from({ length: 3 }, (_, idx) => ({ ...SAMPLE_SUBMISSION, id: 100 - idx }));
      const res = await handlePublicBenchmarksRequest(
        new Request("https://supabase.example.test/functions/v1/public-benchmarks", {
          headers: { "x-request-id": "pb-warn-1" },
        }),
        {
          supabaseUrl: SUPABASE_URL,
          supabaseAnonKey: SUPABASE_ANON_KEY,
          pageSize: 2,
          rowCap: 2,
          fetchImpl: createUpstreamPostgrestMock({
            aggregates: [SAMPLE_AGGREGATE],
            submissions: subs,
            onRequest(url) {
              if ((url.searchParams.get("select") ?? "").includes("median_agent_metrics")) {
                return Response.json(
                  { code: "42703", message: "column public_community_aggregates.median_agent_metrics does not exist" },
                  { status: 400 },
                );
              }
              return undefined;
            },
          }),
        },
      );
      expect(res.status).toBe(200);
      const warns = warnSpy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
      expect(
        warns.some(
          (w) =>
            w.event === "public_benchmarks_column_fallback" &&
            w.view === "public_community_aggregates" &&
            w.from_index === 0 &&
            w.to_index === 1 &&
            w.request_id === "pb-warn-1",
        ),
      ).toBe(true);
      expect(
        warns.some(
          (w) =>
            w.event === "public_benchmarks_row_cap_reached" &&
            w.view === "public_benchmark_submissions" &&
            w.returned === 2 &&
            w.total === 3 &&
            w.row_cap === 2,
        ),
      ).toBe(true);

      // 2. Deterministic upstream timeout via AbortSignal.timeout(timeoutMs)
      const slowFetch: typeof fetch = (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(init.signal?.reason ?? new DOMException("Timed out", "TimeoutError"));
          });
        });

      const timeoutRes = await handlePublicBenchmarksRequest(
        new Request("https://supabase.example.test/functions/v1/public-benchmarks", {
          headers: { "x-request-id": "pb-timeout-1" },
        }),
        {
          supabaseUrl: SUPABASE_URL,
          supabaseAnonKey: SUPABASE_ANON_KEY,
          timeoutMs: 25,
          fetchImpl: slowFetch,
        },
      );
      expect(timeoutRes.status).toBe(502);
      expect(timeoutRes.headers.get("X-Request-Id")).toBe("pb-timeout-1");
      const errLog = JSON.parse(String(errSpy.mock.calls.at(-1)![0]));
      expect(errLog.event).toBe("public_benchmarks_upstream_failed");
      expect(errLog.request_id).toBe("pb-timeout-1");
      expect(errLog.error.message).toContain("timeout:");
    } finally {
      warnSpy.mockRestore();
      errSpy.mockRestore();
    }
  });

  it("advances offset by actual returned page length when Content-Range is missing and db-max-rows < pageSize", async () => {
    const allRows = Array.from({ length: 15 }, (_, idx) => ({ ...SAMPLE_SUBMISSION, id: 15 - idx }));
    const offsets: number[] = [];
    const truncFetch: typeof fetch = (async (input: RequestInfo | URL) => {
      const u = new URL(String(input));
      if (u.pathname.endsWith("public_community_aggregates")) {
        return Response.json([], { status: 200 });
      }
      const offset = Number(u.searchParams.get("offset") ?? "0");
      offsets.push(offset);
      return Response.json(allRows.slice(offset, offset + 5), { status: 200 });
    }) as typeof fetch;

    const res = await handlePublicBenchmarksRequest(
      new Request("https://supabase.example.test/functions/v1/public-benchmarks"),
      {
        supabaseUrl: SUPABASE_URL,
        supabaseAnonKey: SUPABASE_ANON_KEY,
        fetchImpl: truncFetch,
        pageSize: 10,
        rowCap: 100,
      },
    );

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe(PUBLIC_CACHE_CONTROL);
    const body = (await res.json()) as {
      submissions: Array<{ id: number }>;
      submissionTotal: number;
    };
    expect(offsets).toEqual([0, 5, 10, 15]);
    expect(body.submissions.map((r) => r.id)).toEqual(allRows.map((r) => r.id));
    expect(body.submissionTotal).toBe(15);
  });

  it("detects concurrent insert drift across offset pages, retries cleanly, and returns a complete deduplicated snapshot", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const dbRows = [4, 3, 2, 1].map((id) => ({ ...SAMPLE_SUBMISSION, id }));
      let subCalls = 0;
      const driftFetch: typeof fetch = (async (input: RequestInfo | URL) => {
        const u = new URL(String(input));
        if (u.pathname.endsWith("public_community_aggregates")) {
          return Response.json([], { status: 200, headers: { "Content-Range": "*/0" } });
        }
        subCalls += 1;
        if (subCalls === 2) {
          dbRows.unshift({ ...SAMPLE_SUBMISSION, id: 5 });
        }
        const offset = Number(u.searchParams.get("offset") ?? "0");
        const limit = Number(u.searchParams.get("limit") ?? "2");
        const slice = dbRows.slice(offset, offset + limit);
        const end = slice.length > 0 ? offset + slice.length - 1 : 0;
        const range = slice.length > 0 ? `${offset}-${end}/${dbRows.length}` : `*/${dbRows.length}`;
        return Response.json(slice, { status: 200, headers: { "Content-Range": range } });
      }) as typeof fetch;

      const res = await handlePublicBenchmarksRequest(
        new Request("https://supabase.example.test/functions/v1/public-benchmarks", {
          headers: { "x-request-id": "pb-drift-retry" },
        }),
        {
          supabaseUrl: SUPABASE_URL,
          supabaseAnonKey: SUPABASE_ANON_KEY,
          fetchImpl: driftFetch,
          pageSize: 2,
          rowCap: 10,
        },
      );

      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe(PUBLIC_CACHE_CONTROL);
      const body = (await res.json()) as {
        submissions: Array<{ id: number }>;
        submissionTotal: number;
      };
      expect(body.submissions.map((r) => r.id)).toEqual([5, 4, 3, 2, 1]);
      expect(body.submissionTotal).toBe(5);
      expect(subCalls).toBe(5);

      const warns = warnSpy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
      expect(
        warns.some(
          (w) =>
            w.event === "public_benchmarks_pagination_retry" &&
            w.view === "public_benchmark_submissions" &&
            w.attempt === 1 &&
            w.request_id === "pb-drift-retry",
        ),
      ).toBe(true);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("detects duplicate-row drift without Content-Range and distinguishes agent-interaction aggregates by context_tier", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const agg128 = {
        ...SAMPLE_AGGREGATE,
        suite: "agent-interaction",
        agent_id: "codex",
        median_agent_metrics: { context_tier: 128000 },
      };
      const agg200 = {
        ...SAMPLE_AGGREGATE,
        suite: "agent-interaction",
        agent_id: "codex",
        median_agent_metrics: { context_tier: 200000 },
      };
      const dbSubs = [4, 3, 2, 1].map((id) => ({ ...SAMPLE_SUBMISSION, id }));
      let subCalls = 0;

      const noRangeDriftFetch: typeof fetch = (async (input: RequestInfo | URL) => {
        const u = new URL(String(input));
        const offset = Number(u.searchParams.get("offset") ?? "0");
        const limit = Number(u.searchParams.get("limit") ?? "2");
        if (u.pathname.endsWith("public_community_aggregates")) {
          const aggs = [agg128, agg200];
          return Response.json(aggs.slice(offset, offset + limit), { status: 200 });
        }
        subCalls += 1;
        if (subCalls === 2) {
          dbSubs.unshift({ ...SAMPLE_SUBMISSION, id: 5 });
        }
        return Response.json(dbSubs.slice(offset, offset + limit), { status: 200 });
      }) as typeof fetch;

      const res = await handlePublicBenchmarksRequest(
        new Request("https://supabase.example.test/functions/v1/public-benchmarks"),
        {
          supabaseUrl: SUPABASE_URL,
          supabaseAnonKey: SUPABASE_ANON_KEY,
          fetchImpl: noRangeDriftFetch,
          pageSize: 2,
          rowCap: 10,
        },
      );

      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        aggregates: unknown[];
        submissions: Array<{ id: number }>;
        aggregateTotal: number;
        submissionTotal: number;
      };
      expect(body.aggregates).toHaveLength(2);
      expect(body.aggregateTotal).toBe(2);
      expect(body.submissions.map((r) => r.id)).toEqual([5, 4, 3, 2, 1]);
      expect(body.submissionTotal).toBe(5);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("fails with 503 no-store instead of caching truncated or persistently drifting snapshots", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      // 1. Persistent concurrent insert drift across both attempts
      let nextId = 10;
      const persistentRows = [4, 3, 2, 1].map((id) => ({ ...SAMPLE_SUBMISSION, id }));
      const persistentDriftFetch: typeof fetch = (async (input: RequestInfo | URL) => {
        const u = new URL(String(input));
        if (u.pathname.endsWith("public_community_aggregates")) {
          return Response.json([], { status: 200, headers: { "Content-Range": "*/0" } });
        }
        const offset = Number(u.searchParams.get("offset") ?? "0");
        const limit = Number(u.searchParams.get("limit") ?? "2");
        if (offset > 0) {
          persistentRows.unshift({ ...SAMPLE_SUBMISSION, id: nextId++ });
        }
        const slice = persistentRows.slice(offset, offset + limit);
        const end = slice.length > 0 ? offset + slice.length - 1 : 0;
        return Response.json(slice, {
          status: 200,
          headers: { "Content-Range": `${offset}-${end}/${persistentRows.length}` },
        });
      }) as typeof fetch;

      const driftRes = await handlePublicBenchmarksRequest(
        new Request("https://supabase.example.test/functions/v1/public-benchmarks", {
          headers: { "x-request-id": "pb-persist-drift" },
        }),
        {
          supabaseUrl: SUPABASE_URL,
          supabaseAnonKey: SUPABASE_ANON_KEY,
          fetchImpl: persistentDriftFetch,
          pageSize: 2,
          rowCap: 10,
        },
      );
      expect(driftRes.status).toBe(503);
      expect(driftRes.headers.get("Cache-Control")).toBe("no-store");
      expect(driftRes.headers.get("X-Request-Id")).toBe("pb-persist-drift");
      expect(await driftRes.json()).toEqual({ error: "snapshot_inconsistent" });

      // 2. Premature EOF truncation (Content-Range claims 10 rows, page 2 returns [])
      const prematureEofFetch: typeof fetch = (async (input: RequestInfo | URL) => {
        const u = new URL(String(input));
        if (u.pathname.endsWith("public_community_aggregates")) {
          return Response.json([], { status: 200, headers: { "Content-Range": "*/0" } });
        }
        const offset = Number(u.searchParams.get("offset") ?? "0");
        if (offset === 0) {
          return Response.json(
            [
              { ...SAMPLE_SUBMISSION, id: 2 },
              { ...SAMPLE_SUBMISSION, id: 1 },
            ],
            { status: 200, headers: { "Content-Range": "0-1/10" } },
          );
        }
        return Response.json([], { status: 200, headers: { "Content-Range": "*/10" } });
      }) as typeof fetch;

      const eofRes = await handlePublicBenchmarksRequest(
        new Request("https://supabase.example.test/functions/v1/public-benchmarks", {
          method: "HEAD",
          headers: { "x-request-id": "pb-premature-eof" },
        }),
        {
          supabaseUrl: SUPABASE_URL,
          supabaseAnonKey: SUPABASE_ANON_KEY,
          fetchImpl: prematureEofFetch,
          pageSize: 2,
          rowCap: 10,
        },
      );
      expect(eofRes.status).toBe(503);
      expect(eofRes.headers.get("Cache-Control")).toBe("no-store");
      expect(eofRes.headers.get("X-Request-Id")).toBe("pb-premature-eof");
      expect(await eofRes.text()).toBe("");

      const errEvents = errSpy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
      expect(
        errEvents.some(
          (e) =>
            e.event === "public_benchmarks_snapshot_inconsistent" &&
            e.request_id === "pb-persist-drift",
        ),
      ).toBe(true);
      expect(
        errEvents.some(
          (e) =>
            e.event === "public_benchmarks_snapshot_inconsistent" &&
            e.request_id === "pb-premature-eof" &&
            String(e.reason).startsWith("premature_eof:"),
        ),
      ).toBe(true);
    } finally {
      warnSpy.mockRestore();
      errSpy.mockRestore();
    }
  });
});

describe("client fetchPublicBenchmarks() Edge cache & zero-downtime PostgREST fallback", () => {
  beforeEach(() => {
    resetPublicBenchmarksCacheForTests();
  });

  afterEach(() => {
    resetPublicBenchmarksCacheForTests();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("fetches Edge endpoint without auth/cookies, sends If-None-Match on revalidation, reuses cache on 304, and updates on new 200 ETag", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", `${SUPABASE_URL}/`);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");

    const v1Payload = {
      aggregates: [SAMPLE_AGGREGATE],
      submissions: [SAMPLE_SUBMISSION],
      aggregateTotal: 1,
      submissionTotal: 1,
    };
    const v2Payload = {
      aggregates: [SAMPLE_AGGREGATE],
      submissions: [SAMPLE_SUBMISSION, { ...SAMPLE_SUBMISSION, id: 43 }],
      aggregateTotal: 1,
      submissionTotal: 2,
    };
    const etagV1 = `"${"1".repeat(64)}"`;
    const etagV2 = `"${"2".repeat(64)}"`;

    const calls: Array<{ url: string; init?: RequestInit }> = [];
    let stage = 0;

    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      calls.push({ url, init });
      stage += 1;
      if (stage === 1) {
        return Response.json(v1Payload, {
          status: 200,
          headers: {
            ETag: etagV1,
            "Cache-Control": PUBLIC_CACHE_CONTROL,
          },
        });
      }
      if (stage === 2) {
        return new Response(null, {
          status: 304,
          headers: {
            ETag: etagV1,
            "Cache-Control": PUBLIC_CACHE_CONTROL,
          },
        });
      }
      if (stage === 3) {
        return Response.json(v2Payload, {
          status: 200,
          headers: {
            ETag: etagV2,
            "Cache-Control": PUBLIC_CACHE_CONTROL,
          },
        });
      }
      return new Response(null, {
        status: 304,
        headers: { ETag: etagV2 },
      });
    });

    // 1. Cold call: no If-None-Match, no Authorization, no cookies.
    const first = await fetchPublicBenchmarks();
    expect(first).toEqual(v1Payload);
    expect(calls[0]?.url).toBe(`${SUPABASE_URL}/functions/v1/public-benchmarks`);
    expect(calls[0]?.init?.credentials).toBe("omit");
    expect(calls[0]?.init?.headers).toBeUndefined();

    // 2. Revalidation: sends If-None-Match v1, receives 304, returns exact cached object without reparsing.
    const second = await fetchPublicBenchmarks();
    expect(second).toBe(first);
    const secondHeaders = new Headers(calls[1]?.init?.headers);
    expect(secondHeaders.get("If-None-Match")).toBe(etagV1);
    expect(secondHeaders.get("Authorization")).toBeNull();
    expect(calls[1]?.init?.credentials).toBe("omit");

    // 3. Updated data: sends If-None-Match v1, receives 200 with new ETag v2, updates cache.
    const third = await fetchPublicBenchmarks();
    expect(third).toEqual(v2Payload);
    expect(new Headers(calls[2]?.init?.headers).get("If-None-Match")).toBe(etagV1);

    // 4. Subsequent revalidation sends updated ETag v2 and returns v2 cached object on 304.
    const fourth = await fetchPublicBenchmarks();
    expect(fourth).toBe(third);
    expect(new Headers(calls[3]?.init?.headers).get("If-None-Match")).toBe(etagV2);
  });

  it("works end-to-end against handlePublicBenchmarksRequest across 200, 304, and data updates", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");

    let upstreamSubmissions = [SAMPLE_SUBMISSION];
    const upstreamFetch = createUpstreamPostgrestMock({
      aggregates: [SAMPLE_AGGREGATE],
      submissions: upstreamSubmissions,
      onRequest(url) {
        if (url.pathname.endsWith("public_benchmark_submissions")) {
          return Response.json(upstreamSubmissions, {
            headers: { "Content-Range": `0-${upstreamSubmissions.length - 1}/${upstreamSubmissions.length}` },
          });
        }
        return undefined;
      },
    });

    const statuses: number[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      const res = await handlePublicBenchmarksRequest(req, {
        supabaseUrl: SUPABASE_URL,
        supabaseAnonKey: SUPABASE_ANON_KEY,
        fetchImpl: upstreamFetch,
      });
      statuses.push(res.status);
      return res;
    });

    const first = await fetchPublicBenchmarks();
    expect(first.submissionTotal).toBe(1);

    const second = await fetchPublicBenchmarks();
    expect(second).toBe(first);

    upstreamSubmissions = [SAMPLE_SUBMISSION, { ...SAMPLE_SUBMISSION, id: 99 }];
    const third = await fetchPublicBenchmarks();
    expect(third.submissionTotal).toBe(2);

    const fourth = await fetchPublicBenchmarks();
    expect(fourth).toBe(third);

    expect(statuses).toEqual([200, 304, 200, 304]);
  });

  it("falls back cleanly to direct PostgREST when Edge endpoint returns 404, invalid payload, or fails on network", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");

    const visitedPaths: string[] = [];
    let edgeMode: "404" | "invalid_shape" | "network_error" = "404";

    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      visitedPaths.push(url.pathname);
      if (url.pathname === "/functions/v1/public-benchmarks") {
        if (edgeMode === "404") {
          return new Response("Not Found", { status: 404 });
        }
        if (edgeMode === "invalid_shape") {
          return Response.json({ aggregates: [], submissions: [], aggregateTotal: -1, submissionTotal: 0 });
        }
        throw new TypeError("Failed to fetch");
      }
      if (url.pathname.endsWith("/public_community_aggregates")) {
        return Response.json([SAMPLE_AGGREGATE], {
          headers: { "Content-Range": "0-0/1" },
        });
      }
      if (url.pathname.endsWith("/public_benchmark_submissions")) {
        return Response.json([SAMPLE_SUBMISSION], {
          headers: { "Content-Range": "0-0/1" },
        });
      }
      return new Response("unexpected", { status: 500 });
    });

    for (const mode of ["404", "invalid_shape", "network_error"] as const) {
      visitedPaths.length = 0;
      edgeMode = mode;
      const result = await fetchPublicBenchmarks();
      expect(result).toEqual({
        aggregates: [SAMPLE_AGGREGATE],
        submissions: [SAMPLE_SUBMISSION],
        aggregateTotal: 1,
        submissionTotal: 1,
      });
      expect(visitedPaths).toContain("/functions/v1/public-benchmarks");
      expect(visitedPaths).toContain("/rest/v1/public_community_aggregates");
      expect(visitedPaths).toContain("/rest/v1/public_benchmark_submissions");
    }
  });

  it("returns fresh data when Edge responds 200 without an ETag header and does not send If-None-Match", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", SUPABASE_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");

    const payload = {
      aggregates: [SAMPLE_AGGREGATE],
      submissions: [SAMPLE_SUBMISSION],
      aggregateTotal: 1,
      submissionTotal: 1,
    };
    const seenHeaders: Array<HeadersInit | undefined> = [];

    vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
      seenHeaders.push(init?.headers);
      return Response.json(payload, { status: 200 });
    });

    expect(await fetchPublicBenchmarks()).toEqual(payload);
    expect(await fetchPublicBenchmarks()).toEqual(payload);
    expect(seenHeaders).toEqual([undefined, undefined]);
  });
});

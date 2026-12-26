import { afterEach, expect, it, vi } from "vitest";

import { checkAmIAdmin } from "@/modules/admin/client-api";
import {
  ensureAndFetchMyProfile,
  fetchMySubmissions,
  fetchPublicBenchmarks,
  fetchPublicBenchmarkSvgs,
  fetchPublicUserSubmissions,
  resetPublicBenchmarksCacheForTests,
} from "@/modules/community/client-api";
import {
  deleteMyFeedbackTicket,
  fetchMyFeedbackAttachmentUrls,
  submitFeedbackTicket,
} from "@/modules/community/feedback-client-api";
import { fetchAllPages } from "@/modules/community/paged-fetch";

afterEach(() => {
  resetPublicBenchmarksCacheForTests();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("keeps pelican submissions in the gallery and owner history, outside public benchmark rows and counts", async () => {
  const core = { id: 1, suite: "zh-core", speed_tps: 25 };
  const pelican = { id: 2, suite: "zh-svg-pelican", speed_tps: 30 };
  const artwork = { submission_id: pelican.id, suite: pelican.suite, case_id: "svg-pelican-01", svg: "<svg/>" };
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const filter = url.searchParams.get("suite");
    const source = url.pathname.endsWith("/public_benchmark_svgs") ? [artwork] : [core, pelican];
    const rows = source.filter(({ suite }) => filter !== `neq.${suite}`);
    return Response.json(rows, { headers: { "Content-Range": `0-${rows.length - 1}/${rows.length}` } });
  });

  expect(await fetchPublicBenchmarks()).toEqual({
    submissions: [core],
    submissionTotal: 1,
    aggregates: [core],
    aggregateTotal: 1,
  });
  expect(await fetchPublicUserSubmissions("alice")).toEqual([core]);
  expect(await fetchPublicBenchmarkSvgs(0, 23)).toEqual({ rows: [artwork], total: 1 });
  expect(await fetchMySubmissions()).toEqual([core, pelican]);
});

it("falls back to legacy SVG gallery columns when model identity columns are not yet migrated", async () => {
  const artwork = { submission_id: 2, case_id: "svg-pelican-01", svg: "<svg/>", artifact_id: "trunk40" };
  const selects: string[] = [];
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const select = url.searchParams.get("select") ?? "";
    selects.push(select);
    if (select.includes("model_title")) {
      return Response.json(
        { code: "42703", message: 'column public_benchmark_svgs.model_title does not exist' },
        { status: 400 },
      );
    }
    return Response.json([artwork], { headers: { "Content-Range": "0-0/1" } });
  });

  expect(await fetchPublicBenchmarkSvgs(0, 23)).toEqual({ rows: [artwork], total: 1 });
  expect(selects).toHaveLength(2);
  expect(selects[0]).toContain("model_title");
  expect(selects[1]).not.toContain("model_title");
});

it("falls back cleanly when migration 0011 category score columns are not yet deployed", async () => {
  const agg = { artifact_id: "qwen3-8b", suite: "zh-os-ops", median_tps: 55 };
  const sub = { id: 7, artifact_id: "qwen3-8b", suite: "zh-os-ops", speed_tps: 55 };
  const selectsByPath = new Map<string, string[]>();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const table = url.pathname.split("/").pop() ?? "";
    const select = url.searchParams.get("select") ?? "";
    selectsByPath.set(table, [...(selectsByPath.get(table) ?? []), select]);

    if (select.includes("median_category_pass_rates")) {
      return Response.json(
        { code: "42703", message: "column public_community_aggregates.median_category_pass_rates does not exist" },
        { status: 400 },
      );
    }
    if (select.includes("category_scores")) {
      return Response.json(
        { code: "42703", message: `column ${table}.category_scores does not exist` },
        { status: 400 },
      );
    }
    const rows = table === "public_community_aggregates" ? [agg] : [sub];
    return Response.json(rows, { headers: { "Content-Range": "0-0/1" } });
  });

  expect(await fetchPublicBenchmarks()).toEqual({
    aggregates: [agg],
    aggregateTotal: 1,
    submissions: [sub],
    submissionTotal: 1,
  });
  expect(await fetchPublicUserSubmissions("alice")).toEqual([sub]);
  expect(await fetchMySubmissions()).toEqual([sub]);

  expect(selectsByPath.get("public_community_aggregates")?.[0]).toContain("recommended_launch_config");
  expect(selectsByPath.get("public_community_aggregates")?.at(-1)).not.toContain("median_category_pass_rates");
  expect(selectsByPath.get("public_benchmark_submissions")?.[0]).toContain("launch_config");
  expect(selectsByPath.get("public_benchmark_submissions")?.at(-1)).not.toContain("category_scores");
  expect(selectsByPath.get("benchmark_submissions")?.[0]).toContain("launch_config");
  expect(selectsByPath.get("benchmark_submissions")?.at(-1)).not.toContain("category_scores");
});

it("logs structured warnings on Edge fallback and column downgrade, and errors on checkAmIAdmin RPC failure", async () => {
  const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");

  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname === "/functions/v1/public-benchmarks") {
      return new Response("upstream down", { status: 503 });
    }
    const select = url.searchParams.get("select") ?? "";
    if (select.includes("median_agent_metrics")) {
      return Response.json(
        { code: "42703", message: "column public_community_aggregates.median_agent_metrics does not exist" },
        { status: 400 },
      );
    }
    return Response.json([], { headers: { "Content-Range": "*/0" } });
  });

  await fetchPublicBenchmarks();
  const warns = warnSpy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
  expect(warns.some((w) => w.event === "public_benchmarks_edge_fallback" && w.status === 503)).toBe(true);
  expect(
    warns.some(
      (w) =>
        w.event === "community_column_fallback" &&
        w.source === "public_community_aggregates" &&
        w.from_index === 0 &&
        w.to_index === 1,
    ),
  ).toBe(true);

  const supabaseBrowser = await import("@/lib/supabase-browser");
  const fakeClient = {
    auth: { getSession: async () => ({ data: { session: { access_token: "tok" } } }) },
    rpc: async () => ({ data: null, error: { message: "rpc boom", code: "57014" } }),
  };
  vi.spyOn(supabaseBrowser, "getSupabaseBrowserClient").mockReturnValue(
    fakeClient as unknown as ReturnType<typeof supabaseBrowser.getSupabaseBrowserClient>,
  );

  expect(await checkAmIAdmin()).toBe(false);
  expect(errSpy).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(errSpy.mock.calls[0]![0]))).toMatchObject({
    level: "error",
    component: "admin:client-api",
    event: "admin_check_rpc_failed",
    error: { message: "rpc boom", code: "57014" },
  });
});

it("prevents out-of-order concurrent ETag responses from poisoning the public benchmarks cache", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");

  const v1Payload = {
    aggregates: [{ artifact_id: "stale-v1" }],
    submissions: [],
    aggregateTotal: 1,
    submissionTotal: 0,
  };
  const v2Payload = {
    aggregates: [{ artifact_id: "fresh-v2" }],
    submissions: [],
    aggregateTotal: 1,
    submissionTotal: 0,
  };

  let releaseSlowReq!: (res: Response) => void;
  let callCount = 0;

  vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    callCount += 1;
    const inm = new Headers(init?.headers).get("If-None-Match");
    if (callCount === 1) {
      return Response.json(v1Payload, { status: 200, headers: { etag: '"v1"' } });
    }
    if (callCount === 2) {
      expect(inm).toBe('"v1"');
      return new Promise<Response>((resolve) => {
        releaseSlowReq = resolve;
      });
    }
    if (callCount === 3) {
      return Response.json(v2Payload, { status: 200, headers: { etag: '"v2"' } });
    }
    expect(inm).toBe('"v2"');
    return new Response(null, { status: 304, headers: { etag: '"v2"' } });
  });

  const seed = await fetchPublicBenchmarks();
  expect(seed.aggregates[0]?.artifact_id).toBe("stale-v1");

  const reqA = fetchPublicBenchmarks();
  const reqB = fetchPublicBenchmarks();

  const resB = await reqB;
  expect(resB.aggregates[0]?.artifact_id).toBe("fresh-v2");

  releaseSlowReq(new Response(null, { status: 304, headers: { etag: '"v2"' } }));
  const resA = await reqA;
  expect(resA.aggregates[0]?.artifact_id).toBe("fresh-v2");

  const resC = await fetchPublicBenchmarks();
  expect(resC.aggregates[0]?.artifact_id).toBe("fresh-v2");

  // Slow 200 V1 resolving after fast 200 V2 must not overwrite cached V2.
  resetPublicBenchmarksCacheForTests();
  let releaseSlow200!: (res: Response) => void;
  let seqCall = 0;
  vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) => {
    seqCall += 1;
    if (seqCall === 1) {
      return new Promise<Response>((resolve) => {
        releaseSlow200 = resolve;
      });
    }
    if (seqCall === 2) {
      return Response.json(v2Payload, { status: 200, headers: { etag: '"v2"' } });
    }
    expect(new Headers(init?.headers).get("If-None-Match")).toBe('"v2"');
    return new Response(null, { status: 304, headers: { etag: '"v2"' } });
  });

  const slowReq = fetchPublicBenchmarks();
  const fastReq = fetchPublicBenchmarks();
  expect((await fastReq).aggregates[0]?.artifact_id).toBe("fresh-v2");
  releaseSlow200(Response.json(v1Payload, { status: 200, headers: { etag: '"v1"' } }));
  expect((await slowReq).aggregates[0]?.artifact_id).toBe("fresh-v2");
  expect((await fetchPublicBenchmarks()).aggregates[0]?.artifact_id).toBe("fresh-v2");

  // Single-request 304 with mismatched ETag must not poison cache; falls back to PostgREST.
  resetPublicBenchmarksCacheForTests();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
  let mismatchCall = 0;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname === "/functions/v1/public-benchmarks") {
      mismatchCall += 1;
      if (mismatchCall === 1) {
        return Response.json(v1Payload, { status: 200, headers: { etag: '"v1"' } });
      }
      return new Response(null, { status: 304, headers: { etag: '"v2-wrong"' } });
    }
    if (url.pathname.endsWith("/public_community_aggregates")) {
      return Response.json(v2Payload.aggregates, { headers: { "Content-Range": "0-0/1" } });
    }
    return Response.json([], { headers: { "Content-Range": "*/0" } });
  });
  expect((await fetchPublicBenchmarks()).aggregates[0]?.artifact_id).toBe("stale-v1");
  expect((await fetchPublicBenchmarks()).aggregates[0]?.artifact_id).toBe("fresh-v2");
});

it("times out stalled Edge fetches via AbortSignal, rejects truncated/malformed payloads, and throws on Edge 500 without publishable key", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");

  const fallbackAgg = { artifact_id: "fallback-model", suite: "zh-core" };
  let observedSignal: AbortSignal | null | undefined;
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname === "/functions/v1/public-benchmarks") {
      observedSignal = init?.signal;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("Aborted", "AbortError")),
        );
      });
    }
    if (url.pathname.endsWith("/public_community_aggregates")) {
      return Promise.resolve(Response.json([fallbackAgg], { headers: { "Content-Range": "0-0/1" } }));
    }
    return Promise.resolve(Response.json([], { headers: { "Content-Range": "*/0" } }));
  });

  const timedOut = await fetchPublicBenchmarks({ edgeTimeoutMs: 20 });
  expect(observedSignal).toBeInstanceOf(AbortSignal);
  expect(observedSignal?.aborted).toBe(true);
  expect(timedOut.aggregates).toEqual([fallbackAgg]);

  // Truncated/contradictory & non-object Edge payloads must be rejected and fall back to PostgREST.
  for (const badPayload of [
    { aggregates: [], submissions: [], aggregateTotal: 500, submissionTotal: 0 },
    { aggregates: [], submissions: [], aggregateTotal: 0, submissionTotal: 12 },
    { aggregates: [null], submissions: [], aggregateTotal: 1, submissionTotal: 0 },
    { aggregates: [{}], submissions: [], aggregateTotal: 1, submissionTotal: 0 },
    { aggregates: [{ artifact_id: "m1" }], submissions: [], aggregateTotal: 0, submissionTotal: 0 },
  ]) {
    resetPublicBenchmarksCacheForTests();
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.pathname === "/functions/v1/public-benchmarks") {
        return Response.json(badPayload, { status: 200, headers: { etag: '"bad"' } });
      }
      if (url.pathname.endsWith("/public_community_aggregates")) {
        return Response.json([fallbackAgg], { headers: { "Content-Range": "0-0/1" } });
      }
      return Response.json([], { headers: { "Content-Range": "*/0" } });
    });
    const res = await fetchPublicBenchmarks();
    expect(res.aggregates).toEqual([fallbackAgg]);
  }

  // Without publishable key (client === null), an Edge 500 surfaces an error instead of returning empty data.
  const supabaseBrowser = await import("@/lib/supabase-browser");
  vi.spyOn(supabaseBrowser, "getSupabaseBrowserClient").mockReturnValue(null);
  resetPublicBenchmarksCacheForTests();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
  vi.stubGlobal("fetch", async () => new Response("Internal Server Error", { status: 500 }));
  await expect(fetchPublicBenchmarks()).rejects.toThrow(/Failed to fetch public benchmarks \(http_500\)/);

  // Static-only mode (no Supabase URL configured) still returns empty data cleanly.
  resetPublicBenchmarksCacheForTests();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
  expect(await fetchPublicBenchmarks()).toEqual({
    aggregates: [],
    submissions: [],
    aggregateTotal: 0,
    submissionTotal: 0,
  });
});

it("fetchAllPages validates pageSize, advances by page.length under max_rows, clamps to cap, and throws on truncation", async () => {
  await expect(
    fetchAllPages(async () => ({ data: [{ id: 1 }], error: null, count: null }), {
      pageSize: 0,
      cap: 5,
    }),
  ).rejects.toThrow(/Invalid pageSize/);

  const dbRows = Array.from({ length: 1800 }, (_, i) => ({ id: i }));
  const uncappedCountNull = await fetchAllPages(
    async (from, to) => ({
      data: dbRows.slice(from, Math.min(to + 1, from + 500)),
      error: null,
      count: null,
    }),
    { pageSize: 1000, cap: 5000 },
  );
  expect(uncappedCountNull.rows).toHaveLength(1800);
  expect(uncappedCountNull.total).toBe(1800);

  const clamped = await fetchAllPages(
    async () => ({
      data: Array.from({ length: 120 }, (_, i) => ({ id: i })),
      error: null,
      count: 120,
    }),
    { pageSize: 50, cap: 100 },
  );
  expect(clamped.rows).toHaveLength(100);
  expect(clamped.total).toBe(120);

  await expect(
    fetchAllPages(
      async (from, to) =>
        from === 0
          ? {
              data: Array.from({ length: to - from + 1 }, (_, i) => ({ id: i })),
              error: null,
              count: 2500,
            }
          : { data: null, error: null, count: null },
      { pageSize: 1000, cap: 5000 },
    ),
  ).rejects.toThrow(/Pagination truncated/);
});

it("ensureAndFetchMyProfile surfaces real RPC errors and only falls back to maybeSingle on missing-RPC errors", async () => {
  const supabaseBrowser = await import("@/lib/supabase-browser");
  const fallbackProfile = {
    id: 1,
    user_id: "u-1",
    github_id: "123",
    github_login: "alice",
    display_name: "Alice",
    avatar_url: "",
    bio: "",
    trust_level: "standard",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  };

  // Real permission/DB RPC error must be surfaced, not swallowed into null.
  const maybeSingleSpy = vi.fn(async () => ({ data: null, error: null }));
  vi.spyOn(supabaseBrowser, "getSupabaseBrowserClient").mockReturnValue({
    rpc: vi.fn(async () => ({
      data: null,
      error: { code: "42501", message: "permission denied for function ensure_my_profile" },
    })),
    from: vi.fn(() => ({ select: () => ({ maybeSingle: maybeSingleSpy }) })),
  } as unknown as ReturnType<typeof supabaseBrowser.getSupabaseBrowserClient>);

  await expect(ensureAndFetchMyProfile("en")).rejects.toThrow(
    /permission denied for function ensure_my_profile/,
  );
  expect(maybeSingleSpy).not.toHaveBeenCalled();

  // Missing-RPC errors (PGRST202, 42883, HTTP 404) fall back cleanly to user_profiles.maybeSingle().
  for (const missingRes of [
    { data: null, error: { code: "PGRST202", message: "Could not find the function" } },
    { data: null, error: { code: "42883", message: "function ensure_my_profile() does not exist" } },
    { data: null, error: { message: "Not Found" }, status: 404 },
  ]) {
    const fbSpy = vi.fn(async () => ({ data: fallbackProfile, error: null }));
    vi.spyOn(supabaseBrowser, "getSupabaseBrowserClient").mockReturnValue({
      rpc: vi.fn(async () => missingRes),
      from: vi.fn(() => ({ select: () => ({ maybeSingle: fbSpy }) })),
    } as unknown as ReturnType<typeof supabaseBrowser.getSupabaseBrowserClient>);

    expect(await ensureAndFetchMyProfile("en")).toEqual(fallbackProfile);
    expect(fbSpy).toHaveBeenCalledTimes(1);
  }
});

it("feedback-client-api surfaces per-entry signing errors, bounds request timeouts, and verifies DELETE responses", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  const supabaseBrowser = await import("@/lib/supabase-browser");
  const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

  // 1. 100% per-entry signing failures throw instead of returning {}.
  vi.spyOn(supabaseBrowser, "getSupabaseBrowserClient").mockReturnValue({
    auth: { getSession: async () => ({ data: { session: { access_token: "tok_test" } } }) },
    storage: {
      from: () => ({
        createSignedUrls: async () => ({
          data: [
            { path: "u1/a.png", signedUrl: null, error: "Object not found" },
            { path: "u1/b.png", signedUrl: null, error: "RLS denied" },
          ],
          error: null,
        }),
      }),
    },
  } as unknown as ReturnType<typeof supabaseBrowser.getSupabaseBrowserClient>);

  await expect(fetchMyFeedbackAttachmentUrls(["u1/a.png", "u1/b.png"], "en")).rejects.toThrow(
    /Failed to load screenshot links/,
  );

  // Partial failure logs warning and returns valid URLs.
  vi.spyOn(supabaseBrowser, "getSupabaseBrowserClient").mockReturnValue({
    auth: { getSession: async () => ({ data: { session: { access_token: "tok_test" } } }) },
    storage: {
      from: () => ({
        createSignedUrls: async () => ({
          data: [
            { path: "u1/a.png", signedUrl: "https://signed.example/a.png", error: null },
            { path: "u1/b.png", signedUrl: null, error: "Object not found" },
          ],
          error: null,
        }),
      }),
    },
  } as unknown as ReturnType<typeof supabaseBrowser.getSupabaseBrowserClient>);

  expect(await fetchMyFeedbackAttachmentUrls(["u1/a.png", "u1/b.png"], "en")).toEqual({
    "u1/a.png": "https://signed.example/a.png",
  });
  expect(warnSpy).toHaveBeenCalledTimes(1);

  // 2. deleteMyFeedbackTicket rejects 200 HTML proxy page and passes AbortSignal.
  let deleteSignal: AbortSignal | null | undefined;
  vi.stubGlobal("fetch", async (_url: RequestInfo | URL, init?: RequestInit) => {
    deleteSignal = init?.signal;
    return new Response("<html><body>Login Required</body></html>", {
      status: 200,
      headers: { "content-type": "text/html" },
    });
  });
  await expect(deleteMyFeedbackTicket(99, "en")).rejects.toThrow(/Failed to delete feedback/);
  expect(deleteSignal).toBeInstanceOf(AbortSignal);

  // Valid 200 JSON confirmation and 204 No Content succeed.
  vi.stubGlobal(
    "fetch",
    async () =>
      new Response(JSON.stringify({ outcome: "deleted", ticket_id: 99 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
  );
  await expect(deleteMyFeedbackTicket(99, "en")).resolves.toBeUndefined();

  vi.stubGlobal("fetch", async () => new Response(null, { status: 204 }));
  await expect(deleteMyFeedbackTicket(99, "en")).resolves.toBeUndefined();

  // 3. Stalled submitFeedbackTicket and deleteMyFeedbackTicket time out via AbortController.
  const hangingFetch = (_url: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () =>
        reject(new DOMException("Aborted", "AbortError")),
      );
    });
  vi.stubGlobal("fetch", hangingFetch);

  await expect(
    submitFeedbackTicket(
      { schema_version: "feedback-ticket.v1", source: "web", category: "bug", title: "Timeout test" },
      "en",
      { timeoutMs: 20 },
    ),
  ).rejects.toThrow(/Network request failed|Unable to reach/);
  await expect(deleteMyFeedbackTicket(99, "en", { timeoutMs: 20 })).rejects.toThrow(
    /Network request failed|Unable to reach/,
  );
});

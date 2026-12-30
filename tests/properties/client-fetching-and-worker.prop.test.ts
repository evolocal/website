import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as supabaseBrowser from "@/lib/supabase-browser";
import { MCP_TOOLS, listBenchmarksArgsSchema, listFeedArgsSchema, listToolsArgsSchema, searchArgsSchema, toolDetailArgsSchema } from "@/modules/agent-ready/mcp-tools";
import * as agentSearch from "@/modules/agent-ready/search";
import type { AgentDataProvider } from "@/modules/agent-ready/types";
import { fetchPublicBenchmarks, resetPublicBenchmarksCacheForTests } from "@/modules/community/client-api";
import { deleteMyFeedbackTicket, fetchMyFeedbackAttachmentUrls } from "@/modules/community/feedback-client-api";
import { feedbackSubmitResultSchema } from "@/modules/community/feedback-contracts";
import { fetchInferYardReleaseBrowser, resetInferYardReleaseCache } from "@/modules/community/inferyard-release";
import { fetchOfficialCatalogData } from "@/modules/community/official-catalog";
import { fetchAllPages } from "@/modules/community/paged-fetch";
import type { StaticBlogRecord, StaticFeedRecord, StaticToolRecord } from "@/modules/static/types";
import { handleWorkerFetch, type AssetsFetcher } from "../../worker/index";

const ORIGIN = "https://evolocal.ai";
const REQUEST_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;

function silenceConsole() {
  for (const m of ["error", "warn", "log"] as const) vi.spyOn(console, m).mockImplementation(() => {});
}

const makeTool = (i: number): StaticToolRecord => ({
  slug: `llamacpp-tool-${i}`, name: `LlamaCpp Tool ${i}`, tagline: "Local llamacpp runtime",
  category: "inference", platforms: ["macos", "linux"], license: "MIT", isOpenSource: true,
  pricing: "open", hardware: "cpu", stars: 1000 - i, featured: i === 0,
  verifiedAt: "2026-12-01T00:00:00.000Z", searchTitle: `llamacpp tool ${i}`, searchBody: "llamacpp gguf runtime",
});

const makePost = (i: number): StaticBlogRecord => ({
  slug: `llamacpp-post-${i}`, issueNumber: i + 1, title: `LlamaCpp Guide ${i}`,
  description: "Guide description", summary: "Guide summary", author: "tester", tags: ["llamacpp"],
  publishedAt: `2026-12-${String((i % 28) + 1).padStart(2, "0")}T00:00:00.000Z`,
  updatedAt: "2026-12-20T00:00:00.000Z", readingMinutes: 5,
  searchTitle: `llamacpp guide ${i}`, searchBody: "llamacpp tuning",
});

const makeFeed = (i: number): StaticFeedRecord => ({
  id: i + 1, sourceId: 1, url: `https://example.com/llamacpp/${i}`, title: `LlamaCpp Release ${i}`,
  titleZh: null, excerpt: "LlamaCpp speed update", summaryZh: null, author: null,
  publishedAt: `2026-12-${String((i % 28) + 1).padStart(2, "0")}T00:00:00.000Z`,
  itemType: "release", score: 10, isFeatured: false, sourceName: "LlamaCpp", sourceTrust: "official",
  searchTitle: `llamacpp release ${i}`, searchBody: "llamacpp release notes",
});

const makeReleaseManifest = (version: string) => ({
  tag_name: `v${version}`, html_url: `https://github.com/evolocal/inferyard/releases/tag/v${version}`,
  draft: false, prerelease: false,
  assets: [{ name: `inferyard-studio-v${version}-darwin-arm64.dmg`, browser_download_url: `https://updates.evolocal.ai/releases/v${version}/inferyard-studio-v${version}-darwin-arm64.dmg`, size: 1024 }],
});

const pathnameOf = (input: RequestInfo | URL) =>
  new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url).pathname;

afterEach(() => {
  resetPublicBenchmarksCacheForTests(); resetInferYardReleaseCache();
  vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
});

describe("WEB-90-01: official_catalog_strict_mode_fail_closed", () => {
  it("throws in strict mode, falls back in non-strict mode, and short-circuits off/disabled", async () => {
    silenceConsole();
    const arbFailure = fc.oneof(
      fc.integer({ min: 400, max: 599 }).map((status) => ({ kind: "http" as const, status })),
      fc.string({ minLength: 1, maxLength: 24 }).map((msg) => ({ kind: "network" as const, msg })),
      fc.constantFrom("null", "[]", "42", '"text"', "true", "{broken").map((body) => ({ kind: "bad-json" as const, body })),
      fc.constant({ kind: "zero-benchmarks" as const }),
      fc.constantFrom("", " ", "\t\n").map((bundleUrl) => ({ kind: "empty-url" as const, bundleUrl })),
    );

    await fc.assert(
      fc.asyncProperty(arbFailure, async (failure) => {
        const bundleUrl = failure.kind === "empty-url" ? failure.bundleUrl : "https://updates.evolocal.ai/catalog/v1/catalog.bundle.json";
        const fetchImpl: typeof fetch = async () => {
          if (failure.kind === "http") return new Response("err", { status: failure.status });
          if (failure.kind === "network") throw new Error(failure.msg);
          if (failure.kind === "bad-json") return new Response(failure.body, { status: 200, headers: { "Content-Type": "application/json" } });
          return Response.json({ models: [], evidence: {} }, { status: 200 });
        };
        await expect(fetchOfficialCatalogData({ bundleUrl, fetchImpl, strict: true })).rejects.toThrow();
        const relaxed = await fetchOfficialCatalogData({ bundleUrl, fetchImpl, strict: false });
        expect(relaxed.benchmarks).toEqual([]);
        expect(relaxed.artifactMeta).toEqual({});
        if (failure.kind !== "zero-benchmarks") expect(relaxed.sha256).toBeNull();
      }),
      { numRuns: 35 },
    );

    await fc.assert(
      fc.asyncProperty(fc.constantFrom("off", "disabled", " off ", " disabled "), fc.boolean(), async (bundleUrl, strict) => {
        const fetchImpl = vi.fn(async () => new Response("nope", { status: 500 }));
        const res = await fetchOfficialCatalogData({ bundleUrl, fetchImpl: fetchImpl as unknown as typeof fetch, strict });
        expect(fetchImpl).not.toHaveBeenCalled();
        expect(res.benchmarks).toEqual([]);
        expect(res.artifactMeta).toEqual({});
        expect(res.sha256).toBeNull();
      }),
      { numRuns: 16 },
    );
  });
});

describe("WEB-90-03: worker_asset_fail_closed_cors_and_markdown_routes", () => {
  it("returns 503 + CORS + no-store + empty HEAD on broken /data/*.json and 404/503 on *.md routes", async () => {
    silenceConsole();
    const arbMode = fc.oneof(
      fc.integer({ min: 500, max: 599 }).map((status) => ({ kind: "status" as const, status })),
      fc.constant({ kind: "status" as const, status: 404 }),
      fc.constantFrom("{not-json", "<<<", "").map((body) => ({ kind: "corrupt" as const, body })),
      fc.constantFrom("null", "[]", "{}", '{"tools":"bad"}', '{"tools":[123]}').map((body) => ({ kind: "shape" as const, body })),
    );
    const arbEndpoint = fc.constantFrom(
      { path: "/.well-known/search?q=llama", method: "GET" as const, targetAsset: "/data/tools.json" },
      { path: "/.well-known/search?q=llama", method: "HEAD" as const, targetAsset: "/data/benchmarks.json" },
      { path: "/mcp", method: "POST" as const, targetAsset: "/data/tools.json" },
    );
    const defaults: Record<string, string> = {
      "/data/tools.json": '{"tools":[]}',
      "/data/blog.json": '{"posts":[]}',
      "/data/feed.json": '{"items":[]}',
      "/data/benchmarks.json": '{"benchmarks":[]}',
    };

    await fc.assert(
      fc.asyncProperty(arbEndpoint, arbMode, async (endpoint, mode) => {
        const assets: AssetsFetcher = {
          async fetch(input) {
            const p = pathnameOf(input);
            if (p === endpoint.targetAsset) {
              if (mode.kind === "status") return new Response("fail", { status: mode.status });
              return new Response(mode.body, { status: 200, headers: { "Content-Type": "application/json" } });
            }
            return new Response(defaults[p] ?? "{}", { status: 200, headers: { "Content-Type": "application/json" } });
          },
        };
        const init: RequestInit = endpoint.method === "POST"
          ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_local_ai_tools", arguments: {} } }) }
          : { method: endpoint.method };

        const res = await handleWorkerFetch(new Request(`${ORIGIN}${endpoint.path}`, init), { ASSETS: assets });
        expect(res.status).toBe(503);
        expect(res.headers.get("Cache-Control")).toBe("no-store");
        expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
        expect(res.headers.get("X-Request-Id") ?? "").toMatch(REQUEST_ID_RE);
        const text = await res.text();
        if (endpoint.method === "HEAD") expect(text).toBe("");
        else expect(JSON.parse(text)).toMatchObject({ code: "asset_unavailable" });
      }),
      { numRuns: 30 },
    );

    const arbRoute = fc.constantFrom("/index.md", "/directory.md", "/benchmarks.md", "/blog.md", "/feed.md", "/zh/directory.md", "/tools/ollama.md");
    const arbOutcome = fc.oneof(
      fc.constant({ kind: "missing" as const, expected: 404 }),
      fc.constantFrom("text/html; charset=utf-8", "application/json", null).map((ct) => ({ kind: "wrong-ct" as const, ct, expected: 404 })),
      fc.integer({ min: 500, max: 599 }).map((status) => ({ kind: "5xx" as const, status, expected: 503 })),
    );

    await fc.assert(
      fc.asyncProperty(arbRoute, fc.constantFrom("GET", "HEAD"), arbOutcome, async (route, method, outcome) => {
        const assets: AssetsFetcher = {
          async fetch(input) {
            if (pathnameOf(input).startsWith("/md/")) {
              if (outcome.kind === "missing") return new Response("Not Found", { status: 404 });
              if (outcome.kind === "wrong-ct") {
                return new Response(new TextEncoder().encode("<html>fallback</html>"), { status: 200, headers: outcome.ct ? { "Content-Type": outcome.ct } : undefined });
              }
              return new Response("Upstream Error", { status: outcome.status });
            }
            return new Response("<html>spa</html>", { status: 200, headers: { "Content-Type": "text/html" } });
          },
        };
        const res = await handleWorkerFetch(new Request(`${ORIGIN}${route}`, { method }), { ASSETS: assets });
        expect(res.status).toBe(outcome.expected);
        expect(res.headers.get("Cache-Control")).toBe("no-store");
        if (outcome.expected === 503) expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
        if (method === "HEAD") expect(await res.text()).toBe("");
      }),
      { numRuns: 30 },
    );
  });
});

describe("WEB-92-08: paged_fetch_bounds_and_public_benchmarks_cache_integrity", () => {
  it("enforces fetchAllPages bounds/EOF/cap and fetchPublicBenchmarks shape, 304 ETag, missing-key throw, and stale-cache guard", async () => {
    silenceConsole();
    const arbInvalid = fc.oneof(
      fc.constantFrom(0, -1, -50, 1.5, Number.NaN).map((pageSize) => ({ pageSize, cap: 10 })),
      fc.constantFrom(-1, -10, 2.5, Number.NaN).map((cap) => ({ pageSize: 10, cap })),
    );
    await fc.assert(
      fc.asyncProperty(arbInvalid, async (opts) => {
        await expect(fetchAllPages(async () => ({ data: [], error: null, count: 0 }), opts)).rejects.toThrow();
      }),
      { numRuns: 20 },
    );

    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 2, max: 30 }), fc.integer({ min: 2, max: 30 }), fc.integer({ min: 1, max: 8 }), async (total, cap, pageSize) => {
        const prematureLen = Math.max(0, Math.min(total, cap) - 1);
        let sent = 0;
        await expect(
          fetchAllPages(async (_f, _t, withCount) => {
            if (sent >= prematureLen) return { data: [], error: null, count: withCount ? total : null };
            const batch = Math.min(pageSize, prematureLen - sent);
            const data = Array.from({ length: batch }, (_, idx) => sent + idx);
            sent += batch;
            return { data, error: null, count: withCount ? total : null };
          }, { pageSize, cap }),
        ).rejects.toThrow(/truncated/i);

        const oversized = await fetchAllPages(
          async (from, _t, withCount) => ({ data: Array.from({ length: pageSize + cap + 5 }, (_, idx) => from + idx), error: null, count: withCount ? total + cap + 5 : null }),
          { pageSize, cap },
        );
        expect(oversized.rows).toHaveLength(cap);
      }),
      { numRuns: 30 },
    );

    const arbBadPayload = fc.oneof(
      fc.integer({ min: 1, max: 50 }).map((n) => ({ aggregates: [], submissions: [], aggregateTotal: n, submissionTotal: 0 })),
      fc.integer({ min: 1, max: 50 }).map((n) => ({ aggregates: [], submissions: [], aggregateTotal: 0, submissionTotal: n })),
      fc.constant({ aggregates: [{ artifact_id: "qwen-8b" }], submissions: [], aggregateTotal: 0, submissionTotal: 0 }),
      fc.constant({ aggregates: [], submissions: [{ artifact_id: "qwen-8b" }], aggregateTotal: 0, submissionTotal: 0 }),
    );
    await fc.assert(
      fc.asyncProperty(arbBadPayload, async (payload) => {
        resetPublicBenchmarksCacheForTests();
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://proj.supabase.co");
        vi.spyOn(supabaseBrowser, "getSupabaseBrowserClient").mockReturnValue(null);
        vi.stubGlobal("fetch", async () => Response.json(payload, { status: 200 }));
        await expect(fetchPublicBenchmarks()).rejects.toThrow();
      }),
      { numRuns: 16 },
    );

    await fc.assert(
      fc.asyncProperty(fc.stringMatching(/^[a-z0-9]{4,12}$/), fc.stringMatching(/^[a-z0-9]{4,12}$/), async (idA, idB) => {
        fc.pre(idA !== idB);
        resetPublicBenchmarksCacheForTests();
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://proj.supabase.co");
        vi.spyOn(supabaseBrowser, "getSupabaseBrowserClient").mockReturnValue(null);
        const payloadA = { aggregates: [{ artifact_id: `model-${idA}` }], submissions: [], aggregateTotal: 1, submissionTotal: 0 };
        const payloadB = { aggregates: [{ artifact_id: `model-${idB}` }], submissions: [], aggregateTotal: 1, submissionTotal: 0 };

        let step = 0;
        vi.stubGlobal("fetch", async () => {
          step += 1;
          if (step === 1) return new Response(JSON.stringify(payloadA), { status: 200, headers: { "Content-Type": "application/json", ETag: `"${idA}"` } });
          return new Response(null, { status: 304, headers: { ETag: `"${idB}"` } });
        });
        expect((await fetchPublicBenchmarks()).aggregates[0]?.artifact_id).toBe(`model-${idA}`);
        await expect(fetchPublicBenchmarks()).rejects.toThrow();

        resetPublicBenchmarksCacheForTests();
        const resolvers: Array<(res: Response) => void> = [];
        const seenIfNoneMatch: Array<string | null> = [];
        vi.stubGlobal("fetch", async (_u: RequestInfo | URL, init?: RequestInit) => {
          seenIfNoneMatch.push(new Headers(init?.headers).get("If-None-Match"));
          if (resolvers.length < 2) return new Promise<Response>((resolve) => { resolvers.push(resolve); });
          return new Response(null, { status: 304, headers: { ETag: `"${idB}"` } });
        });
        const req1 = fetchPublicBenchmarks();
        const req2 = fetchPublicBenchmarks();
        resolvers[1]!(new Response(JSON.stringify(payloadB), { status: 200, headers: { "Content-Type": "application/json", ETag: `"${idB}"` } }));
        const res2 = await req2;
        resolvers[0]!(new Response(JSON.stringify(payloadA), { status: 200, headers: { "Content-Type": "application/json", ETag: `"${idA}"` } }));
        const res1 = await req1;
        const res3 = await fetchPublicBenchmarks();
        expect(res2.aggregates[0]?.artifact_id).toBe(`model-${idB}`);
        expect(res1.aggregates[0]?.artifact_id).toBe(`model-${idB}`);
        expect(seenIfNoneMatch[2]).toBe(`"${idB}"`);
        expect(res3.aggregates[0]?.artifact_id).toBe(`model-${idB}`);
      }),
      { numRuns: 15 },
    );
  });
});

describe("WEB-92-09: feedback_workspace_url_delete_and_attachment_signing", () => {
  it("validates workspace_url safe schemes, strict delete body/id matching, and throws when all attachment signings fail", async () => {
    silenceConsole();
    const arbSafe = fc.oneof(
      fc.integer({ min: 1, max: 9999 }).map((id) => `/me#feedback-${id}`),
      fc.integer({ min: 1, max: 9999 }).map((id) => `/zh/me#feedback-${id}`),
      fc.integer({ min: 1, max: 9999 }).map((id) => `https://evolocal.ai/me#feedback-${id}`),
      fc.integer({ min: 1, max: 9999 }).map((id) => `http://127.0.0.1:3000/me#feedback-${id}`),
    );
    const arbUnsafe = fc.oneof(
      fc.stringMatching(/^[a-z0-9()]{1,16}$/).map((s) => `javascript:${s}`),
      fc.stringMatching(/^[a-z0-9]{1,16}$/).map((s) => `data:text/html,${s}`),
      fc.stringMatching(/^[a-z0-9]{1,16}$/).map((s) => `vbscript:${s}`),
      fc.stringMatching(/^[a-z0-9/]{1,16}$/).map((s) => `file:///${s}`),
      fc.stringMatching(/^[a-z0-9.-]{1,16}$/).map((h) => `//${h}/me`),
      fc.stringMatching(/^[a-z0-9.-]{1,16}$/).map((h) => `/\\${h}/me`),
      fc.constantFrom("/me\n#x", "/me\r#x", "/me\u0000", "/me #x", "ftp://example.com/a"),
    );

    await fc.assert(
      fc.property(arbSafe, fc.integer({ min: 1, max: 9999 }), (workspace_url, ticket_id) => {
        expect(feedbackSubmitResultSchema.safeParse({ outcome: "created", ticket_id, status: "open", workspace_url }).success).toBe(true);
      }),
      { numRuns: 70 },
    );
    await fc.assert(
      fc.property(arbUnsafe, fc.integer({ min: 1, max: 9999 }), (workspace_url, ticket_id) => {
        expect(feedbackSubmitResultSchema.safeParse({ outcome: "created", ticket_id, status: "open", workspace_url }).success).toBe(false);
      }),
      { numRuns: 70 },
    );

    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 5000 }), fc.integer({ min: 1, max: 500 }), fc.constantFrom("html", "empty", "wrong-outcome", "wrong-id"), async (ticketId, delta, badKind) => {
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://proj.supabase.co");
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
        vi.spyOn(supabaseBrowser, "getSupabaseBrowserClient").mockReturnValue({
          auth: { getSession: async () => ({ data: { session: { access_token: "tok" } } }) },
        } as unknown as ReturnType<typeof supabaseBrowser.getSupabaseBrowserClient>);
        vi.stubGlobal("fetch", async () => {
          if (badKind === "html") return new Response("<html>ok</html>", { status: 200 });
          if (badKind === "empty") return Response.json({}, { status: 200 });
          if (badKind === "wrong-outcome") return Response.json({ outcome: "ok", ticket_id: ticketId }, { status: 200 });
          return Response.json({ outcome: "deleted", ticket_id: ticketId + delta }, { status: 200 });
        });
        await expect(deleteMyFeedbackTicket(ticketId, "en")).rejects.toThrow();
        vi.stubGlobal("fetch", async () => Response.json({ outcome: "deleted", ticket_id: ticketId }, { status: 200 }));
        await expect(deleteMyFeedbackTicket(ticketId, "en")).resolves.toBeUndefined();
      }),
      { numRuns: 24 },
    );

    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(fc.stringMatching(/^user\/[a-z0-9]{2,10}\.png$/), { minLength: 1, maxLength: 4 }), async (paths) => {
        vi.spyOn(supabaseBrowser, "getSupabaseBrowserClient").mockReturnValue({
          storage: { from: () => ({ createSignedUrls: async (reqPaths: string[]) => ({ data: reqPaths.map((p) => ({ path: p, signedUrl: null, error: "object_not_found" })), error: null }) }) },
        } as unknown as ReturnType<typeof supabaseBrowser.getSupabaseBrowserClient>);
        await expect(fetchMyFeedbackAttachmentUrls(paths, "en")).rejects.toThrow();
      }),
      { numRuns: 20 },
    );

    vi.useFakeTimers();
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 5000 }), fc.integer({ min: 20, max: 120 }), fc.constantFrom("hang_body", "ok_200", "ok_204"), async (ticketId, timeoutMs, mode) => {
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://proj.supabase.co");
        vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
        vi.spyOn(supabaseBrowser, "getSupabaseBrowserClient").mockReturnValue({ auth: { getSession: async () => ({ data: { session: { access_token: "tok" } } }) } } as unknown as ReturnType<typeof supabaseBrowser.getSupabaseBrowserClient>);
        let seenSignal: AbortSignal | undefined;
        let textCalled = false;
        vi.stubGlobal("fetch", async (_input: string, init?: RequestInit) => {
          seenSignal = init?.signal ?? undefined;
          return {
            status: mode === "ok_204" ? 204 : 200, ok: true,
            text: () => {
              textCalled = true;
              if (mode === "ok_200") return Promise.resolve(JSON.stringify({ outcome: "deleted", ticket_id: ticketId }));
              return new Promise<string>((_res, rej) => { seenSignal?.addEventListener("abort", () => rej(new DOMException("Aborted", "AbortError"))); });
            },
          } as unknown as Response;
        });
        const req = deleteMyFeedbackTicket(ticketId, "en", { timeoutMs });
        if (mode === "hang_body") {
          let outcome = "pending";
          void req.then(() => { outcome = "ok"; }, () => { outcome = "err"; });
          await vi.advanceTimersByTimeAsync(timeoutMs + 5);
          expect(textCalled && seenSignal?.aborted && outcome === "err").toBe(true);
        } else {
          await expect(req).resolves.toBeUndefined();
          expect(textCalled).toBe(mode === "ok_200");
        }
      }),
      { numRuns: 18 },
    );
    vi.useRealTimers();
  });
});

describe("WEB-92-10: inferyard_release_timeout_and_fallback_budget", () => {
  it("rejects non-positive/NaN timeouts without fetching, isolates shared caller timeouts, and preserves 2x fallback budget", async () => {
    silenceConsole();
    const manifestUrl = "https://updates.evolocal.ai/latest.json";
    const githubApiUrl = "https://api.github.com/repos/evolocal/inferyard/releases/latest";
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(fc.integer({ min: -5000, max: 0 }), fc.constantFrom(Number.NaN, Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY, -0.5)),
        async (badTimeout) => {
          resetInferYardReleaseCache();
          const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
          const res = await fetchInferYardReleaseBrowser({ manifestUrl, githubApiUrl, timeoutMs: badTimeout, fetchImpl: fetchImpl as unknown as typeof fetch });
          expect(res).toBeNull();
          expect(fetchImpl).not.toHaveBeenCalled();
        },
      ),
      { numRuns: 25 },
    );

    vi.useFakeTimers();
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 15, max: 60 }), async (shortMs) => {
        resetInferYardReleaseCache();
        let observedSignal: AbortSignal | undefined;
        const hangingFetch: typeof fetch = (_u, init) => new Promise<Response>((_res, rej) => {
          observedSignal = init?.signal ?? undefined;
          init?.signal?.addEventListener("abort", () => rej(new DOMException("Aborted", "AbortError")));
        });
        const longP = fetchInferYardReleaseBrowser({ manifestUrl, githubApiUrl: null, timeoutMs: shortMs * 20, fetchImpl: hangingFetch });
        const shortP = fetchInferYardReleaseBrowser({ manifestUrl, githubApiUrl: null, timeoutMs: shortMs, fetchImpl: hangingFetch });
        let shortDone = false;
        let shortResult: unknown = "pending";
        void shortP.then((v) => { shortDone = true; shortResult = v; });
        await vi.advanceTimersByTimeAsync(shortMs + 2);
        expect(shortDone).toBe(true);
        expect(shortResult).toBeNull();
        resetInferYardReleaseCache();
        expect(observedSignal?.aborted).toBe(true);
        expect(await longP).toBeNull();
      }),
      { numRuns: 10 },
    );

    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 20, max: 60 }), fc.integer({ min: 1, max: 9 }), async (timeoutMs, patch) => {
        resetInferYardReleaseCache();
        const version = `0.10.${patch}`;
        const stepDelay = Math.floor(timeoutMs * 0.65);
        const fetchImpl: typeof fetch = (input, init) => new Promise<Response>((resolve, reject) => {
          const timer = setTimeout(() => {
            resolve(String(input) === manifestUrl ? new Response("down", { status: 503 }) : Response.json(makeReleaseManifest(version), { status: 200 }));
          }, stepDelay);
          init?.signal?.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); });
        });
        const req = fetchInferYardReleaseBrowser({ manifestUrl, githubApiUrl, timeoutMs, fetchImpl });
        await vi.advanceTimersByTimeAsync(stepDelay * 2 + 5);
        expect((await req)?.version).toBe(version);
      }),
      { numRuns: 10 },
    );
  });
});

describe("WEB-92-15: mcp_schema_strictness_and_agent_search_limit", () => {
  it("rejects unknown keys on all five MCP Zod schemas in parity with MCP_TOOLS", async () => {
    const cases = [
      { name: "search_evolocal", schema: searchArgsSchema, base: { query: "llama" } },
      { name: "list_local_ai_tools", schema: listToolsArgsSchema, base: {} },
      { name: "get_tool_detail", schema: toolDetailArgsSchema, base: { slug: "ollama" } },
      { name: "list_benchmarks", schema: listBenchmarksArgsSchema, base: {} },
      { name: "list_latest_feed", schema: listFeedArgsSchema, base: {} },
    ] as const;
    for (const c of cases) expect(MCP_TOOLS.find((t) => t.name === c.name)?.inputSchema.additionalProperties).toBe(false);

    await fc.assert(
      fc.property(fc.integer({ min: 0, max: cases.length - 1 }), fc.stringMatching(/^[a-z][a-zA-Z0-9_]{0,14}$/), fc.oneof(fc.string({ maxLength: 12 }), fc.integer(), fc.boolean()), (idx, extraKey, extraVal) => {
        const entry = cases[idx]!;
        const known = new Set(Object.keys(MCP_TOOLS.find((t) => t.name === entry.name)!.inputSchema.properties));
        fc.pre(!known.has(extraKey));
        expect(entry.schema.safeParse(entry.base).success).toBe(true);
        expect(entry.schema.safeParse({ ...entry.base, [extraKey]: extraVal }).success).toBe(false);
      }),
      { numRuns: 120 },
    );
  });

  it("honors searchAgentSite and runAgentSearch limits up to 20 and returns empty for punctuation-only queries", async () => {
    const tools = Array.from({ length: 24 }, (_, i) => makeTool(i));
    const posts = Array.from({ length: 24 }, (_, i) => makePost(i));
    const feed = Array.from({ length: 24 }, (_, i) => makeFeed(i));
    const provider: AgentDataProvider = {
      getTools: async () => tools, getToolDetails: async () => [], getToolDetail: async () => null,
      getBlogPosts: async () => posts, getFeed: async () => feed, getBenchmarks: async () => [],
    };
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 9, max: 20 }), async (limit) => {
        const res = await agentSearch.runAgentSearch(provider, { q: "llamacpp", locale: "en", limit }, ORIGIN);
        expect(res.status).toBe(200);
        expect(res.markdown).toContain(`Matches: ${limit} tools, 0 benchmarks, ${limit} articles, 24 feed updates`);
        const site = agentSearch.searchAgentSite({ tools, posts, feed }, "llamacpp", limit);
        expect(site.tools).toHaveLength(limit);
        expect(site.posts).toHaveLength(limit);
        expect(site.items).toHaveLength(limit);
      }),
      { numRuns: 12 },
    );
    await fc.assert(
      fc.property(fc.stringMatching(/^[!@#$%^&*()_\-+=\[\]{};:'",.<>/?\\|~` ]{1,12}$/), (q) => {
        expect(agentSearch.searchAgentSite({ tools, posts, feed }, q, 20)).toEqual({ query: q, tools: [], posts: [], items: [], itemTotal: 0 });
      }),
      { numRuns: 60 },
    );
  });
});

import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildSupabaseDeployArgs } from "../../scripts/deploy-supabase-functions";
import { EDGE_FUNCTION_REGISTRY, type EdgeFunctionSlug } from "../../scripts/lib/supabase-sync";
import { extractOwnedAttachmentPaths, validateScreenshotFiles } from "../../supabase/functions/inferyard-feedback/attachments";
import { handleFeedbackRequest, type FeedbackAdminClient } from "../../supabase/functions/inferyard-feedback/handler";
import { parseFeedbackTicket, sanitizeDiagnostics } from "../../supabase/functions/inferyard-feedback/validate";
import { handleSubmitRequest, type SubmitAdminClient } from "../../supabase/functions/inferyard-submit/handler";
import { handlePublicBenchmarksRequest } from "../../supabase/functions/public-benchmarks/handler";
import { applyPostgrestFilters, parsePublicBenchmarksQuery } from "../../supabase/functions/public-benchmarks/query";
import { fetchSubmissionsPaged, resolveAggregateOrder } from "../../supabase/functions/public-benchmarks/submissions-page";

const SUPABASE_URL = "https://supabase.example.test";
const SUPABASE_ANON_KEY = "sb_publishable_anon_test";
const FULL_AGGREGATE_ORDER =
  "sample_count.desc,artifact_id.asc,hardware_class.asc,engine.asc,backend.asc,suite.asc,bundle_version.asc,reasoning_mode.asc,speed_metric.asc,agent_id.asc,context_tier.asc,scenario_id.asc,scorer_version.asc";
const AUTH_OK_USER = { data: { user: { id: "user-abc-123", identities: [{ provider: "github" }] } }, error: null };

afterEach(() => {
  vi.restoreAllMocks();
});

describe("WEB-92-06: edge_submit_feedback_utf8_rpc_shape_diagnostics_and_attachment_paths", () => {
  it("returns 400 invalid_utf8 on malformed UTF-8 and 500 ingest_failed on malformed RPC results", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});

    const arbBadUtf8 = fc.constantFrom(
      new Uint8Array([0xff, 0xfe]),
      new Uint8Array([0x7b, 0x80, 0x7d]),
      new Uint8Array([0xc0, 0xaf]),
      new Uint8Array([0xed, 0xa0, 0x80]),
      new Uint8Array([0xe2, 0x82]),
    );
    const arbMalformedRpc = fc.oneof(
      fc.constantFrom(null, [], "ok", {}, { http_status: "200" }, { http_status: 199 }, { http_status: 600 }, { http_status: 200.5 }, { http_status: Number.NaN }),
      fc.integer({ min: 600, max: 999 }).map((s) => ({ http_status: s })),
      fc.integer({ min: -10, max: 199 }).map((s) => ({ http_status: s })),
    );
    const arbBadFeedbackCreated = fc.constantFrom(
      { http_status: 201, outcome: "created", ticket_id: 0 },
      { http_status: 201, outcome: "created", ticket_id: -5 },
      { http_status: 201, outcome: "created", ticket_id: "abc" },
      { http_status: 201, outcome: "created", ticket_id: null },
    );

    await fc.assert(
      fc.asyncProperty(arbBadUtf8, arbMalformedRpc, arbBadFeedbackCreated, async (badUtf8, badRpc, badCreated) => {
        const makeSubmitClient = (rpcData: unknown): SubmitAdminClient => ({
          auth: { async getUser() { return AUTH_OK_USER; } },
          async rpc(fn: string) {
            return fn === "sync_profile_from_github_identity" ? { data: { ok: true }, error: null } : { data: rpcData, error: null };
          },
        });
        const makeFeedbackClient = (rpcData: unknown): FeedbackAdminClient => ({
          auth: { async getUser() { return AUTH_OK_USER; } },
          from() { throw new Error("unused"); },
          async rpc(fn: string) {
            return fn === "sync_profile_from_github_identity" ? { data: { ok: true }, error: null } : { data: rpcData, error: null };
          },
          storage: { from() { throw new Error("unused"); } },
        });
        const authHeaders = { Authorization: "Bearer valid-tok", "Content-Type": "application/json" };

        const submitUtf8 = await handleSubmitRequest(
          new Request("https://edge.test/submit", { method: "POST", headers: authHeaders, body: badUtf8 }),
          { adminClient: makeSubmitClient({}), catalogBundleUrl: "off" },
        );
        expect(submitUtf8.status).toBe(400);
        expect(await submitUtf8.json()).toEqual({ error: "invalid_utf8" });

        const feedbackUtf8 = await handleFeedbackRequest(
          new Request("https://edge.test/feedback", { method: "POST", headers: authHeaders, body: badUtf8 }),
          { adminClient: makeFeedbackClient({}), parseTicket: parseFeedbackTicket, validateScreenshots: validateScreenshotFiles, extractOwnedPaths: extractOwnedAttachmentPaths },
        );
        expect(feedbackUtf8.status).toBe(400);
        expect(await feedbackUtf8.json()).toEqual({ error: "invalid_utf8" });

        const submitRpc = await handleSubmitRequest(
          new Request("https://edge.test/submit", { method: "POST", headers: authHeaders, body: "{}" }),
          {
            adminClient: makeSubmitClient(badRpc),
            parseSubmission: () => ({ artifact_id: "m1", model_source_ref: "", model_title: "", model_publisher: "", source_manifest_sha256: "" }) as never,
            catalogBundleUrl: "off",
          },
        );
        expect(submitRpc.status).toBe(500);
        expect(await submitRpc.json()).toEqual({ error: "ingest_failed" });

        for (const fbPayload of [badRpc, badCreated]) {
          const fbRpc = await handleFeedbackRequest(
            new Request("https://edge.test/feedback", { method: "POST", headers: authHeaders, body: "{}" }),
            { adminClient: makeFeedbackClient(fbPayload), parseTicket: () => ({ title: "t" }), validateScreenshots: validateScreenshotFiles, extractOwnedPaths: extractOwnedAttachmentPaths },
          );
          expect(fbRpc.status).toBe(500);
          expect(await fbRpc.json()).toEqual({ error: "ingest_failed" });
        }
      }),
      { numRuns: 45 },
    );
  });

  it("redacts non-string sensitive values and strips prototype-pollution keys in sanitizeDiagnostics", async () => {
    const arbSecretKey = fc.constantFrom("authorization", "API_KEY", "access_token", "password", "Secret", "cookie", "private_key", "supabase_key", "token");
    const arbNonEmptyVal = fc.oneof(
      fc.integer(),
      fc.boolean(),
      fc.stringMatching(/^[A-Za-z0-9_-]{1,20}$/),
      fc.array(fc.integer(), { minLength: 1, maxLength: 4 }),
      fc.record({ nested: fc.stringMatching(/^[a-z]{1,8}$/) }),
    );
    const arbProtoKey = fc.constantFrom("__proto__", "constructor", "prototype", "\t__proto__\n", " constructor ");

    await fc.assert(
      fc.property(arbSecretKey, arbNonEmptyVal, arbProtoKey, fc.stringMatching(/^[a-z]{3,10}$/), (secKey, secVal, protoKey, safeVal) => {
        const rawJson = `{"${secKey}":${JSON.stringify(secVal)},${JSON.stringify(protoKey)}:{"polluted":true},"safe":${JSON.stringify(safeVal)},"nested":{"${secKey}":${JSON.stringify(secVal)},${JSON.stringify(protoKey)}:1}}`;
        const sanitized = sanitizeDiagnostics(JSON.parse(rawJson));
        expect(sanitized).not.toBeNull();
        expect(sanitized![secKey]).toBe("[REDACTED]");
        expect((sanitized!.nested as Record<string, unknown>)[secKey]).toBe("[REDACTED]");
        expect(sanitized!.safe).toBe(safeVal);
        for (const forbidden of ["__proto__", "constructor", "prototype"]) {
          expect(Object.prototype.hasOwnProperty.call(sanitized, forbidden)).toBe(false);
          expect(Object.prototype.hasOwnProperty.call(sanitized!.nested, forbidden)).toBe(false);
        }
        expect(Object.getPrototypeOf(sanitized)).toBe(Object.prototype);
        expect(({} as Record<string, unknown>).polluted).toBeUndefined();
      }),
      { numRuns: 120 },
    );
  });

  it("rejects traversal userIds and returns all unique owned attachment paths without 3-item cap", async () => {
    const arbBadUserId = fc.oneof(
      fc.constant(""),
      fc.constant(".."),
      fc.stringMatching(/^[a-z0-9]{2,6}$/).map((s) => `${s}/other`),
      fc.stringMatching(/^[a-z0-9]{2,6}$/).map((s) => `${s}\\other`),
      fc.stringMatching(/^[a-z0-9]{2,6}$/).map((s) => `${s}..${s}`),
    );
    const arbGoodUserId = fc.stringMatching(/^[a-f0-9]{8}-[a-f0-9]{4}$/);
    const arbFile = fc.stringMatching(/^[a-z0-9_-]{3,12}\.(?:png|jpg|webp)$/);

    await fc.assert(
      fc.property(arbBadUserId, arbGoodUserId, fc.uniqueArray(arbFile, { minLength: 4, maxLength: 10 }), (badUid, uid, files) => {
        const validPaths = files.map((f) => `${uid}/42/${f}`);
        expect(extractOwnedAttachmentPaths([{ path: `${badUid}/42/a.png` }], badUid)).toEqual([]);

        const mixed = [
          ...validPaths.map((p) => ({ path: p })),
          { path: validPaths[0] },
          { path: `${uid}/../other/evil.png` },
          { path: `${uid}\\42\\win.png` },
          { path: `${uid}/` },
          { path: `${uid}/42/ctrl\u0007.png` },
          { path: "other-user/42/stolen.png" },
        ];
        const extracted = extractOwnedAttachmentPaths(mixed, uid);
        expect(extracted).toEqual(validPaths);
        expect(extracted.length).toBeGreaterThan(3);
      }),
      { numRuns: 100 },
    );
  });
});

describe("WEB-92-07: public_benchmarks_torn_snapshot_detection_retry_and_503", () => {
  it("detects changing total, duplicate rows, premature EOF, and overflow, retries once, and returns 503 no-store or recovers 200", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    type FaultKind = "total_changed" | "duplicate_row" | "premature_eof" | "row_overflow";
    const arbFault = fc.constantFrom<FaultKind>("total_changed", "duplicate_row", "premature_eof", "row_overflow");

    await fc.assert(
      fc.asyncProperty(arbFault, fc.boolean(), fc.integer({ min: 4, max: 6 }), async (fault, recoverOnRetry, total) => {
        const pageSize = 2;
        const cleanRows = Array.from({ length: total }, (_, i) => ({ id: i + 1, artifact_id: `model-${i + 1}` }));
        let attempt = 0;

        const fetchImpl: typeof fetch = (async (input: RequestInfo | URL) => {
          const url = new URL(String(input));
          if (url.pathname.endsWith("public_community_aggregates")) {
            return Response.json([], { status: 200, headers: { "Content-Range": "*/0" } });
          }
          const offset = Number(url.searchParams.get("offset") ?? "0");
          const limit = Number(url.searchParams.get("limit") ?? String(pageSize));
          if (offset === 0) attempt += 1;

          const shouldFault = !recoverOnRetry || attempt === 1;
          if (!shouldFault || offset === 0) {
            const slice = cleanRows.slice(offset, offset + limit);
            const range = slice.length > 0 ? `${offset}-${offset + slice.length - 1}/${total}` : `*/${total}`;
            return Response.json(slice, { status: 200, headers: { "Content-Range": range } });
          }
          if (fault === "total_changed") {
            const slice = cleanRows.slice(offset, offset + limit);
            return Response.json(slice, { status: 200, headers: { "Content-Range": `${offset}-${offset + slice.length - 1}/${total + 1}` } });
          }
          if (fault === "duplicate_row") {
            const dup = [cleanRows[0]!, cleanRows[offset]!];
            return Response.json(dup, { status: 200, headers: { "Content-Range": `${offset}-${offset + dup.length - 1}/${total}` } });
          }
          if (fault === "premature_eof") {
            return Response.json([], { status: 200, headers: { "Content-Range": `*/${total}` } });
          }
          const overflow = Array.from({ length: total - offset + 2 }, (_, idx) => ({ id: 1000 + idx, artifact_id: `overflow-${idx}` }));
          return Response.json(overflow, { status: 200, headers: { "Content-Range": `${offset}-${offset + overflow.length - 1}/${total}` } });
        }) as typeof fetch;

        const res = await handlePublicBenchmarksRequest(
          new Request("https://edge.test/public-benchmarks"),
          { supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY, fetchImpl, pageSize },
        );
        expect(attempt).toBe(2);
        if (recoverOnRetry) {
          expect(res.status).toBe(200);
          const body = (await res.json()) as { submissions: Array<{ id: number }>; submissionTotal: number };
          expect(body.submissionTotal).toBe(total);
          expect(body.submissions.map((r) => r.id)).toEqual(cleanRows.map((r) => r.id));
        } else {
          expect(res.status).toBe(503);
          expect(res.headers.get("Cache-Control")).toBe("no-store");
          expect(await res.json()).toEqual({ error: "snapshot_inconsistent" });
        }
      }),
      { numRuns: 48 },
    );
  });
});

describe("WEB-95-03: public_benchmarks_aggregate_order_and_legacy_fallback", () => {
  it("preserves scorer_version and conditionally includes agent_id, context_tier, and scenario_id in resolveAggregateOrder", async () => {
    await fc.assert(
      fc.property(fc.boolean(), fc.boolean(), fc.boolean(), fc.boolean(), (hasAgentId, hasContextTier, hasScenarioId, hasLaunch) => {
        const cols = [
          "artifact_id",
          "scorer_version",
          ...(hasLaunch ? ["recommended_launch_config"] : []),
          ...(hasAgentId ? ["agent_id"] : []),
          ...(hasContextTier ? ["context_tier"] : []),
          ...(hasScenarioId ? ["scenario_id"] : []),
        ].join(", ");
        const parts = resolveAggregateOrder(cols, FULL_AGGREGATE_ORDER).split(",");
        expect(parts).toContain("scorer_version.asc");
        expect(parts.includes("agent_id.asc")).toBe(hasAgentId);
        expect(parts.includes("context_tier.asc")).toBe(hasContextTier);
        expect(parts.includes("scenario_id.asc")).toBe(hasScenarioId);
        expect(parts.every((p) => p.length > 0)).toBe(true);
      }),
      { numRuns: 64 },
    );
  });

  it("aligns aggregate ORDER BY across legacy column fallback in handlePublicBenchmarksRequest", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const arbSchema = fc.constantFrom(
      { hasScenarioId: true, hasContextTier: true, hasAgentId: true },
      { hasScenarioId: false, hasContextTier: true, hasAgentId: true },
      { hasScenarioId: false, hasContextTier: false, hasAgentId: true },
      { hasScenarioId: false, hasContextTier: false, hasAgentId: false },
    );
    await fc.assert(
      fc.asyncProperty(arbSchema, async ({ hasScenarioId, hasContextTier, hasAgentId }) => {
        const seen: Array<{ select: string; order: string }> = [];
        const fetchImpl: typeof fetch = (async (input: RequestInfo | URL) => {
          const url = new URL(String(input));
          if (url.pathname.endsWith("public_community_aggregates")) {
            const select = url.searchParams.get("select") ?? "";
            const order = url.searchParams.get("order") ?? "";
            seen.push({ select, order });
            if (!hasScenarioId && (select.includes("scenario_id") || order.includes("scenario_id"))) {
              return Response.json({ code: "42703", message: "column public_community_aggregates.scenario_id does not exist" }, { status: 400 });
            }
            if (!hasContextTier && (select.includes("context_tier") || order.includes("context_tier"))) {
              return Response.json({ code: "42703", message: "column public_community_aggregates.context_tier does not exist" }, { status: 400 });
            }
            if (!hasAgentId && (select.includes("agent_id") || order.includes("agent_id"))) {
              return Response.json({ code: "42703", message: "column public_community_aggregates.agent_id does not exist" }, { status: 400 });
            }
          }
          return Response.json([], { status: 200, headers: { "Content-Range": "*/0" } });
        }) as typeof fetch;

        const res = await handlePublicBenchmarksRequest(
          new Request("https://edge.test/public-benchmarks"),
          { supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY, fetchImpl },
        );
        expect(res.status).toBe(200);
        expect(seen.length).toBeGreaterThanOrEqual(1);
        for (const call of seen) {
          const parts = call.order.split(",");
          expect(parts).toContain("scorer_version.asc");
          expect(parts.includes("agent_id.asc")).toBe(call.select.includes("agent_id"));
          expect(parts.includes("context_tier.asc")).toBe(call.select.includes("context_tier"));
          expect(parts.includes("scenario_id.asc")).toBe(call.select.includes("scenario_id"));
        }
      }),
      { numRuns: 30 },
    );
  });
});

describe("WEB-103-01: public_benchmarks_pgrst103_416_and_query_filter_guards", () => {
  it("returns 200 empty rows with truthful total on PostgREST 416 PGRST103 when offset >= total", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 500 }), fc.integer({ min: 0, max: 500 }), fc.constantFrom("aggregates" as const, "submissions" as const), async (total, extraOffset, scope) => {
        const fetchImpl: typeof fetch = (async () =>
          Response.json({ code: "PGRST103", message: "Requested range not satisfiable" }, { status: 416, headers: { "Content-Range": `*/${total}` } })) as typeof fetch;
        const res = await handlePublicBenchmarksRequest(
          new Request(`https://edge.test/public-benchmarks?scope=${scope}&offset=${total + extraOffset}`),
          { supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY, fetchImpl },
        );
        expect(res.status).toBe(200);
        const body = (await res.json()) as { aggregates: unknown[]; submissions: unknown[]; aggregateTotal: number; submissionTotal: number };
        if (scope === "aggregates") {
          expect(body.aggregates).toEqual([]);
          expect(body.aggregateTotal).toBe(total);
        } else {
          expect(body.submissions).toEqual([]);
          expect(body.submissionTotal).toBe(total);
        }
      }),
      { numRuns: 60 },
    );
  });

  it("never exposes zh-svg-pelican, clamps offset to [0, 100000], and enforces PostgREST filters", async () => {
    const arbSuite = fc.oneof(
      fc.constantFrom("zh-svg-pelican", "ZH-SVG-PELICAN", " zh-svg-pelican ", "zh-core", "agent-interaction", "bad suite!"),
      fc.stringMatching(/^[a-z0-9._-]{1,20}$/),
    );
    const arbRawOffset = fc.oneof(fc.integer({ min: -50, max: 250_000 }).map(String), fc.constantFrom("", "abc", "1e4", "999999999999999999999"));

    await fc.assert(
      fc.property(
        arbSuite,
        arbRawOffset,
        fc.boolean(),
        fc.option(fc.stringMatching(/^[A-Za-z0-9_-]{1,20}$/), { nil: undefined }),
        fc.constantFrom("public_community_aggregates" as const, "public_benchmark_submissions" as const),
        (rawSuite, rawOffset, excludeSmoke, q, view) => {
          const params = new URLSearchParams({ suite: rawSuite, offset: rawOffset });
          if (excludeSmoke) params.set("exclude_smoke", "1");
          if (q) params.set("q", q);
          const parsed = parsePublicBenchmarksQuery(`https://edge.test/pb?${params.toString()}`, 5000);
          expect(parsed.suite).not.toBe("zh-svg-pelican");
          expect(parsed.unsupportedSuite).toBe(rawSuite.trim().toLowerCase() === "zh-svg-pelican");
          expect(parsed.offset).toBeGreaterThanOrEqual(0);
          expect(parsed.offset).toBeLessThanOrEqual(100_000);

          const url = new URL(`https://supabase.test/rest/v1/${view}`);
          applyPostgrestFilters(url, parsed, view);
          const suiteFilter = url.searchParams.get("suite") ?? "";
          if (parsed.unsupportedSuite) {
            expect(suiteFilter).toBe("eq.__unsupported__");
          } else if (parsed.suite) {
            expect(suiteFilter).toBe(`eq.${parsed.suite}`);
            expect(suiteFilter).not.toBe("eq.zh-svg-pelican");
          } else if (parsed.excludeSmoke) {
            expect(suiteFilter).toBe("not.in.(zh-svg-pelican,zh-smoke)");
          } else {
            expect(suiteFilter).toBe("neq.zh-svg-pelican");
          }
          expect(url.searchParams.has("or")).toBe(view === "public_benchmark_submissions" && Boolean(parsed.q));
        },
      ),
      { numRuns: 150 },
    );
  });
});

describe("WEB-106-02b: public_benchmarks_fetch_submissions_paged_clamping_and_snapshot", () => {
  it("clamps out-of-range page to totalPages and computes snapshotBefore on page 1 when before is absent", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 180 }),
        fc.integer({ min: 1, max: 50 }),
        fc.integer({ min: 1, max: 40 }),
        fc.option(fc.constant("2026-12-20T00:00:00Z"), { nil: null }),
        async (total, pageSize, requestedPage, before) => {
          const allRows = Array.from({ length: total }, (_, i) => ({
            id: total - i,
            verified_at: new Date(Date.UTC(2026, 11, 20, 0, 0, total - i)).toISOString(),
          }));
          let calls = 0;
          const query = parsePublicBenchmarksQuery(
            `https://edge.test/pb?scope=submissions&page=${requestedPage}&page_size=${pageSize}${before ? `&before=${encodeURIComponent(before)}` : ""}`,
            5000,
          );
          const result = await fetchSubmissionsPaged({
            columns: "id,verified_at",
            order: "verified_at.desc,id.desc",
            query,
            fetchPage: async (from, to) => {
              calls += 1;
              return { rows: allRows.slice(from, to + 1), count: total };
            },
          });

          const totalPages = Math.max(1, Math.ceil(total / pageSize));
          const expectedPage = Math.min(requestedPage, totalPages);
          const expectedSlice = total === 0 ? [] : allRows.slice((expectedPage - 1) * pageSize, expectedPage * pageSize);
          expect(result.page).toBe(expectedPage);
          expect(result.pageSize).toBe(pageSize);
          expect(result.total).toBe(total);
          expect(result.rows).toEqual(expectedSlice);
          expect(calls).toBe(requestedPage > totalPages && total > 0 ? 2 : 1);
          expect(result.snapshotBefore).toBe(before ?? (expectedPage === 1 && expectedSlice.length > 0 ? expectedSlice[0]!.verified_at : null));
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("WEB-88-01: supabase_cli_v3_deploy_args_invariants", () => {
  it("always emits CLI v3 --remote=, --use-api, trailing --yes, never --project-ref, and conditional --no-verify-jwt", async () => {
    const arbSlug = fc.constantFrom<EdgeFunctionSlug>(...EDGE_FUNCTION_REGISTRY.map((e) => e.slug));
    const arbProjectRef = fc.oneof(fc.stringMatching(/^[a-z0-9]{20}$/), fc.stringMatching(/^[a-z0-9]{3,8}-[a-z0-9]{3,8}$/));

    await fc.assert(
      fc.property(arbSlug, fc.boolean(), arbProjectRef, (slug, verifyJwt, projectRef) => {
        const args = buildSupabaseDeployArgs({ slug, verifyJwt, entrypoint: "index.ts" }, projectRef);
        expect(args.slice(0, 5)).toEqual(["--yes", "supabase", "functions", "deploy", slug]);
        expect(args).toContain(`--remote=${projectRef}`);
        expect(args).toContain("--use-api");
        expect(args).not.toContain("--project-ref");
        expect(args.filter((a) => a === "--yes")).toHaveLength(2);
        expect(args[args.indexOf("--use-api") + 1]).toBe("--yes");
        expect(args.includes("--no-verify-jwt")).toBe(!verifyJwt);
        expect(args[args.length - 1]).toBe(verifyJwt ? "--yes" : "--no-verify-jwt");
      }),
      { numRuns: 120 },
    );
  });
});

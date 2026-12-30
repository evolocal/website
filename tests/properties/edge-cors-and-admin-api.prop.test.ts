import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

const { createClientMock } = vi.hoisted(() => ({ createClientMock: vi.fn() }));
vi.mock("jsr:@supabase/supabase-js@2", () => ({ createClient: createClientMock }));

import { buildPrivilegedCorsHeaders, evaluatePrivilegedOrigin, isAllowedPrivilegedOrigin } from "../../supabase/functions/_shared/cors";
import { handleFeedbackAction, type FeedbackDbClient, type FeedbackTicketRow } from "../../supabase/functions/admin-api/handlers-feedback";
import { handleFeedbackList } from "../../supabase/functions/admin-api/handlers-feedback-list";
import { validateFeedItemEdit, validateSourceInput, validateToolInput } from "../../supabase/functions/admin-api/helpers";
import { extractOwnedAttachmentPaths, validateScreenshotFiles } from "../../supabase/functions/inferyard-feedback/attachments";
import { handleFeedbackRequest, type FeedbackAdminClient } from "../../supabase/functions/inferyard-feedback/handler";
import { parseFeedbackTicket } from "../../supabase/functions/inferyard-feedback/validate";
import { handleSubmitRequest, type SubmitAdminClient } from "../../supabase/functions/inferyard-submit/handler";

interface HandlerResponse { status: number; body: Record<string, unknown>; }
interface VerifiedAdmin { userId: string; githubId: string; githubLogin: string; displayName: string; avatarUrl: string; }
type ParsedAdminActionBody =
  | { ok: true; action: string; payload: Record<string, unknown> }
  | { ok: false; error: string; event: string; cause?: unknown };

const adminIndexPath = "../../supabase/functions/admin-api/index.ts";
const handlersPath = "../../supabase/functions/admin-api/handlers.ts";
const queuePath = "../../supabase/functions/admin-api/handlers-queue.ts";

const { handleAdminRequest, parseAdminActionBody } = (await import(adminIndexPath)) as { handleAdminRequest: (req: Request, options?: { siteUrl?: string }) => Promise<Response>; parseAdminActionBody: (rawBytes: Uint8Array) => ParsedAdminActionBody };
const { dispatchAdminAction } = (await import(handlersPath)) as { dispatchAdminAction: (db: unknown, admin: VerifiedAdmin, action: string, payload: Record<string, unknown>) => Promise<HandlerResponse> };
const { handleQueueAction } = (await import(queuePath)) as { handleQueueAction: (db: unknown, action: string, payload: Record<string, unknown>, ctx: { workflowConfigured: boolean; workflowEnv: Record<string, string | undefined> }) => Promise<HandlerResponse | null> };

const ADMIN: VerifiedAdmin = { userId: "11111111-1111-1111-1111-111111111111", githubId: "999", githubLogin: "boss", displayName: "Boss", avatarUrl: "" };
const BASE_TOOL = {
  slug: "local-tool", name: "LocalTool", tagline: "Fast local model inference", summary: "A".repeat(48),
  bestFor: "Developers running local LLMs", highlights: ["Fast startup", "Low memory", "Open source"],
  category: "inference", platforms: ["macos", "linux"], license: "MIT",
  isOpenSource: true, pricing: "open", hardware: "cpu", websiteUrl: "https://example.com",
};
const BASE_SOURCE = {
  name: "Release Feed", type: "rss", url: "https://example.com/feed.xml",
  trust: "community", minScore: 5, autoApprove: false, enabled: true,
};

function stubDenoEnv(envMap: Record<string, string | undefined>) {
  (globalThis as unknown as { Deno?: { env: { get: (k: string) => string | undefined } } }).Deno = {
    env: { get: (k: string) => envMap[k] },
  };
}

function makeTicketRow(id: number, overrides: Partial<FeedbackTicketRow> = {}): FeedbackTicketRow {
  return {
    id, user_id: "22222222-2222-2222-2222-222222222222", schema_version: "feedback-ticket.v1",
    source: "studio", category: "bug", title: `Ticket ${id}`, description: "Crash during inference",
    status: "open", error_code: "ERR_TEST", app_version: "0.5.0", os_platform: "darwin-arm64",
    hardware_label: "Apple M4 Max 64GB", hardware_class: "apple-m4-max-64g", diagnostics: null,
    attachments: [], admin_reply: "", admin_replied_at: null, admin_replied_by: null,
    github_issue_repo: null, github_issue_number: null, github_issue_url: null,
    created_at: "2026-12-20T10:00:00.000Z", updated_at: "2026-12-20T10:00:00.000Z", ...overrides,
  };
}

function createStatefulFeedbackDb(row: FeedbackTicketRow, failUpdateErr?: string): FeedbackDbClient {
  type Filter = { column: string; value: unknown };
  const matches = (filters: Filter[]) =>
    filters.every(({ column, value }) => (row as unknown as Record<string, unknown>)[column] === value);
  const makeChain = (mode: "select" | "update", patch?: Record<string, unknown>) => {
    const filters: Filter[] = [];
    const exec = () => {
      if (mode === "select") return { data: matches(filters) ? { ...row } : null, error: null };
      if (failUpdateErr && patch && "github_issue_url" in patch) return { data: null, error: { message: failUpdateErr } };
      if (!matches(filters)) return { data: null, error: null };
      Object.assign(row, patch);
      return { data: { ...row }, error: null };
    };
    const chain = {
      eq(column: string, value: unknown) { filters.push({ column, value }); return chain; },
      is(column: string, value: unknown) { filters.push({ column, value }); return chain; },
      select() { return chain; },
      async maybeSingle() { await Promise.resolve(); return exec(); },
      async single() { await Promise.resolve(); return exec(); },
      then<T>(onfulfilled?: ((v: { data: FeedbackTicketRow[] | null; error: { message: string } | null }) => T | PromiseLike<T>) | null) {
        const r = exec();
        return Promise.resolve({ data: r.data ? [r.data] : [], error: r.error }).then(onfulfilled);
      },
    };
    return chain;
  };
  return {
    from(table: string) {
      if (table === "user_profiles") {
        return { select: () => ({ in: async () => ({ data: [{ user_id: row.user_id, github_login: "alice", avatar_url: "" }], error: null }) }) };
      }
      return { select: () => makeChain("select"), update: (patch: Record<string, unknown>) => makeChain("update", patch) };
    },
    rpc: async () => ({ data: null, error: null }),
  };
}

const prevFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = prevFetch;
  createClientMock.mockReset();
  stubDenoEnv({});
  vi.restoreAllMocks();
});

const arbLabel = fc.stringMatching(/^[a-z0-9](?:[a-z0-9-]{0,8}[a-z0-9])?$/);
const arbPort = fc.integer({ min: 1024, max: 65535 });
const arbDisallowedHeaderOrigin = fc.oneof(
  fc.constantFrom("", "null", "http://evolocal.ai", "https://evolocal.ai/", "https://user@evolocal.ai", "https://.evolocal.ai", "https://-bad.evolocal.ai", "javascript:alert(1)"),
  arbLabel.map((s) => `https://${s}-evolocal.ai`),
  arbLabel.map((s) => `https://evolocal.ai.${s}.com`),
  arbLabel.map((s) => `http://${s}.evolocal.ai`),
  arbPort.map((p) => `https://evolocal.ai:${p}`),
  fc.tuple(arbLabel, arbPort).map(([s, p]) => `https://${s}.evolocal.ai:${p}`),
  fc.tuple(arbLabel, fc.constantFrom("com", "net", "org", "test")).map(([h, t]) => `https://${h}.evil.${t}`),
);
const arbProdAllowedOrigin = fc.oneof(
  fc.constant("https://evolocal.ai"),
  fc.array(arbLabel, { minLength: 1, maxLength: 3 }).map((labels) => `https://${labels.join(".")}.evolocal.ai`),
);
const arbLocalhostOrigin = fc.oneof(
  fc.option(arbPort, { nil: undefined }).map((p) => (p ? `http://localhost:${p}` : "http://localhost")),
  fc.option(arbPort, { nil: undefined }).map((p) => (p ? `http://127.0.0.1:${p}` : "http://127.0.0.1")),
);

describe("WEB-95-01: privileged_edge_cors_origin_allowlist_and_rejection", () => {
  it("enforces exact origin allowlist rules, gates localhost CORS by env, and never emits wildcard", async () => {
    const arbDirectDisallowed = fc.oneof(arbDisallowedHeaderOrigin, fc.constantFrom(" https://evolocal.ai", "https://evolocal.ai "));
    await fc.assert(
      fc.property(arbProdAllowedOrigin, arbLocalhostOrigin, arbDirectDisallowed, arbLabel, (allowed, localOrigin, disallowed, customHost) => {
        stubDenoEnv({});
        const siteOrigin = `https://${customHost}.custom.test`;
        expect(isAllowedPrivilegedOrigin(allowed)).toBe(true);
        expect(isAllowedPrivilegedOrigin(localOrigin)).toBe(false);
        expect(isAllowedPrivilegedOrigin(localOrigin, undefined, true)).toBe(true);
        stubDenoEnv({ ALLOW_LOCALHOST_CORS: "true" });
        expect(isAllowedPrivilegedOrigin(localOrigin)).toBe(true);
        expect(isAllowedPrivilegedOrigin(disallowed, "https://evolocal.ai")).toBe(false);
        stubDenoEnv({});
        expect(isAllowedPrivilegedOrigin(disallowed, "https://evolocal.ai")).toBe(false);
        expect(isAllowedPrivilegedOrigin(siteOrigin, `${siteOrigin}/app?x=1`)).toBe(true);
        expect(isAllowedPrivilegedOrigin(siteOrigin)).toBe(false);

        const headers = buildPrivilegedCorsHeaders(allowed, "POST, OPTIONS");
        expect(headers["Access-Control-Allow-Origin"]).toBe(allowed);
        expect(headers["Access-Control-Allow-Origin"]).not.toBe("*");
        expect(headers.Vary).toBe("Origin");

        const noOrigin = evaluatePrivilegedOrigin(new Request("https://edge.test/fn"));
        expect(noOrigin).toEqual({ allowed: true, origin: null });
        expect(buildPrivilegedCorsHeaders(noOrigin.origin, "POST, OPTIONS")["Access-Control-Allow-Origin"]).toBeUndefined();
      }),
      { numRuns: 150 },
    );
  });

  it("rejects disallowed origins with 403 origin_not_allowed across submit and feedback handlers and never emits *", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await fc.assert(
      fc.asyncProperty(arbDisallowedHeaderOrigin, arbProdAllowedOrigin, arbLocalhostOrigin, fc.constantFrom("OPTIONS" as const, "POST" as const), async (badOrigin, okOrigin, localOrigin, method) => {
        stubDenoEnv({});
        let authCalls = 0;
        const submitClient: SubmitAdminClient = {
          auth: { async getUser() { authCalls += 1; return { data: { user: null }, error: { message: "bad" } }; } },
          async rpc() { return { data: null, error: null }; },
        };
        const fbClient: FeedbackAdminClient = {
          auth: { async getUser() { authCalls += 1; return { data: { user: null }, error: { message: "bad" } }; } },
          from() { throw new Error("unused"); },
          async rpc() { return { data: null, error: null }; },
          storage: { from() { throw new Error("unused"); } },
        };
        const fbDeps = { adminClient: fbClient, parseTicket: parseFeedbackTicket, validateScreenshots: validateScreenshotFiles, extractOwnedPaths: extractOwnedAttachmentPaths };

        for (const rejected of [badOrigin, localOrigin]) {
          const sBad = await handleSubmitRequest(new Request("https://edge.test/submit", { method, headers: { Origin: rejected } }), { adminClient: submitClient });
          const fBad = await handleFeedbackRequest(new Request("https://edge.test/feedback", { method: method === "POST" ? "DELETE" : "OPTIONS", headers: { Origin: rejected } }), fbDeps);
          for (const res of [sBad, fBad]) {
            expect(res.status).toBe(403);
            expect(res.headers.get("Vary")).toBe("Origin");
            expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
            expect(await res.json()).toEqual({ error: "origin_not_allowed" });
          }
        }
        expect(authCalls).toBe(0);

        const sOk = await handleSubmitRequest(new Request("https://edge.test/submit", { method: "OPTIONS", headers: { Origin: okOrigin } }), { adminClient: submitClient });
        const fOk = await handleFeedbackRequest(new Request("https://edge.test/feedback", { method: "OPTIONS", headers: { Origin: okOrigin } }), fbDeps);
        for (const res of [sOk, fOk]) {
          expect(res.status).toBe(200);
          expect(res.headers.get("Vary")).toBe("Origin");
          expect(res.headers.get("Access-Control-Allow-Origin")).toBe(okOrigin);
          expect(res.headers.get("Access-Control-Allow-Origin")).not.toBe("*");
        }
      }),
      { numRuns: 60 },
    );
  });

  it("rejects disallowed origins with 403 origin_not_allowed on handleAdminRequest and never emits *", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await fc.assert(
      fc.asyncProperty(arbDisallowedHeaderOrigin, arbProdAllowedOrigin, arbLocalhostOrigin, fc.constantFrom("OPTIONS" as const, "POST" as const), async (badOrigin, okOrigin, localOrigin, method) => {
        stubDenoEnv({});
        createClientMock.mockClear();
        for (const rejected of [badOrigin, localOrigin]) {
          const badRes = await handleAdminRequest(new Request("https://edge.test/admin-api", { method, headers: { Origin: rejected } }));
          expect(badRes.status).toBe(403);
          expect(badRes.headers.get("Vary")).toBe("Origin");
          expect(badRes.headers.get("Access-Control-Allow-Origin")).toBeNull();
          expect(await badRes.json()).toEqual({ error: "origin_not_allowed" });
        }
        expect(createClientMock).not.toHaveBeenCalled();

        const okRes = await handleAdminRequest(new Request("https://edge.test/admin-api", { method: "OPTIONS", headers: { Origin: okOrigin } }));
        expect(okRes.status).toBe(200);
        expect(okRes.headers.get("Vary")).toBe("Origin");
        expect(okRes.headers.get("Access-Control-Allow-Origin")).toBe(okOrigin);
        expect(okRes.headers.get("Access-Control-Allow-Origin")).not.toBe("*");
      }),
      { numRuns: 60 },
    );
  });
});

describe("WEB-92-04: admin_api_body_validation_strict_inputs_and_zero_row_404", () => {
  it("validates UTF-8, JSON object shape, action, and plain-object payload in parseAdminActionBody", async () => {
    const arbInvalidUtf8 = fc.constantFrom(new Uint8Array([0xff, 0xfe]), new Uint8Array([0x7b, 0x80, 0x7d]), new Uint8Array([0xc0, 0xaf]), new Uint8Array([0xe2, 0x82]));
    const arbNonObj = fc.oneof(fc.constant(null), fc.boolean(), fc.integer(), fc.string({ maxLength: 20 }), fc.array(fc.integer(), { maxLength: 4 }));
    const enc = new TextEncoder();
    await fc.assert(
      fc.property(arbInvalidUtf8, arbNonObj, fc.stringMatching(/^[a-z]{2,8}\.[a-z]{2,8}$/), (badBytes, badPayload, action) => {
        expect(parseAdminActionBody(badBytes)).toMatchObject({ ok: false, error: "invalid_utf8" });
        expect(parseAdminActionBody(enc.encode(JSON.stringify(badPayload)))).toMatchObject({ ok: false, error: "invalid_json" });
        expect(parseAdminActionBody(enc.encode(JSON.stringify({ action, payload: badPayload })))).toMatchObject({ ok: false, error: "invalid_payload" });
        expect(parseAdminActionBody(enc.encode(JSON.stringify({ action: ` ${action} ` })))).toEqual({ ok: true, action, payload: {} });
      }),
      { numRuns: 100 },
    );
  });

  it("enforces strict booleans, platforms, and integer minScore in helpers validators", async () => {
    const arbNonBool = fc.oneof(fc.constantFrom("false", "true", 0, 1, null, [], {}), fc.string({ maxLength: 10 }), fc.integer({ min: -5, max: 5 }));
    const arbBadPlatform = fc.stringMatching(/^[a-z0-9_-]{1,12}$/).filter((s) => !["macos", "windows", "linux", "docker", "ios", "android", "web"].includes(s));
    const arbBadMinScore = fc.oneof(fc.constantFrom("   ", false, true, [], {}, "1e1", "0x10", "-1", "21", "5px", 1.5, -1, 21), fc.integer({ min: 21, max: 500 }).map(String));
    await fc.assert(
      fc.property(arbNonBool, arbBadPlatform, arbBadMinScore, fc.integer({ min: 0, max: 20 }), (badBool, badPlat, badScore, okScore) => {
        const toolBool = validateToolInput({ ...BASE_TOOL, isOpenSource: badBool, featured: badBool, published: badBool });
        expect(toolBool.ok).toBe(false);
        if (!toolBool.ok) expect([toolBool.fieldErrors.isOpenSource, toolBool.fieldErrors.featured, toolBool.fieldErrors.published].every(Boolean)).toBe(true);

        const toolPlat = validateToolInput({ ...BASE_TOOL, platforms: ["macos", badPlat] });
        expect(toolPlat.ok).toBe(false);
        if (!toolPlat.ok) expect(toolPlat.fieldErrors.platforms).toBeDefined();

        expect(validateSourceInput({ ...BASE_SOURCE, autoApprove: badBool, enabled: badBool }).ok).toBe(false);
        const srcScore = validateSourceInput({ ...BASE_SOURCE, minScore: badScore });
        expect(srcScore.ok).toBe(false);
        if (!srcScore.ok) expect(srcScore.fieldErrors.minScore).toBeDefined();
        expect(validateSourceInput({ ...BASE_SOURCE, minScore: String(okScore) })).toMatchObject({ ok: true, data: { minScore: okScore } });
        expect(validateSourceInput({ ...BASE_SOURCE, minScore: ` ${okScore} ` })).toMatchObject({ ok: true, data: { minScore: okScore } });

        const feedBool = validateFeedItemEdit({ url: "https://example.com/a", itemType: "blog", isFeatured: badBool });
        expect(feedBool.ok).toBe(false);
        if (!feedBool.ok) expect(feedBool.fieldErrors.isFeatured).toBeDefined();
      }),
      { numRuns: 100 },
    );
  });

  it("returns 404 without deploying on 0 rows, 400 on invalid bulk ids, and 500 on admin_feedback_counts error", async () => {
    const arbBadId = fc.oneof(fc.constantFrom(0, -1, 1.5, "abc", "", true, null), fc.integer({ max: 0 }));
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 50_000 }), arbBadId, fc.stringMatching(/^[a-z0-9 _-]{3,24}$/), async (id, badId, errMsg) => {
        stubDenoEnv({ GITHUB_DEPLOY_TOKEN: "ghp_tok", GITHUB_DEPLOY_REPO: "evolocal/website" });
        let deployed = false;
        globalThis.fetch = vi.fn(async () => { deployed = true; return new Response(null, { status: 204 }); }) as unknown as typeof fetch;

        const zeroDb = {
          from() {
            return {
              select: () => ({
                eq: () => ({ limit: async () => ({ data: [], error: null }) }),
                order: () => ({ limit: async () => ({ data: [], error: null }) }),
              }),
              update: () => ({ in: () => ({ select: async () => ({ data: [], error: null }) }), eq: () => ({ select: async () => ({ data: [], error: null }) }) }),
              delete: () => ({ eq: () => ({ select: async () => ({ data: [], error: null }) }) }),
            };
          },
          async rpc(fn: string) {
            if (fn === "admin_feedback_counts") return { data: null, error: { message: errMsg } };
            return { data: { items: [], pending: 0, approved: 0, rejected: 0, archived: 0 }, error: null };
          },
        };

        const deployRes = await dispatchAdminAction(zeroDb, ADMIN, "queue.approveAndDeploy", { ids: [id] });
        expect(deployRes.status).toBe(404);
        expect(deployed).toBe(false);
        expect((await dispatchAdminAction(zeroDb, ADMIN, "queue.delete", { id })).status).toBe(404);
        expect((await dispatchAdminAction(zeroDb, ADMIN, "tools.delete", { id })).status).toBe(404);
        expect((await dispatchAdminAction(zeroDb, ADMIN, "queue.setStatus", { ids: [id, badId], status: "approved" })).status).toBe(400);
        expect((await dispatchAdminAction(zeroDb, ADMIN, "queue.setStatus", { ids: Array.from({ length: 201 }, (_, i) => i + 1), status: "approved" })).status).toBe(400);

        const dash = await dispatchAdminAction(zeroDb, ADMIN, "dashboard.get", {});
        expect(dash.status).toBe(500);
        expect(dash.body.error).toBe(errMsg);
      }),
      { numRuns: 50 },
    );
  });
});

describe("WEB-108-01b: admin_benchmarks_list_launch_config_enrichment_and_error_propagation", () => {
  it("attaches launch_config per row id and propagates benchmark_submissions lookup DB errors as 500", async () => {
    const arbRow = fc.record({ id: fc.integer({ min: 1, max: 10_000 }), memoryOverride: fc.boolean(), hasConfig: fc.boolean(), ctx: fc.integer({ min: 2048, max: 131072 }) });
    await fc.assert(
      fc.asyncProperty(fc.uniqueArray(arbRow, { minLength: 1, maxLength: 8, selector: (r) => r.id }), fc.stringMatching(/^[a-z0-9 _:-]{4,30}$/), async (specs, dbErr) => {
        stubDenoEnv({});
        const makeDb = (errMsg: string | null) => ({
          async rpc(fn: string) {
            if (fn === "admin_benchmark_counts") return { data: { pending: specs.length, approved: 0, rejected: 0, withdrawn: 0 }, error: null };
            return { data: { items: specs.map((s) => ({ id: s.id, artifact_id: `m-${s.id}` })), total: specs.length, page: 1 }, error: null };
          },
          from(table: string) {
            if (table !== "benchmark_submissions") throw new Error(`unexpected ${table}`);
            return { select: () => ({ in: async () => errMsg ? { data: null, error: { message: errMsg } } : { data: specs.filter((s) => s.hasConfig).map((s) => ({ id: s.id, launch_config: s.memoryOverride ? { memory_override: true, context_size: s.ctx } : { context_size: s.ctx } })), error: null } }) };
          },
        });

        const okRes = await dispatchAdminAction(makeDb(null), ADMIN, "benchmarks.list", { status: "pending", page: 1 });
        expect(okRes.status).toBe(200);
        const items = okRes.body.items as Array<Record<string, unknown>>;
        expect(items).toHaveLength(specs.length);
        for (let i = 0; i < specs.length; i += 1) {
          const s = specs[i]!;
          expect(items[i]?.launch_config).toEqual(s.hasConfig ? (s.memoryOverride ? { memory_override: true, context_size: s.ctx } : { context_size: s.ctx }) : undefined);
        }
        const errRes = await dispatchAdminAction(makeDb(dbErr), ADMIN, "benchmarks.list", { status: "pending", page: 1 });
        expect(errRes.status).toBe(500);
        expect(errRes.body.error).toBe(dbErr);
      }),
      { numRuns: 60 },
    );
  });
});

describe("WEB-92-05: admin_feedback_issue_concurrency_cas_partial_and_attachments", () => {
  it("serializes concurrent create_github_issue to single call and rejects feedback.update against active pending claim", async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 100, max: 99_000 }), fc.constantFrom("evolocal/inferyard", "evolocal/website"), fc.integer({ min: 2, max: 4 }), fc.integer({ min: 1, max: 5000 }), async (ticketId, repo, concurrency, issueNum) => {
        const db = createStatefulFeedbackDb(makeTicketRow(ticketId));
        let ghCalls = 0;
        const slowFetch: typeof fetch = async () => {
          await new Promise((r) => setTimeout(r, 5));
          ghCalls += 1;
          return new Response(JSON.stringify({ number: issueNum, html_url: `https://github.com/${repo}/issues/${issueNum}` }), { status: 201, headers: { "Content-Type": "application/json" } });
        };

        const results = await Promise.all(
          Array.from({ length: concurrency }, (_, i) =>
            handleFeedbackAction(db, { githubLogin: `admin${i}` }, "feedback.create_github_issue", { id: ticketId, repo }, { GITHUB_ISSUES_TOKEN: "ghp_tok" }, slowFetch),
          ),
        );
        expect(ghCalls).toBe(1);
        expect(results.filter((r) => r?.body.created === true)).toHaveLength(1);
        for (const r of results) expect(r?.body.created === true || r?.body.alreadyLinked === true || (r?.status === 409 && r.body.inProgress === true)).toBe(true);

        const claimedRow = makeTicketRow(ticketId + 100_000, { github_issue_repo: `pending:claim-${ticketId}:${Date.now()}` });
        const casRes = await handleFeedbackAction(createStatefulFeedbackDb(claimedRow), { githubLogin: "admin" }, "feedback.update", { id: claimedRow.id, githubIssueUrl: `https://github.com/${repo}/issues/${issueNum}` }, {});
        expect(casRes?.status).toBe(409);
        expect(casRes?.body.conflict).toBe(true);
      }),
      { numRuns: 40 },
    );
  });

  it("preserves github_issue_url on partial 500 persist failure and reports 502 / failed[] on attachment signing errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 1, max: 50_000 }),
        fc.constantFrom("evolocal/inferyard", "evolocal/website"),
        fc.integer({ min: 1, max: 9999 }),
        fc.uniqueArray(fc.stringMatching(/^[a-z0-9]{3,10}\.png$/), { minLength: 1, maxLength: 3 }),
        fc.stringMatching(/^[a-z0-9 _-]{4,20}$/),
        async (ticketId, repo, issueNum, filenames, dbErr) => {
          const row = makeTicketRow(ticketId);
          const issueUrl = `https://github.com/${repo}/issues/${issueNum}`;
          const gh201: typeof fetch = async () => new Response(JSON.stringify({ number: issueNum, html_url: issueUrl }), { status: 201, headers: { "Content-Type": "application/json" } });
          const partialRes = await handleFeedbackAction(createStatefulFeedbackDb(row, dbErr), { githubLogin: "admin" }, "feedback.create_github_issue", { id: ticketId, repo }, { GITHUB_ISSUES_TOKEN: "ghp_tok" }, gh201);
          expect(partialRes?.status).toBe(500);
          expect(partialRes?.body).toMatchObject({ partial: true, github_issue_repo: repo, github_issue_number: issueNum, github_issue_url: issueUrl });

          const attachments = filenames.map((fn) => ({ path: `${row.user_id}/${ticketId}/${fn}`, filename: fn, content_type: "image/png" as const, size_bytes: 128, width: 10, height: 10 }));
          const attRow = makeTicketRow(ticketId, { attachments });
          const makeAttDb = (failCount: number): FeedbackDbClient => ({
            ...createStatefulFeedbackDb(attRow),
            storage: {
              from: () => ({
                async createSignedUrls(paths: string[]) {
                  return { data: paths.map((p, idx) => idx < failCount ? { path: p, signedUrl: null, error: "sign_failed" } : { path: p, signedUrl: `https://signed.test/${idx}`, error: null }), error: null };
                },
              }),
            },
          });

          const allFail = await handleFeedbackAction(makeAttDb(attachments.length), { githubLogin: "admin" }, "feedback.attachment_urls", { id: ticketId }, {});
          expect(allFail?.status).toBe(502);
          expect((allFail?.body.failed as Array<{ path: string }>).map((f) => f.path)).toEqual(attachments.map((a) => a.path));

          if (attachments.length >= 2) {
            const partialSign = await handleFeedbackAction(makeAttDb(1), { githubLogin: "admin" }, "feedback.attachment_urls", { id: ticketId }, {});
            expect(partialSign?.status).toBe(200);
            expect(Object.keys(partialSign?.body.urls as Record<string, string>)).toEqual(attachments.slice(1).map((a) => a.path));
            expect((partialSign?.body.failed as Array<{ path: string }>).map((f) => f.path)).toEqual([attachments[0]!.path]);
          }
        },
      ),
      { numRuns: 40 },
    );
  });
});

describe("WEB-106-02a: admin_feedback_list_page_clamping_and_queue_select_all_exclude_ids", () => {
  it("clamps out-of-range page (including PGRST103) in handleFeedbackList and rejects invalid or >200 selectAll.excludeIds", async () => {
    const arbBadExclude = fc.oneof(
      fc.constantFrom("1,2", 123, null, [0], [-3], [1, "bad"], [1, 2.5], [true]),
      fc.constant(Array.from({ length: 201 }, (_, i) => i + 1)),
    );
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 0, max: 120 }), fc.integer({ min: 1, max: 30 }), fc.integer({ min: 1, max: 35 }), fc.boolean(), arbBadExclude, async (total, pageSize, requestedPage, emitPgrst103, badExclude) => {
        const allRows = Array.from({ length: total }, (_, i) => makeTicketRow(total - i));
        const fbDb: FeedbackDbClient = {
          from(table: string) {
            if (table === "user_profiles") {
              return { select: () => ({ in: async () => ({ data: [{ user_id: "22222222-2222-2222-2222-222222222222", github_login: "alice", avatar_url: "" }], error: null }) }) };
            }
            const chain = {
              select: () => chain, eq: () => chain, ilike: () => chain, or: () => chain, order: () => chain,
              async range(from: number, to: number) {
                if (emitPgrst103 && from >= total && !(from === 0 && to === 0)) {
                  return { data: null, error: { code: "PGRST103", message: "Requested range not satisfiable" }, count: null };
                }
                return { data: allRows.slice(from, to + 1), error: null, count: total };
              },
            };
            return chain;
          },
          rpc: async () => ({ data: { open: total, investigating: 0, resolved: 0, closed: 0 }, error: null }),
        };

        const listRes = await handleFeedbackList(fbDb, { page: requestedPage, pageSize }, true);
        const expectedPage = Math.min(requestedPage, Math.max(1, Math.ceil(total / pageSize)));
        const expectedSlice = total === 0 ? [] : allRows.slice((expectedPage - 1) * pageSize, expectedPage * pageSize);
        expect(listRes.status).toBe(200);
        expect(listRes.body.page).toBe(expectedPage);
        expect(listRes.body.total).toBe(total);
        expect((listRes.body.items as Array<{ id: number }>).map((r) => r.id)).toEqual(expectedSlice.map((r) => r.id));

        let rpcCalled = false;
        const queueDb = { from() { throw new Error("unused"); }, async rpc() { rpcCalled = true; return { data: 3, error: null }; } };
        const badRes = await handleQueueAction(queueDb, "queue.setStatus", { status: "approved", selectAll: { status: "pending", excludeIds: badExclude } }, { workflowConfigured: false, workflowEnv: {} });
        expect(badRes?.status).toBe(400);
        expect(rpcCalled).toBe(false);
      }),
      { numRuns: 60 },
    );
  });
});

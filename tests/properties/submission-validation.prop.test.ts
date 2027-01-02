import { createHash } from "node:crypto";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  AGENT_INTERACTION_SUITE,
  communitySubmissionInputSchema,
  SUPPORTED_SCORER_VERSIONS,
  SUPPORTED_SUITE_MAJORS,
} from "@/modules/community/contracts";
import { sha256HexSync } from "@/modules/community/sha256";
import { isAcceptableSvg as isAcceptableSvgWeb, MAX_SVG_BYTES } from "@/modules/community/svg-validate";
import {
  authenticateGitHubUser,
  readBoundedBytes,
  type GitHubAuthClient,
} from "../../supabase/functions/_shared/edge-auth";
import { isAcceptableSvg as isAcceptableSvgEdge } from "../../supabase/functions/inferyard-submit/svg";
import { parseCommunitySubmission } from "../../supabase/functions/inferyard-submit/validate";

const SUITES = Object.keys(SUPPORTED_SUITE_MAJORS) as Array<keyof typeof SUPPORTED_SUITE_MAJORS>;
const SUITE_ENTRIES = Object.entries(SUPPORTED_SUITE_MAJORS) as Array<[string, string]>;

const arbHex64 = fc.stringMatching(/^[a-f0-9]{64}$/);
const arbWs = fc.stringMatching(/^[ \t]{0,3}$/);
const arbTok = fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9._-]{0,14}$/);
const pad = (arb: fc.Arbitrary<string>) => fc.tuple(arbWs, arb, arbWs).map(([l, v, r]) => `${l}${v}${r}`);

const arbValidBackend = fc
  .tuple(
    arbWs,
    fc.array(fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9._-]{0,10}$/), { minLength: 1, maxLength: 4 }),
    fc.array(fc.constantFrom(",", ", ", " , ", "/", " / ", "+", " + ", "|", " | "), { minLength: 3, maxLength: 3 }),
    arbWs,
  )
  .map(([l, parts, seps, r]) => `${l}${parts.reduce((acc, p, i) => (i === 0 ? p : `${acc}${seps[i - 1]!}${p}`), "")}${r}`);

const arbValidHwClass = pad(
  fc.array(fc.stringMatching(/^[A-Za-z0-9]{1,8}$/), { minLength: 1, maxLength: 4 }).map((s) => s.join("-")),
);

const arbValidSuitePair = fc.constantFrom(...SUITE_ENTRIES).chain(([suite, major]) =>
  fc.tuple(arbWs, fc.integer({ min: 0, max: 9 }), fc.integer({ min: 0, max: 9 }), arbWs).map(([l, m, p, r]) => ({
    suite: `${l}${suite}${r}`,
    bundle_version: `${l}${major}.${m}.${p}${r}`,
  })),
);

const arbCategoryScores = fc
  .array(
    fc.tuple(
      fc.stringMatching(/^[a-z][a-z0-9_]{0,15}$/),
      fc.integer({ min: 1, max: 200 }).chain((total) =>
        fc.integer({ min: 0, max: total }).map((passed) => ({
          passed,
          total,
          pass_rate: Number((passed / total).toFixed(4)),
        })),
      ),
    ),
    { minLength: 1, maxLength: 5 },
  )
  .map((entries) => Object.fromEntries(entries));

const arbValidSubmission = fc
  .record({
    source_manifest_sha256: arbHex64,
    artifact_id: pad(arbTok),
    suitePair: arbValidSuitePair,
    scorer_version: pad(fc.constantFrom(...SUPPORTED_SCORER_VERSIONS)),
    engine: pad(arbTok),
    backend: arbValidBackend,
    hardware_label: pad(arbTok),
    hardware_class: arbValidHwClass,
    reasoning_mode: fc.constantFrom("off" as const, "on" as const),
    speed_metric: fc.constantFrom("decode_tps" as const, "output_tps" as const),
    speed_tps: fc.option(fc.double({ min: 0.01, max: 5000, noNaN: true, noDefaultInfinity: true }), { nil: null }),
    hasQuality: fc.boolean(),
    total: fc.integer({ min: 1, max: 1000 }),
    passedRatio: fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true }),
    peak_mem_bytes: fc.option(fc.integer({ min: 0, max: 1_000_000_000_000 }), { nil: null }),
    peak_gpu_mem_bytes: fc.option(fc.option(fc.integer({ min: 0, max: 1_000_000_000_000 }), { nil: null }), { nil: undefined }),
    latBase: fc.option(fc.double({ min: 0, max: 100_000, noNaN: true, noDefaultInfinity: true }), { nil: null }),
    latDelta: fc.option(fc.double({ min: 0, max: 50_000, noNaN: true, noDefaultInfinity: true }), { nil: null }),
    context_size: fc.option(fc.option(fc.integer({ min: 1, max: 1_000_000 }), { nil: null }), { nil: undefined }),
    binding_confidence: fc.option(fc.constantFrom("catalog_matched" as const, "unmatched_local" as const), { nil: undefined }),
    visibility: fc.option(fc.constantFrom("public" as const, "anonymous" as const), { nil: undefined }),
    note: fc.option(fc.stringMatching(/^[A-Za-z0-9 _.-]{0,40}$/), { nil: undefined }),
    model_title: fc.option(fc.stringMatching(/^[A-Za-z0-9 _.-]{0,40}$/), { nil: undefined }),
    category_scores: fc.option(arbCategoryScores, { nil: null }),
    includeMetricTps: fc.boolean(),
  })
  .map((r) => {
    const isAgent = r.suitePair.suite.trim() === AGENT_INTERACTION_SUITE;
    const hasQ = isAgent ? true : r.hasQuality;
    const rawPassed = hasQ ? Math.min(r.total, Math.floor(r.total * r.passedRatio)) : null;
    const passed = isAgent && rawPassed !== null ? Math.max(1, rawPassed) : rawPassed;
    const total = hasQ ? r.total : null;
    const pass_rate = hasQ && passed !== null && total !== null ? Number((passed / total).toFixed(4)) : null;
    const p: Record<string, unknown> = {
      schema_version: "community-submission.v1", source_manifest_sha256: r.source_manifest_sha256,
      artifact_id: r.artifact_id, engine: r.engine, backend: r.backend,
      suite: r.suitePair.suite, bundle_version: r.suitePair.bundle_version,
      scorer_version: r.scorer_version, reasoning_mode: r.reasoning_mode,
      speed_metric: r.speed_metric, speed_tps: r.speed_tps,
      passed, total, pass_rate, peak_mem_bytes: r.peak_mem_bytes,
      hardware_label: r.hardware_label, hardware_class: r.hardware_class,
    };
    if (r.peak_gpu_mem_bytes !== undefined) p.peak_gpu_mem_bytes = r.peak_gpu_mem_bytes;
    if (r.context_size !== undefined) p.context_size = r.context_size;
    if (r.binding_confidence !== undefined) p.binding_confidence = r.binding_confidence;
    if (r.visibility !== undefined) p.visibility = r.visibility;
    if (r.note !== undefined) p.note = r.note;
    if (r.model_title !== undefined) p.model_title = r.model_title;
    if (r.latBase !== null) p.latency_p50_ms = r.latBase;
    if (r.latDelta !== null) p.latency_p95_ms = (r.latBase ?? 0) + r.latDelta;
    if (r.includeMetricTps && r.speed_tps !== null) p[r.speed_metric] = r.speed_tps;
    if (hasQ && r.category_scores !== null) p.category_scores = r.category_scores;
    if (isAgent) {
      p.agent_id = "dima";
      p.agent_metrics = {
        agent_id: "dima", agent_version: "0.4.1", protocol_mode: "native_chat",
        scenario_id: "repo-fix-128k", context_tier: 131072,
        actual_context_min_tokens: 98304, actual_context_median_tokens: 131072, actual_context_max_tokens: 163840,
        sweet_spot_reached: true, cold_prefill_tps: 420.5, cold_ttft_s: 31.2, prefill_source: "engine",
        warm_ttft_p50_ms: 850, warm_ttft_p95_ms: 1420, incremental_prefill_tps: 980.0,
        cache_hit_rate: 0.91, agent_prefix_stability: 0.96, decode_tps_median: 42.5,
        decode_curve: [{ bucket: "96k", min_tokens: 98304, max_tokens: 131071, turns: 4, decode_tps_median: 46.2, warm_ttft_median_ms: 720 }],
        primary_turns: 8, total_tool_calls: 14, valid_tool_call_rate: 0.95,
        protocol_errors: 0, compaction_count: 1,
        completion_status: passed === total ? "completed" : "task_failed",
        wall_time_s: 142.5, model_time_s: 118.0, agent_overhead_s: 24.5,
      };
    }
    return p;
  });

function runBoth(raw: unknown) {
  const zodRes = communitySubmissionInputSchema.safeParse(raw);
  let edgeOk = false;
  let edgeData: unknown;
  try {
    edgeData = parseCommunitySubmission(raw);
    edgeOk = true;
  } catch {
    edgeOk = false;
  }
  return { zodRes, edgeOk, edgeData };
}

describe("WEB-13-01: submission_zod_and_edge_validator_parity", () => {
  it("accepts and normalizes valid submissions identically across Zod and Edge", async () => {
    await fc.assert(
      fc.property(arbValidSubmission, (payload) => {
        const { zodRes, edgeOk, edgeData } = runBoth(payload);
        expect(zodRes.success).toBe(true);
        expect(edgeOk).toBe(true);
        if (zodRes.success) {
          expect(edgeData).toEqual(zodRes.data);
          expect(zodRes.data.scorer_version).toBe(zodRes.data.scorer_version.trim());
          expect(zodRes.data.engine).toBe(zodRes.data.engine.toLowerCase());
          expect(zodRes.data.backend).toBe(zodRes.data.backend.toLowerCase());
          expect(zodRes.data.hardware_class).toBe(zodRes.data.hardware_class.toLowerCase());
        }
      }),
      { numRuns: 150 },
    );
  });

  it("maintains accept/reject and output parity under omissions, suite/version pairs, and field perturbations", async () => {
    const arbMut = fc.oneof(
      fc.constantFrom("speed_tps", "passed", "total", "pass_rate", "peak_mem_bytes").map((k) => ({ k: "omit" as const, key: k })),
      fc.tuple(fc.constantFrom(...SUITES, "unknown-suite"), fc.integer({ min: 0, max: 3000 })).map(([suite, major]) => ({
        k: "suite" as const,
        suite,
        bundle_version: `${major}.0.0`,
      })),
      fc.constantFrom("phase2.v3", " phase2.v2 ", "phase1.v0", "", "  ").map((v) => ({ k: "scorer" as const, value: v })),
      fc
        .tuple(
          fc.constantFrom("speed_tps", "passed", "total", "pass_rate", "peak_mem_bytes", "context_size"),
          fc.constantFrom(null, undefined, "123", -1, 0, 1.5, 200_000, Number.NaN),
        )
        .map(([key, value]) => ({ k: "set" as const, key, value })),
      fc.constant({ k: "non_obj" as const, value: [1, 2] }),
      fc.record({
        k: fc.constant("agent_outcome" as const),
        status: fc.constantFrom("completed", "task_failed", "timeout", "context_overflow", "tool_protocol_error", "engine_error", "cancelled"),
        mode: fc.constantFrom("zero", "null", "partial"),
      }),
    );

    await fc.assert(
      fc.property(arbValidSubmission, arbMut, (base, m) => {
        let raw: unknown = { ...base };
        if (m.k === "omit") delete (raw as Record<string, unknown>)[m.key];
        else if (m.k === "suite") raw = { ...base, suite: m.suite, bundle_version: m.bundle_version };
        else if (m.k === "scorer") raw = { ...base, scorer_version: m.value };
        else if (m.k === "set") raw = { ...base, [m.key]: m.value };
        else if (m.k === "agent_outcome") {
          const metrics = typeof base.agent_metrics === "object" && base.agent_metrics !== null
            ? { ...(base.agent_metrics as Record<string, unknown>), completion_status: m.status }
            : undefined;
          const q = m.mode === "zero" ? { passed: 0, total: 12, pass_rate: 0, category_scores: null }
            : m.mode === "null" ? { passed: null, total: null, pass_rate: null, category_scores: null }
              : { passed: 10, total: 12, pass_rate: Number((10 / 12).toFixed(4)) };
          raw = metrics ? { ...base, ...q, agent_metrics: metrics } : { ...base, ...q };
        } else raw = m.value;
        const { zodRes, edgeOk, edgeData } = runBoth(raw);
        expect(zodRes.success).toBe(edgeOk);
        if (zodRes.success && edgeOk) expect(edgeData).toEqual(zodRes.data);
      }),
      { numRuns: 200 },
    );
  });
});

describe("WEB-63-01: submission_cross_field_consistency_and_format_hardening", () => {
  it("rejects partial quality triads, passed > total, drifted pass_rate, and orphan category_scores", async () => {
    await fc.assert(
      fc.property(arbValidSubmission, fc.integer({ min: 1, max: 500 }), fc.integer({ min: 1, max: 6 }), (base, total, mask) => {
        const passed = Math.floor(total / 2);
        const rate = Number((passed / total).toFixed(4));
        const res = runBoth({
          ...base,
          passed: mask & 1 ? passed : null,
          total: mask & 2 ? total : null,
          pass_rate: mask & 4 ? rate : null,
          category_scores: null,
        });
        expect(res.zodRes.success).toBe(false);
        expect(res.edgeOk).toBe(false);
      }),
      { numRuns: 100 },
    );

    await fc.assert(
      fc.property(
        arbValidSubmission,
        fc.integer({ min: 2, max: 500 }),
        fc.double({ min: 0.001, max: 0.5, noNaN: true, noDefaultInfinity: true }),
        fc.boolean(),
        (base, total, drift, exceedTotal) => {
          const passed = exceedTotal ? total + 1 : Math.floor(total / 2);
          const exact = Math.min(1, passed / total);
          const badRate = exceedTotal ? 1 : exact + drift <= 1 ? exact + drift : Math.max(0, exact - drift);
          const res = runBoth({ ...base, passed, total, pass_rate: badRate, category_scores: null });
          expect(res.zodRes.success).toBe(false);
          expect(res.edgeOk).toBe(false);
        },
      ),
      { numRuns: 120 },
    );

    await fc.assert(
      fc.property(arbValidSubmission, arbCategoryScores, (base, catScores) => {
        const res = runBoth({ ...base, passed: null, total: null, pass_rate: null, category_scores: catScores });
        expect(res.zodRes.success).toBe(false);
        expect(res.edgeOk).toBe(false);
      }),
      { numRuns: 100 },
    );
  });

  it("rejects drifted category pass_rate, latency_p95 < latency_p50, inconsistent speed_tps, and malformed identifiers", async () => {
    await fc.assert(
      fc.property(
        arbValidSubmission,
        fc.integer({ min: 2, max: 100 }),
        fc.double({ min: 0.002, max: 0.4, noNaN: true, noDefaultInfinity: true }),
        (base, total, drift) => {
          const passed = Math.floor(total / 2);
          const exact = passed / total;
          const badRate = exact + drift <= 1 ? exact + drift : exact - drift;
          const res = runBoth({
            ...base,
            passed: 1,
            total: 2,
            pass_rate: 0.5,
            category_scores: { math: { passed, total, pass_rate: badRate } },
          });
          expect(res.zodRes.success).toBe(false);
          expect(res.edgeOk).toBe(false);
        },
      ),
      { numRuns: 100 },
    );

    await fc.assert(
      fc.property(
        arbValidSubmission,
        fc.double({ min: 1, max: 500_000, noNaN: true, noDefaultInfinity: true }),
        fc.double({ min: 0.01, max: 500, noNaN: true, noDefaultInfinity: true }),
        (base, p50, delta) => {
          const res = runBoth({ ...base, latency_p50_ms: p50 + delta, latency_p95_ms: p50 });
          expect(res.zodRes.success).toBe(false);
          expect(res.edgeOk).toBe(false);
        },
      ),
      { numRuns: 100 },
    );

    await fc.assert(
      fc.property(
        arbValidSubmission,
        fc.double({ min: 0.1, max: 5000, noNaN: true, noDefaultInfinity: true }),
        fc.constantFrom("decode_tps" as const, "output_tps" as const),
        (base, speed, metric) => {
          const tol = Math.max(1e-3, speed * 1e-4);
          const res = runBoth({ ...base, speed_metric: metric, speed_tps: speed, [metric]: speed + tol * 2 + 0.01 });
          expect(res.zodRes.success).toBe(false);
          expect(res.edgeOk).toBe(false);
        },
      ),
      { numRuns: 100 },
    );

    const arbBadId = fc.oneof(
      fc.constantFrom("bad id", "-leading", "a--b", "x<script>", "x;drop", "a,b,c,d,e,f,g"),
      fc.stringMatching(/^[!@#$%^&*()=<>?;]+$/),
    );
    await fc.assert(
      fc.property(arbValidSubmission, fc.constantFrom("engine", "backend", "hardware_class"), arbBadId, (base, field, badVal) => {
        const res = runBoth({ ...base, [field]: badVal });
        expect(res.zodRes.success).toBe(res.edgeOk);
        if (badVal !== "a--b" || field === "hardware_class") expect(res.zodRes.success).toBe(false);
      }),
      { numRuns: 100 },
    );
  });
});

describe("WEB-63-02: svg_xss_xxe_sanitization_and_web_edge_parity", () => {
  it("matches identically between web and edge implementations over arbitrary strings", async () => {
    await fc.assert(
      fc.property(fc.string({ maxLength: 300 }), (s) => {
        expect(isAcceptableSvgWeb(s)).toBe(isAcceptableSvgEdge(s));
      }),
      { numRuns: 200 },
    );
  });

  it("accepts benign geometric SVGs including inert comments/CDATA and rejects all XSS/XXE/oversized payloads", async () => {
    const arbBenign = fc
      .record({
        w: fc.integer({ min: 1, max: 1000 }),
        h: fc.integer({ min: 1, max: 1000 }),
        r: fc.integer({ min: 1, max: 200 }),
        comment: fc.option(fc.constantFrom("onload=alert(1)", "<script>x</script>", "pelican"), { nil: null }),
        cdata: fc.option(fc.constantFrom("javascript:alert(1)", "onclick=1"), { nil: null }),
      })
      .map(
        ({ w, h, r, comment, cdata }) =>
          `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${comment ? `<!-- ${comment} -->` : ""}${
            cdata ? `<desc><![CDATA[${cdata}]]></desc>` : ""
          }<circle cx="10" cy="10" r="${r}" fill="#111"/></svg>`,
      );

    await fc.assert(
      fc.property(arbBenign, (svg) => {
        expect(isAcceptableSvgWeb(svg)).toBe(true);
        expect(isAcceptableSvgEdge(svg)).toBe(true);
      }),
      { numRuns: 120 },
    );

    const arbCase = (word: string) =>
      fc
        .array(fc.boolean(), { minLength: word.length, maxLength: word.length })
        .map((flags) => word.split("").map((ch, i) => (flags[i] ? ch.toUpperCase() : ch.toLowerCase())).join(""));
    const arbNs = fc.constantFrom("", "svg:", "xlink:", "x:");
    const arbJs = fc.constantFrom(
      "javascript:alert(1)", "JaVaScRiPt:alert(1)", "&#106;avascript:alert(1)",
      "&#x6a;avascript:alert(1)", "java&#x09;script:alert(1)",
      "java&tab;script&colon;alert(1)", "java&newline;script:alert(1)", "  \t\n javascript :alert(1)",
    );

    const arbAdversarial = fc.oneof(
      fc.tuple(arbNs, fc.oneof(arbCase("script"), arbCase("foreignobject"))).map(
        ([ns, tag]) => `<svg><${ns}${tag}>alert(1)</${ns}${tag}></svg>`,
      ),
      fc
        .tuple(
          arbNs,
          fc.constantFrom("onload", "onerror", "onclick", "onbegin", "ONMOUSEOVER"),
          fc.constantFrom("=", " = ", "\t=\n"),
          fc.constantFrom('"alert(1)"', "'alert(1)'", "alert(1)"),
        )
        .map(([ns, attr, eq, val]) => `<svg><rect ${ns}${attr}${eq}${val}/></svg>`),
      fc.tuple(arbJs, fc.constantFrom('"', "'", "")).map(([js, q]) =>
        q ? `<svg><a href=${q}${js}${q}><rect/></a></svg>` : `<svg><a href=javascript:alert(1)><rect/></a></svg>`,
      ),
      arbJs.map((js) => `<svg><style>a { background: url(${js}); }</style></svg>`),
      fc.constantFrom("<!DOCTYPE svg><svg></svg>", '<!ENTITY x "y"><svg></svg>', "<! doctype html><svg></svg>"),
      fc.integer({ min: 1, max: 200 }).map((extra) => `<svg>${"a".repeat(MAX_SVG_BYTES + extra)}</svg>`),
      fc.stringMatching(/^[a-z0-9 ]{0,40}$/).map((t) => `<div>${t}</div>`),
    );

    await fc.assert(
      fc.property(arbAdversarial, (svg) => {
        expect(isAcceptableSvgWeb(svg)).toBe(false);
        expect(isAcceptableSvgEdge(svg)).toBe(false);
      }),
      { numRuns: 150 },
    );
  });
});

describe("WEB-63-06: shared_edge_auth_and_streaming_byte_cap_boundary", () => {
  it("enforces streaming byte caps identically across arbitrary chunk splits and spoofed Content-Length headers", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uint8Array({ minLength: 0, maxLength: 512 }),
        fc.array(fc.integer({ min: 1, max: 64 }), { minLength: 1, maxLength: 20 }),
        fc.integer({ min: 0, max: 512 }),
        fc.option(fc.integer({ min: 0, max: 1024 }), { nil: null }),
        async (payload, chunkSizes, maxBytes, declaredLen) => {
          const chunks: Uint8Array[] = [];
          for (let off = 0, i = 0; off < payload.byteLength; i += 1) {
            const sz = chunkSizes[i % chunkSizes.length]!;
            chunks.push(payload.slice(off, Math.min(payload.byteLength, off + sz)));
            off += sz;
          }
          let cancelled = false;
          let pullIdx = 0;
          const stream = new ReadableStream<Uint8Array>({
            pull(controller) {
              if (pullIdx < chunks.length) controller.enqueue(chunks[pullIdx++]!);
              else controller.close();
            },
            cancel() {
              cancelled = true;
            },
          });
          const headers = new Headers();
          if (declaredLen !== null) headers.set("content-length", String(declaredLen));
          const req = new Request("https://example.com/fn", {
            method: "POST",
            headers,
            body: stream,
            duplex: "half",
          } as RequestInit);

          const result = await readBoundedBytes(req, maxBytes);
          const headerExceeds = declaredLen !== null && declaredLen > maxBytes;
          const bodyExceeds = payload.byteLength > maxBytes;
          if (headerExceeds || bodyExceeds) {
            expect(result).toBeNull();
            if (!headerExceeds && bodyExceeds) expect(cancelled).toBe(true);
          } else {
            expect(Array.from(result!)).toEqual(Array.from(payload));
          }
        },
      ),
      { numRuns: 120 },
    );
  });

  it("enforces Bearer header parsing and GitHub identity requirements", async () => {
    const arbHeader = fc.oneof(
      fc.constant(null),
      fc.constant(""),
      fc.constant("Bearer"),
      fc.stringMatching(/^Bearer [ \t]{1,6}$/),
      fc.stringMatching(/^Basic [A-Za-z0-9+/=]{1,20}$/),
      fc.stringMatching(/^Token [A-Za-z0-9]{1,20}$/),
      fc.stringMatching(/^[A-Za-z0-9._-]{1,24}$/).map((tok) => `Bearer ${tok}`),
    );
    const arbOutcome = fc.oneof(
      fc.constant({ kind: "error" as const }),
      fc.constant({ kind: "null_user" as const }),
      fc.array(fc.constantFrom("email", "google", "gitlab"), { maxLength: 3 }).map((providers) => ({
        kind: "non_github" as const,
        providers,
      })),
      fc.tuple(fc.uuid(), fc.array(fc.constantFrom("email", "google", "github"), { maxLength: 3 })).map(
        ([userId, extra]) => ({ kind: "github" as const, userId, providers: [...extra, "github"] }),
      ),
    );

    await fc.assert(
      fc.asyncProperty(arbHeader, arbOutcome, async (authHeader, outcome) => {
        const headers = new Headers();
        if (authHeader !== null) headers.set("Authorization", authHeader);
        const req = new Request("https://example.com/fn", { method: "POST", headers });
        const client: GitHubAuthClient = {
          auth: {
            async getUser() {
              if (outcome.kind === "error") return { data: { user: null }, error: { message: "err" } };
              if (outcome.kind === "null_user") return { data: { user: null }, error: null };
              const userId = outcome.kind === "github" ? outcome.userId : "u-1";
              return {
                data: { user: { id: userId, identities: outcome.providers.map((provider) => ({ provider })) } },
                error: null,
              };
            },
          },
        };

        const res = await authenticateGitHubUser(req, client);
        const normalized = authHeader?.trim() ?? "";
        if (normalized === "Bearer") expect(res).toEqual({ ok: false, status: 401, error: "empty_bearer_token" });
        else if (!normalized.startsWith("Bearer ")) expect(res).toEqual({ ok: false, status: 401, error: "missing_bearer_token" });
        else if (outcome.kind === "error" || outcome.kind === "null_user") expect(res).toEqual({ ok: false, status: 401, error: "invalid_or_expired_token" });
        else if (outcome.kind === "non_github") expect(res).toEqual({ ok: false, status: 403, error: "github_identity_required" });
        else expect(res).toEqual({ ok: true, userId: outcome.userId });
      }),
      { numRuns: 150 },
    );
  });
});

describe("WEB-63-07: sync_sha256_matches_node_crypto_oracle", () => {
  it("matches node:crypto SHA-256 across arbitrary byte arrays and padding boundaries", async () => {
    const boundaries = [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129];
    const arbBytes = fc.oneof(
      fc.uint8Array({ minLength: 0, maxLength: 4096 }),
      fc.constantFrom(...boundaries).chain((len) => fc.uint8Array({ minLength: len, maxLength: len })),
    );
    await fc.assert(
      fc.property(arbBytes, (bytes) => {
        const expected = createHash("sha256").update(bytes).digest("hex");
        const actual = sha256HexSync(bytes);
        expect(actual).toBe(expected);
        expect(actual).toMatch(/^[0-9a-f]{64}$/);
      }),
      { numRuns: 200 },
    );
  });
});

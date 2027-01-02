import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import * as fc from "fast-check";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "@/db/migrate";
import {
  AGENT_INTERACTION_SUITE,
  AGENT_PREFILL_SOURCES,
  AGENT_PROTOCOL_MODES,
  MAX_DECODE_CURVE_POINTS,
  parseStrictAgentMetrics,
  type AgentDecodeCurvePoint,
  type AgentMetricsRecord,
} from "@/modules/community/agent-interaction";
import { allocateFreeLoopbackPort } from "../helpers/loopback-port";

const USERS = ["11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222", "33333333-3333-3333-3333-333333333333"] as const;
const TIERS = [65536, 131072, 204800, 262144] as const;
const SCENARIOS = ["agent-radix-kv-v2", "agent-scheduler-v2", "repo-fix"] as const;
const CURVE_POOL = Array.from({ length: 20 }, (_, i) => ({
  bucket: `b${String(i).padStart(2, "0")}`,
  min_tokens: i * 8192,
  max_tokens: i * 8192 + 8191,
}));

let dataDir = "";
let pgServer: EmbeddedPostgres | null = null;
let admin: Client;

async function runAs<T>(role: "anon" | "authenticated" | "service_role", uid: string | null, fn: (c: Client) => Promise<T>): Promise<T> {
  await admin.query("BEGIN");
  try {
    await admin.query(`SET LOCAL ROLE ${role}`);
    await admin.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [uid ?? ""]);
    const res = await fn(admin);
    await admin.query("COMMIT");
    return res;
  } catch (err) {
    await admin.query("ROLLBACK");
    throw err;
  }
}

async function resetDbState(): Promise<void> {
  await admin.query("TRUNCATE TABLE public.benchmark_submissions, public.community_aggregates_cache RESTART IDENTITY CASCADE");
  await admin.query("UPDATE public.user_profiles SET trust_level = 'standard'");
}

function computeMedian(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const pos = 0.5 * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo]! + (pos - lo) * (sorted[hi]! - sorted[lo]!);
}

function expectClose(actual: number | null | undefined, expected: number): void {
  expect(actual).not.toBeNull();
  expect(actual).not.toBeUndefined();
  expect(Math.abs((actual ?? 0) - expected)).toBeLessThanOrEqual(1e-6);
}

function makeBaseMetrics(agentId: string, contextTier: number, overrides: Partial<AgentMetricsRecord> = {}): AgentMetricsRecord {
  return {
    agent_id: agentId, agent_version: "0.5.0", protocol_mode: "native_chat", scenario_id: "repo-fix",
    context_tier: contextTier, actual_context_min_tokens: 32768, actual_context_median_tokens: 49152,
    actual_context_max_tokens: 65536, sweet_spot_reached: true, cold_prefill_tps: 400, cold_ttft_s: 20,
    prefill_source: "engine", warm_ttft_p50_ms: 600, warm_ttft_p95_ms: 1000, incremental_prefill_tps: null,
    cache_hit_rate: 0.85, agent_prefix_stability: 0.9, decode_tps_median: 42,
    decode_curve: [{ bucket: "b04", min_tokens: 32768, max_tokens: 40959, turns: 4, decode_tps_median: 42, warm_ttft_median_ms: 600 }],
    primary_turns: 10, total_tool_calls: 8, valid_tool_call_rate: 0.9, protocol_errors: 0, compaction_count: 1,
    completion_status: "completed", wall_time_s: 120, model_time_s: 90, agent_overhead_s: 30,
    ...overrides,
  };
}

async function insertApprovedSubmission(opts: {
  shaSeq: number; userId: string; artifactId: string; suite: string; bundleVersion: string;
  speedTps: number; passRate: number; contextSize: number | null; agentId: string | null; agentMetrics: AgentMetricsRecord | null;
}): Promise<number> {
  const sha = opts.shaSeq.toString(16).padStart(64, "0");
  const res = await admin.query(
    `INSERT INTO public.benchmark_submissions (
      user_id, artifact_id, binding_confidence, engine, backend, suite, bundle_version, scorer_version,
      reasoning_mode, speed_metric, speed_tps, passed, total, pass_rate, peak_mem_bytes, context_size,
      hardware_label, hardware_class, source_manifest_sha256, payload, status, reviewed_at, agent_id, agent_metrics
    ) VALUES (
      $1, $2, 'catalog_matched', 'llama-cpp', 'metal', $3, $4, 'phase2.v3',
      'off', 'decode_tps', $5, $6, 100, $7, 24000000000, $8,
      'Apple M4 Max 128GB', 'apple-m4-max-128g', $9, '{}'::jsonb, 'approved', now(), $10, $11::jsonb
    ) RETURNING id`,
    [
      opts.userId, opts.artifactId, opts.suite, opts.bundleVersion, opts.speedTps, Math.round(opts.passRate * 100),
      opts.passRate, opts.contextSize, sha, opts.agentId, opts.agentMetrics ? JSON.stringify(opts.agentMetrics) : null,
    ],
  );
  return Number(res.rows[0].id);
}

function assertAgentMedianInvariants(raw: unknown): AgentMetricsRecord {
  const parsed = parseStrictAgentMetrics(raw);
  expect(parsed).not.toBeNull();
  const m = parsed!;
  if (m.actual_context_min_tokens !== null && m.actual_context_max_tokens !== null) expect(m.actual_context_min_tokens).toBeLessThanOrEqual(m.actual_context_max_tokens);
  if (m.actual_context_min_tokens !== null && m.actual_context_median_tokens !== null) expect(m.actual_context_min_tokens).toBeLessThanOrEqual(m.actual_context_median_tokens);
  if (m.actual_context_median_tokens !== null && m.actual_context_max_tokens !== null) expect(m.actual_context_median_tokens).toBeLessThanOrEqual(m.actual_context_max_tokens);
  if (m.warm_ttft_p50_ms !== null && m.warm_ttft_p95_ms !== null) expect(m.warm_ttft_p50_ms).toBeLessThanOrEqual(m.warm_ttft_p95_ms);
  if (m.model_time_s !== null && m.wall_time_s !== null) expect(m.model_time_s).toBeLessThanOrEqual(m.wall_time_s);
  if (m.total_tool_calls === 0) expect(m.valid_tool_call_rate).toBeNull();
  expect(m.decode_curve.length).toBeLessThanOrEqual(MAX_DECODE_CURVE_POINTS);
  for (const pt of m.decode_curve) {
    expect(pt.min_tokens).toBeGreaterThanOrEqual(0);
    expect(pt.min_tokens).toBeLessThanOrEqual(pt.max_tokens);
    expect(pt.turns).toBeGreaterThanOrEqual(1);
  }
  return m;
}

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "website-prop-agent-db-"));
  const port = await allocateFreeLoopbackPort();
  pgServer = new EmbeddedPostgres({ databaseDir: dataDir, user: "postgres", password: "postgres", port, persistent: false });
  await pgServer.initialise();
  await pgServer.start();
  const connectionString = `postgres://postgres:postgres@127.0.0.1:${port}/postgres`;
  admin = new Client({ connectionString });
  await admin.connect();

  await admin.query(`
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, raw_user_meta_data jsonb DEFAULT '{}'::jsonb);
    CREATE TABLE auth.identities (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
      provider text NOT NULL, provider_id text NOT NULL, identity_data jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid; $$;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
    GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;
    CREATE SCHEMA storage;
    CREATE TABLE storage.buckets (id text PRIMARY KEY, name text NOT NULL, public boolean NOT NULL DEFAULT false, file_size_limit bigint, allowed_mime_types text[]);
    CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text NOT NULL REFERENCES storage.buckets(id) ON DELETE CASCADE, name text NOT NULL);
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT string_to_array(name, '/'); $$;
    GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
    GRANT SELECT ON storage.objects TO authenticated;
    GRANT EXECUTE ON FUNCTION storage.foldername(text) TO anon, authenticated, service_role;
  `);

  await runMigrations(connectionString, path.resolve("drizzle"));
  await admin.query("INSERT INTO auth.users (id) VALUES ($1), ($2), ($3)", [...USERS]);
  await admin.query(
    `INSERT INTO auth.identities (user_id, provider, provider_id, identity_data) VALUES
      ($1, 'github', 'gh-ag-a', '{"user_name":"alice","name":"Alice"}'::jsonb),
      ($2, 'github', 'gh-ag-b', '{"user_name":"bob","name":"Bob"}'::jsonb),
      ($3, 'github', 'gh-ag-c', '{"user_name":"charlie","name":"Charlie"}'::jsonb)`,
    [...USERS],
  );
}, 60_000);

afterAll(async () => {
  try { await admin?.end(); } finally {
    if (pgServer) await pgServer.stop();
    if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
  }
}, 30_000);

describe("WEB-82-01: agent_interaction_context_tier_aggregate_partitioning", () => {
  it("partitions agent-interaction aggregates strictly by (agent_id, context_tier, scenario_id) while keeping non-agent suites at context_tier = 0 and scenario_id = ''", async () => {
    const arbAgentEntry = fc.record({
      user: fc.constantFrom(...USERS), agentId: fc.constantFrom("dima", "codex", "pi"),
      contextTier: fc.constantFrom(...TIERS), scenarioId: fc.constantFrom(...SCENARIOS),
      speedTps: fc.integer({ min: 100, max: 1200 }).map((n) => n / 10),
      passRate: fc.integer({ min: 1, max: 10 }).map((n) => n / 10),
      coldPrefillTps: fc.integer({ min: 100, max: 1500 }), passNullCtxSize: fc.boolean(),
    });
    const arbNonAgentEntry = fc.record({
      user: fc.constantFrom(...USERS), suite: fc.constantFrom("zh-core", "zh-vision", "zh-os-ops"),
      contextSize: fc.constantFrom(4096, 8192, 32768, 131072, null),
      speedTps: fc.integer({ min: 100, max: 1500 }).map((n) => n / 10),
      passRate: fc.integer({ min: 0, max: 10 }).map((n) => n / 10),
    });
    const arbMutation = fc.oneof(
      fc.constant({ kind: "none" as const }),
      fc.record({ kind: fc.constant("re_tier" as const), idx: fc.integer({ min: 0, max: 20 }), newTier: fc.constantFrom(...TIERS) }),
      fc.record({ kind: fc.constant("re_scenario" as const), idx: fc.integer({ min: 0, max: 20 }), newScenario: fc.constantFrom(...SCENARIOS) }),
      fc.record({ kind: fc.constant("delete" as const), idx: fc.integer({ min: 0, max: 20 }) }),
    );

    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom("dima", "codex", "pi"),
        fc.uniqueArray(fc.constantFrom(...TIERS), { minLength: 2, maxLength: 2 }),
        fc.uniqueArray(fc.constantFrom(...SCENARIOS), { minLength: 2, maxLength: 2 }),
        fc.tuple(arbAgentEntry, arbAgentEntry, arbAgentEntry),
        fc.array(arbAgentEntry, { minLength: 0, maxLength: 6 }),
        fc.constantFrom("zh-core", "zh-vision", "zh-os-ops"),
        fc.uniqueArray(fc.constantFrom(4096, 8192, 32768, 131072), { minLength: 2, maxLength: 2 }),
        fc.tuple(arbNonAgentEntry, arbNonAgentEntry),
        fc.array(arbNonAgentEntry, { minLength: 0, maxLength: 3 }),
        arbMutation,
        async (sharedAgent, [tierA, tierB], [scenA, scenB], [baseA, baseB, baseC], extraAgents, sharedSuite, [ctxA, ctxB], [nonA, nonB], extraNon, mutation) => {
          await resetDbState();
          let shaSeq = 1;
          const agentPlan = [
            { ...baseA, agentId: sharedAgent, contextTier: tierA, scenarioId: scenA },
            { ...baseB, agentId: sharedAgent, contextTier: tierB, scenarioId: scenA },
            { ...baseC, agentId: sharedAgent, contextTier: tierA, scenarioId: scenB },
            ...extraAgents,
          ];
          const trackedAgents: Array<{ id: number; user: string; agentId: string; contextTier: number; scenarioId: string; speedTps: number; passRate: number; coldPrefillTps: number }> = [];

          for (const row of agentPlan) {
            const metrics = makeBaseMetrics(row.agentId, row.contextTier, {
              scenario_id: row.scenarioId, cold_prefill_tps: row.coldPrefillTps, decode_tps_median: row.speedTps,
            });
            const id = await insertApprovedSubmission({
              shaSeq: shaSeq++, userId: row.user, artifactId: "tier-partition-model", suite: AGENT_INTERACTION_SUITE,
              bundleVersion: "2.0.0", speedTps: row.speedTps, passRate: row.passRate,
              contextSize: row.passNullCtxSize ? null : row.contextTier, agentId: row.agentId, agentMetrics: metrics,
            });
            trackedAgents.push({ id, user: row.user, agentId: row.agentId, contextTier: row.contextTier, scenarioId: row.scenarioId, speedTps: row.speedTps, passRate: row.passRate, coldPrefillTps: row.coldPrefillTps });
          }

          const nonAgentPlan = [{ ...nonA, suite: sharedSuite, contextSize: ctxA }, { ...nonB, suite: sharedSuite, contextSize: ctxB }, ...extraNon];
          for (const row of nonAgentPlan) {
            await insertApprovedSubmission({
              shaSeq: shaSeq++, userId: row.user, artifactId: "tier-partition-model", suite: row.suite,
              bundleVersion: "3.1.0", speedTps: row.speedTps, passRate: row.passRate,
              contextSize: row.contextSize, agentId: null, agentMetrics: null,
            });
          }

          if (mutation.kind === "re_tier") {
            const target = trackedAgents[mutation.idx % trackedAgents.length]!;
            await admin.query(
              "UPDATE public.benchmark_submissions SET context_size = $2, agent_metrics = jsonb_set(agent_metrics, '{context_tier}', to_jsonb($2::int)) WHERE id = $1",
              [target.id, mutation.newTier],
            );
            target.contextTier = mutation.newTier;
          } else if (mutation.kind === "re_scenario") {
            const target = trackedAgents[mutation.idx % trackedAgents.length]!;
            await admin.query(
              "UPDATE public.benchmark_submissions SET agent_metrics = jsonb_set(agent_metrics, '{scenario_id}', to_jsonb($2::text)) WHERE id = $1",
              [target.id, mutation.newScenario],
            );
            target.scenarioId = mutation.newScenario;
          } else if (mutation.kind === "delete") {
            const [removed] = trackedAgents.splice(mutation.idx % trackedAgents.length, 1);
            await admin.query("DELETE FROM public.benchmark_submissions WHERE id = $1", [removed!.id]);
          }

          type BucketModel = { suite: string; agentId: string; contextTier: number; scenarioId: string; users: Set<string>; speeds: number[]; passRates: number[]; coldPrefills: number[] };
          const expectedMap = new Map<string, BucketModel>();
          const pushRow = (suite: string, agentId: string, contextTier: number, scenarioId: string, user: string, speedTps: number, passRate: number, coldPrefill?: number) => {
            const key = `${suite}|${agentId}|${contextTier}|${scenarioId}`;
            const b = expectedMap.get(key) ?? { suite, agentId, contextTier, scenarioId, users: new Set<string>(), speeds: [], passRates: [], coldPrefills: [] };
            b.users.add(user);
            b.speeds.push(speedTps);
            b.passRates.push(passRate);
            if (coldPrefill !== undefined) b.coldPrefills.push(coldPrefill);
            expectedMap.set(key, b);
          };
          for (const r of trackedAgents) pushRow(AGENT_INTERACTION_SUITE, r.agentId, r.contextTier, r.scenarioId, r.user, r.speedTps, r.passRate, r.coldPrefillTps);
          for (const r of nonAgentPlan) pushRow(r.suite, "", 0, "", r.user, r.speedTps, r.passRate);

          const expected = [...expectedMap.values()].sort(
            (a, b) => a.suite.localeCompare(b.suite) || a.agentId.localeCompare(b.agentId) || a.contextTier - b.contextTier || a.scenarioId.localeCompare(b.scenarioId),
          );
          const cacheSql = `SELECT suite, agent_id, context_tier, scenario_id, sample_count, contributor_count, median_tps, median_pass_rate, median_agent_metrics
            FROM public.community_aggregates_cache ORDER BY suite ASC, agent_id ASC, context_tier ASC, scenario_id ASC`;
          const cached = await admin.query(cacheSql);
          expect(cached.rows).toHaveLength(expected.length);

          for (let i = 0; i < expected.length; i += 1) {
            const actual = cached.rows[i] as {
              suite: string; agent_id: string; context_tier: number; scenario_id: string; sample_count: number; contributor_count: number;
              median_tps: number; median_pass_rate: number | null; median_agent_metrics: AgentMetricsRecord | null;
            };
            const exp = expected[i]!;
            expect([actual.suite, actual.agent_id, actual.context_tier, actual.scenario_id, actual.sample_count, actual.contributor_count]).toEqual([
              exp.suite, exp.agentId, exp.contextTier, exp.scenarioId, exp.speeds.length, exp.users.size,
            ]);
            expectClose(actual.median_tps, computeMedian(exp.speeds));
            expectClose(actual.median_pass_rate, computeMedian(exp.passRates));
            if (exp.suite === AGENT_INTERACTION_SUITE) {
              expect(actual.median_agent_metrics).not.toBeNull();
              expect(actual.median_agent_metrics!.context_tier).toBe(exp.contextTier);
              expect(actual.median_agent_metrics!.scenario_id).toBe(exp.scenarioId);
              expectClose(actual.median_agent_metrics!.cold_prefill_tps, computeMedian(exp.coldPrefills));
              expectClose(actual.median_agent_metrics!.decode_tps_median, computeMedian(exp.speeds));
            } else {
              expect(actual.context_tier).toBe(0);
              expect(actual.scenario_id).toBe("");
              expect(actual.median_agent_metrics).toBeNull();
            }
          }

          const viewRows = await runAs("anon", null, (c) =>
            c.query("SELECT suite, agent_id, context_tier, scenario_id, sample_count, contributor_count, median_tps FROM public.public_community_aggregates ORDER BY suite ASC, agent_id ASC, context_tier ASC, scenario_id ASC"),
          );
          expect(viewRows.rows).toEqual(
            cached.rows.map((r) => ({ suite: r.suite, agent_id: r.agent_id, context_tier: r.context_tier, scenario_id: r.scenario_id, sample_count: r.sample_count, contributor_count: r.contributor_count, median_tps: r.median_tps })),
          );
          await runAs("service_role", null, (c) => c.query("SELECT public.refresh_community_aggregates()"));
          expect((await admin.query(cacheSql)).rows).toEqual(cached.rows);
        },
      ),
      { numRuns: 20 },
    );
  }, 60_000);
});

describe("WEB-110-01: agent_median_cross_field_invariants", () => {
  const arbBandPair = (lowMax: number, highMin: number, highMax: number) =>
    fc.oneof(
      fc.tuple(fc.integer({ min: 0, max: lowMax }), fc.integer({ min: 0, max: lowMax })),
      fc.tuple(fc.integer({ min: highMin, max: highMax }), fc.integer({ min: highMin, max: highMax })),
    );

  const arbValidAgentRun = fc
    .record({
      user: fc.constantFrom(...USERS), speedTps: fc.integer({ min: 80, max: 900 }).map((n) => n / 10),
      passRate: fc.integer({ min: 1, max: 10 }).map((n) => n / 10),
      protocolMode: fc.constantFrom(...AGENT_PROTOCOL_MODES),
      prefillSource: fc.option(fc.constantFrom(...AGENT_PREFILL_SOURCES), { nil: null }),
      sweetSpot: fc.boolean(),
      ctxBand: fc.oneof(
        fc.tuple(fc.integer({ min: 0, max: 60000 }), fc.integer({ min: 0, max: 60000 }), fc.integer({ min: 0, max: 60000 })),
        fc.tuple(fc.integer({ min: 120000, max: 204800 }), fc.integer({ min: 120000, max: 204800 }), fc.integer({ min: 120000, max: 204800 })),
      ),
      ctxMask: fc.tuple(fc.boolean(), fc.boolean(), fc.boolean()),
      ttftPair: arbBandPair(700, 1500, 4500), ttftMask: fc.tuple(fc.boolean(), fc.boolean()),
      timePair: arbBandPair(80, 150, 600), timeMask: fc.tuple(fc.boolean(), fc.boolean()),
      tooling: fc.oneof(
        { weight: 2, arbitrary: fc.record({ total_tool_calls: fc.constant(0), valid_tool_call_rate: fc.constantFrom(null, 0), protocol_errors: fc.integer({ min: 0, max: 8 }), completion_status: fc.constant("task_failed" as const) }) },
        { weight: 1, arbitrary: fc.record({ total_tool_calls: fc.integer({ min: 1, max: 40 }), valid_tool_call_rate: fc.option(fc.integer({ min: 1, max: 100 }).map((n) => n / 100), { nil: null }), protocol_errors: fc.integer({ min: 0, max: 3 }), completion_status: fc.constantFrom("completed" as const, "task_failed" as const) }) },
      ),
      curveIndices: fc.uniqueArray(fc.integer({ min: 0, max: CURVE_POOL.length - 1 }), { minLength: 3, maxLength: 10 }),
      curveSpeedBase: fc.integer({ min: 10, max: 120 }), curveTtftBase: fc.integer({ min: 100, max: 2500 }), curveTurnsBase: fc.integer({ min: 1, max: 12 }),
    })
    .map((r) => {
      const [c0, c1, c2] = [...r.ctxBand].sort((a, b) => a - b);
      const [p50, p95] = [...r.ttftPair].sort((a, b) => a - b);
      const [modelS, wallS] = [...r.timePair].sort((a, b) => a - b);
      const decodeCurve: AgentDecodeCurvePoint[] = r.curveIndices.map((idx, i) => ({
        bucket: CURVE_POOL[idx]!.bucket, min_tokens: CURVE_POOL[idx]!.min_tokens, max_tokens: CURVE_POOL[idx]!.max_tokens,
        turns: r.curveTurnsBase + (i % 4), decode_tps_median: r.curveSpeedBase + i, warm_ttft_median_ms: r.curveTtftBase + i * 25,
      }));
      const metrics = makeBaseMetrics("dima", 204800, {
        protocol_mode: r.protocolMode, prefill_source: r.prefillSource, sweet_spot_reached: r.sweetSpot,
        actual_context_min_tokens: r.ctxMask[0] ? c0! : null, actual_context_median_tokens: r.ctxMask[1] ? c1! : null,
        actual_context_max_tokens: r.ctxMask[2] ? c2! : null, warm_ttft_p50_ms: r.ttftMask[0] ? p50! : null,
        warm_ttft_p95_ms: r.ttftMask[1] ? p95! : null, wall_time_s: r.timeMask[0] ? wallS! : null,
        model_time_s: r.timeMask[1] ? modelS! : null, total_tool_calls: r.tooling.total_tool_calls,
        valid_tool_call_rate: r.tooling.valid_tool_call_rate, protocol_errors: r.tooling.protocol_errors,
        completion_status: r.tooling.completion_status, decode_tps_median: r.speedTps, decode_curve: decodeCurve,
      });
      return { user: r.user, speedTps: r.speedTps, passRate: r.passRate, metrics };
    });

  it("preserves all 5 cross-field median invariants and passes parseStrictAgentMetrics across random skewed runs", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(arbValidAgentRun, { minLength: 2, maxLength: 6 }), fc.boolean(), async (runs, deleteOne) => {
        await resetDbState();
        const ids: number[] = [];
        for (let i = 0; i < runs.length; i += 1) {
          const run = runs[i]!;
          expect(() => parseStrictAgentMetrics(run.metrics)).not.toThrow();
          ids.push(
            await insertApprovedSubmission({
              shaSeq: i + 1, userId: run.user, artifactId: "median-invariant-model", suite: AGENT_INTERACTION_SUITE,
              bundleVersion: "2.0.0", speedTps: run.speedTps, passRate: run.passRate,
              contextSize: 204800, agentId: "dima", agentMetrics: run.metrics,
            }),
          );
        }
        if (deleteOne && ids.length >= 3) await admin.query("DELETE FROM public.benchmark_submissions WHERE id = $1", [ids[0]!]);

        const queryAgg = () =>
          runAs("anon", null, (c) =>
            c.query("SELECT median_agent_metrics FROM public.public_community_aggregates WHERE suite = $1 AND artifact_id = 'median-invariant-model'", [AGENT_INTERACTION_SUITE]),
          );
        const agg = await queryAgg();
        expect(agg.rows).toHaveLength(1);
        const raw = agg.rows[0]!.median_agent_metrics;
        assertAgentMedianInvariants(raw);

        await runAs("service_role", null, (c) => c.query("SELECT public.refresh_community_aggregates()"));
        const refreshed = await queryAgg();
        expect(refreshed.rows).toHaveLength(1);
        expect(refreshed.rows[0]!.median_agent_metrics).toEqual(raw);
        assertAgentMedianInvariants(refreshed.rows[0]!.median_agent_metrics);
      }),
      { numRuns: 30 },
    );
  }, 60_000);

  it("enforces every cross-field invariant under simultaneous adversarial skew across context, TTFT, timing, tooling, and >12 curve buckets", async () => {
    const makeSlice = (start: number, count: number): AgentDecodeCurvePoint[] =>
      CURVE_POOL.slice(start, start + count).map((p, idx) => ({
        bucket: p.bucket, min_tokens: p.min_tokens, max_tokens: p.max_tokens,
        turns: 2 + idx, decode_tps_median: 40 - idx, warm_ttft_median_ms: 500 + idx * 20,
      }));

    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom("med_below_min" as const, "med_above_max" as const),
        fc.integer({ min: 130000, max: 180000 }), fc.integer({ min: 10000, max: 60000 }),
        fc.integer({ min: 1500, max: 3500 }), fc.integer({ min: 200, max: 900 }),
        fc.integer({ min: 20, max: 80 }), fc.integer({ min: 140, max: 400 }),
        fc.integer({ min: 10, max: 100 }).map((n) => n / 100),
        async (ctxSkew, highCtx, lowCtx, highP50, lowP95, shortWall, longModel, activeValidRate) => {
          await resetDbState();
          const ctxHi = (offset: number) =>
            ctxSkew === "med_below_min"
              ? { actual_context_min_tokens: highCtx + offset, actual_context_median_tokens: null, actual_context_max_tokens: null }
              : { actual_context_min_tokens: null, actual_context_median_tokens: highCtx + offset, actual_context_max_tokens: null };

          const adversarialRuns: AgentMetricsRecord[] = [
            makeBaseMetrics("dima", 204800, { ...ctxHi(0), warm_ttft_p50_ms: highP50, warm_ttft_p95_ms: null, wall_time_s: shortWall, model_time_s: null, total_tool_calls: 0, valid_tool_call_rate: null, protocol_errors: 2, completion_status: "task_failed", decode_curve: makeSlice(0, 7) }),
            makeBaseMetrics("dima", 204800, { ...ctxHi(5000), warm_ttft_p50_ms: highP50 + 100, warm_ttft_p95_ms: null, wall_time_s: shortWall + 5, model_time_s: null, total_tool_calls: 0, valid_tool_call_rate: null, protocol_errors: 3, completion_status: "task_failed", decode_curve: makeSlice(7, 7) }),
            makeBaseMetrics("dima", 204800, { actual_context_min_tokens: lowCtx, actual_context_median_tokens: lowCtx + 10000, actual_context_max_tokens: lowCtx + 20000, warm_ttft_p50_ms: Math.floor(lowP95 / 2), warm_ttft_p95_ms: lowP95, wall_time_s: longModel + 40, model_time_s: longModel, total_tool_calls: 12, valid_tool_call_rate: activeValidRate, protocol_errors: 0, completion_status: "completed", decode_curve: makeSlice(14, 6) }),
          ];

          for (let i = 0; i < adversarialRuns.length; i += 1) {
            expect(() => parseStrictAgentMetrics(adversarialRuns[i])).not.toThrow();
            await insertApprovedSubmission({
              shaSeq: i + 1, userId: USERS[i]!, artifactId: "adversarial-skew-model", suite: AGENT_INTERACTION_SUITE,
              bundleVersion: "2.0.0", speedTps: 40 + i, passRate: i === 2 ? 1.0 : 0.5,
              contextSize: 204800, agentId: "dima", agentMetrics: adversarialRuns[i]!,
            });
          }

          const agg = await runAs("anon", null, (c) =>
            c.query("SELECT median_agent_metrics FROM public.public_community_aggregates WHERE suite = $1 AND artifact_id = 'adversarial-skew-model'", [AGENT_INTERACTION_SUITE]),
          );
          expect(agg.rows).toHaveLength(1);
          const parsed = assertAgentMedianInvariants(agg.rows[0]!.median_agent_metrics);
          expect(parsed.total_tool_calls).toBe(0);
          expect(parsed.valid_tool_call_rate).toBeNull();
          expect(parsed.decode_curve).toHaveLength(MAX_DECODE_CURVE_POINTS);
          expect(parsed.warm_ttft_p95_ms).toBe(parsed.warm_ttft_p50_ms);
          expect(parsed.wall_time_s).toBe(parsed.model_time_s);
          if (ctxSkew === "med_below_min") {
            expect(parsed.actual_context_median_tokens).toBe(parsed.actual_context_min_tokens);
            expect(parsed.actual_context_max_tokens).toBe(parsed.actual_context_min_tokens);
          } else {
            expect(parsed.actual_context_median_tokens).toBe(parsed.actual_context_max_tokens);
          }
        },
      ),
      { numRuns: 15 },
    );
  }, 45_000);
});

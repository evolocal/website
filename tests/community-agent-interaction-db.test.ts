import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { Client } from "pg";
import { describe, expect, it } from "vitest";

import { runMigrations } from "@/db/migrate";
import {
  AGENT_INTERACTION_SUITE,
  type AgentMetricsRecord,
} from "@/modules/community/agent-interaction";
import { buildHardwareIndex, filterAggregateRows } from "@/modules/community/benchmark-rows";
import type { PublicCommunityAggregate } from "@/modules/community/contracts";
import { allocateFreeLoopbackPort } from "./helpers/loopback-port";

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";

function makeMetrics(agentId: "dima" | "codex", overrides: Partial<AgentMetricsRecord> = {}): AgentMetricsRecord {
  return {
    agent_id: agentId, agent_version: agentId === "dima" ? "0.4.2" : "0.9.0",
    protocol_mode: agentId === "dima" ? "native_chat" : "responses_to_chat_bridge",
    scenario_id: "repo-fix-200k", context_tier: 204800,
    actual_context_min_tokens: 131072, actual_context_median_tokens: 163840, actual_context_max_tokens: 196608,
    sweet_spot_reached: true, cold_prefill_tps: 400, cold_ttft_s: 30, prefill_source: "engine",
    warm_ttft_p50_ms: 800, warm_ttft_p95_ms: 1400, incremental_prefill_tps: null,
    cache_hit_rate: 0.8, agent_prefix_stability: 0.9, decode_tps_median: 40,
    decode_curve: [
      { bucket: "128k", min_tokens: 131072, max_tokens: 163839, turns: 6, decode_tps_median: 44, warm_ttft_median_ms: 700 },
      { bucket: "160k", min_tokens: 163840, max_tokens: 196608, turns: 8, decode_tps_median: 36, warm_ttft_median_ms: 900 },
    ],
    primary_turns: 14, total_tool_calls: 20, valid_tool_call_rate: 0.9, protocol_errors: 0, compaction_count: 1,
    completion_status: "completed", wall_time_s: 150, model_time_s: 120, agent_overhead_s: 30,
    ...overrides,
  };
}

describe("0017_community_agent_interaction migration, bucket isolation, median_agent_metrics & RLS", () => {
  it("isolates dima vs codex aggregate buckets, computes exact median_agent_metrics preserving nulls, enforces CHECKs & RLS", async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "website-agent-interaction-"));
    const port = await allocateFreeLoopbackPort();
    const pg = new EmbeddedPostgres({
      databaseDir: dataDir,
      user: "postgres",
      password: "postgres",
      port,
      persistent: false,
    });

    await pg.initialise();
    await pg.start();
    const connectionString = `postgres://postgres:postgres@127.0.0.1:${port}/postgres`;
    const admin = new Client({ connectionString });
    await admin.connect();

    try {
      await admin.query(`
        CREATE ROLE anon NOLOGIN;
        CREATE ROLE authenticated NOLOGIN;
        CREATE ROLE service_role NOLOGIN;
        CREATE SCHEMA auth;
        CREATE TABLE auth.users (
          id uuid PRIMARY KEY,
          raw_user_meta_data jsonb DEFAULT '{}'::jsonb
        );
        CREATE TABLE auth.identities (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
          provider text NOT NULL,
          provider_id text NOT NULL,
          identity_data jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
          SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
        $$;
        GRANT USAGE ON SCHEMA auth TO anon, authenticated;
        GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
      `);

      await runMigrations(connectionString, path.resolve("drizzle"));

      const runAs = async <T>(
        role: "anon" | "authenticated" | "service_role",
        uid: string | null,
        fn: (c: Client) => Promise<T>,
      ): Promise<T> => {
        await admin.query("BEGIN");
        try {
          await admin.query(`SET LOCAL ROLE ${role}`);
          await admin.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [uid ?? ""]);
          const res = await fn(admin);
          await admin.query("COMMIT");
          return res;
        } catch (err) {
          await admin.query("ROLLBACK");
          throw err;
        }
      };

      await admin.query("INSERT INTO auth.users (id) VALUES ($1), ($2)", [USER_A, USER_B]);
      await admin.query(
        `INSERT INTO auth.identities (user_id, provider, provider_id, identity_data)
         VALUES
           ($1, 'github', 'gh-ag-a', '{"user_name":"alice","name":"Alice","avatar_url":""}'::jsonb),
           ($2, 'github', 'gh-ag-b', '{"user_name":"bob","name":"Bob","avatar_url":""}'::jsonb)`,
        [USER_A, USER_B],
      );
      await runAs("authenticated", USER_A, (c) => c.query("SELECT * FROM public.ensure_my_profile()"));
      await runAs("authenticated", USER_B, (c) => c.query("SELECT * FROM public.ensure_my_profile()"));
      await admin.query("UPDATE public.user_profiles SET trust_level = 'trusted' WHERE user_id IN ($1, $2)", [
        USER_A,
        USER_B,
      ]);

      const makePayload = (
        shaChar: string,
        agentId: "dima" | "codex",
        metrics: AgentMetricsRecord,
        speedTps: number,
        passRate: number,
        overrides: Record<string, unknown> = {},
      ) =>
        JSON.stringify({
          schema_version: "community-submission.v1",
          source_manifest_sha256: shaChar.repeat(64),
          artifact_id: "qwen3-coder-30b-q4",
          binding_confidence: "catalog_matched",
          engine: "llama-cpp",
          backend: "metal",
          suite: AGENT_INTERACTION_SUITE,
          bundle_version: "2.0.0",
          scorer_version: "phase2.v3",
          reasoning_mode: "off",
          speed_metric: "decode_tps",
          speed_tps: speedTps,
          passed: Math.round(passRate * 10),
          total: 10,
          pass_rate: passRate,
          peak_mem_bytes: 28_000_000_000,
          context_size: metrics.context_tier,
          hardware_label: "Apple M4 Max 128GB",
          hardware_class: "apple-m4-max-128g",
          visibility: "public",
          agent_id: agentId,
          agent_metrics: metrics,
          ...overrides,
        });

      const dima1 = makeMetrics("dima", {
        cold_prefill_tps: 400,
        warm_ttft_p50_ms: 800,
        warm_ttft_p95_ms: 1200,
        cache_hit_rate: 0.8,
        valid_tool_call_rate: 0.9,
        incremental_prefill_tps: null,
      });
      const dima2 = makeMetrics("dima", {
        cold_prefill_tps: 600, warm_ttft_p50_ms: 1200, warm_ttft_p95_ms: 1600,
        cache_hit_rate: 0.9, valid_tool_call_rate: 1.0, incremental_prefill_tps: null,
        decode_curve: [
          { bucket: "128k", min_tokens: 131072, max_tokens: 163839, turns: 6, decode_tps_median: 52, warm_ttft_median_ms: 900 },
          { bucket: "160k", min_tokens: 163840, max_tokens: 196608, turns: 8, decode_tps_median: 40, warm_ttft_median_ms: 1100 },
        ],
      });
      const codex1 = makeMetrics("codex", {
        cold_prefill_tps: 750,
        warm_ttft_p50_ms: 500,
        warm_ttft_p95_ms: 900,
        cache_hit_rate: 0.95,
        valid_tool_call_rate: 0.85,
      });

      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20)", [
        USER_A,
        makePayload("1", "dima", dima1, 40, 0.8),
      ]);
      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20)", [
        USER_B,
        makePayload("2", "dima", dima2, 50, 1.0),
      ]);
      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20)", [
        USER_A,
        makePayload("3", "codex", codex1, 45, 0.9),
      ]);

      const subs = await runAs("anon", null, (c) =>
        c.query(
          "SELECT agent_id, agent_metrics FROM public.public_benchmark_submissions WHERE suite = $1 ORDER BY id",
          [AGENT_INTERACTION_SUITE],
        ),
      );
      expect(subs.rows).toHaveLength(3);
      expect(subs.rows.map((r) => r.agent_id)).toEqual(["dima", "dima", "codex"]);
      expect(subs.rows[0].agent_metrics.cold_prefill_tps).toBe(400);
      expect(subs.rows[2].agent_metrics.protocol_mode).toBe("responses_to_chat_bridge");

      const aggs = await runAs("anon", null, (c) =>
        c.query(
          "SELECT agent_id, sample_count, contributor_count, median_tps, median_agent_metrics FROM public.public_community_aggregates WHERE suite = $1 ORDER BY agent_id",
          [AGENT_INTERACTION_SUITE],
        ),
      );
      expect(aggs.rows).toHaveLength(2);

      const codexAgg = aggs.rows[0];
      expect(codexAgg.agent_id).toBe("codex");
      expect(codexAgg.sample_count).toBe(1);
      expect(codexAgg.contributor_count).toBe(1);
      expect(codexAgg.median_tps).toBe(45);
      expect(codexAgg.median_agent_metrics.cold_prefill_tps).toBe(750);
      expect(codexAgg.median_agent_metrics.protocol_mode).toBe("responses_to_chat_bridge");

      const dimaAgg = aggs.rows[1];
      expect(dimaAgg.agent_id).toBe("dima");
      expect(dimaAgg.sample_count).toBe(2);
      expect(dimaAgg.contributor_count).toBe(2);
      expect(dimaAgg.median_tps).toBe(45);
      expect(dimaAgg.median_agent_metrics.cold_prefill_tps).toBe(500);
      expect(dimaAgg.median_agent_metrics.warm_ttft_p50_ms).toBe(1000);
      expect(dimaAgg.median_agent_metrics.warm_ttft_p95_ms).toBe(1400);
      expect(dimaAgg.median_agent_metrics.cache_hit_rate).toBeCloseTo(0.85, 6);
      expect(dimaAgg.median_agent_metrics.valid_tool_call_rate).toBeCloseTo(0.95, 6);
      expect(dimaAgg.median_agent_metrics.incremental_prefill_tps).toBeNull();
      expect(dimaAgg.median_agent_metrics.decode_curve).toEqual([
        { bucket: "128k", min_tokens: 131072, max_tokens: 163839, turns: 6, decode_tps_median: 48, warm_ttft_median_ms: 800 },
        { bucket: "160k", min_tokens: 163840, max_tokens: 196608, turns: 8, decode_tps_median: 38, warm_ttft_median_ms: 1000 },
      ]);

      await runAs("service_role", null, (c) => c.query("SELECT public.refresh_community_aggregates()"));
      const aggsAfterRefresh = await runAs("anon", null, (c) =>
        c.query(
          "SELECT agent_id, sample_count, contributor_count, median_tps, median_agent_metrics FROM public.public_community_aggregates WHERE suite = $1 ORDER BY agent_id",
          [AGENT_INTERACTION_SUITE],
        ),
      );
      expect(aggsAfterRefresh.rows).toEqual(aggs.rows);

      const dima128k = makeMetrics("dima", {
        context_tier: 131072,
        actual_context_min_tokens: 98304,
        actual_context_median_tokens: 114688,
        actual_context_max_tokens: 122880,
        cold_prefill_tps: 420,
        decode_tps_median: 40,
      });
      const dima256k = makeMetrics("dima", {
        context_tier: 262144,
        actual_context_min_tokens: 196608,
        actual_context_median_tokens: 219136,
        actual_context_max_tokens: 245760,
        cold_prefill_tps: 260,
        decode_tps_median: 20,
      });
      const tierArtifact = "qwen3-coder-tier-split-q4";
      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20)", [
        USER_A,
        makePayload("4", "dima", dima128k, 40, 1.0, { artifact_id: tierArtifact, decode_tps: 40 }),
      ]);
      const tier256Res = await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20) AS r", [
        USER_B,
        makePayload("5", "dima", dima256k, 20, 1.0, { artifact_id: tierArtifact, decode_tps: 20 }),
      ]);
      const tier256Id = tier256Res.rows[0].r.submission_id as number;

      const queryTierAggs = () =>
        runAs("anon", null, (c) =>
          c.query(
            `SELECT * FROM public.public_community_aggregates
             WHERE artifact_id = $1
             ORDER BY (median_agent_metrics->>'context_tier')::int ASC`,
            [tierArtifact],
          ),
        );
      const tierAggs = await queryTierAggs();
      expect(
        tierAggs.rows.map((r) => ({
          tier: r.median_agent_metrics.context_tier,
          sample_count: r.sample_count,
          median_tps: r.median_tps,
          decode_tps_median: r.median_agent_metrics.decode_tps_median,
          cold_prefill_tps: r.median_agent_metrics.cold_prefill_tps,
        })),
      ).toEqual([
        { tier: 131072, sample_count: 1, median_tps: 40, decode_tps_median: 40, cold_prefill_tps: 420 },
        { tier: 262144, sample_count: 1, median_tps: 20, decode_tps_median: 20, cold_prefill_tps: 260 },
      ]);

      const tierRows = filterAggregateRows(
        tierAggs.rows as PublicCommunityAggregate[],
        {},
        buildHardwareIndex([], [], tierAggs.rows as PublicCommunityAggregate[]),
      );
      expect(new Set(tierRows.map((r) => r.key)).size).toBe(2);

      await admin.query(
        `UPDATE public.benchmark_submissions
         SET context_size = 131072, agent_metrics = jsonb_set(agent_metrics, '{context_tier}', '131072'::jsonb)
         WHERE id = $1`,
        [tier256Id],
      );
      expect(
        (await queryTierAggs()).rows.map((r) => [r.sample_count, r.median_tps, r.median_agent_metrics.context_tier]),
      ).toEqual([[2, 30, 131072]]);

      await admin.query(
        `UPDATE public.benchmark_submissions
         SET context_size = 262144, agent_metrics = jsonb_set(agent_metrics, '{context_tier}', '262144'::jsonb)
         WHERE id = $1`,
        [tier256Id],
      );
      await runAs("service_role", null, (c) => c.query("SELECT public.refresh_community_aggregates()"));
      expect(
        (await queryTierAggs()).rows.map((r) => [r.sample_count, r.median_tps, r.median_agent_metrics.context_tier]),
      ).toEqual([
        [1, 40, 131072],
        [1, 20, 262144],
      ]);

      const scenarioArtifact = "qwen4-35b-scenario-split-q4";
      const schedMetrics = makeMetrics("dima", { scenario_id: "agent-scheduler-v2", context_tier: 204800, decode_tps_median: 48 });
      const radixMetrics = makeMetrics("dima", { scenario_id: "agent-radix-kv-v2", context_tier: 204800, decode_tps_median: 38, completion_status: "task_failed" });
      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20)", [
        USER_A,
        makePayload("8", "dima", schedMetrics, 48, 1.0, { artifact_id: scenarioArtifact, passed: 5, total: 5, decode_tps: 48 }),
      ]);
      const v2Res = await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20) AS r", [
        USER_B,
        makePayload("9", "dima", radixMetrics, 38, 0.8333, { artifact_id: scenarioArtifact, passed: 10, total: 12, decode_tps: 38 }),
      ]);
      const v2SubId = v2Res.rows[0].r.submission_id as number;
      const queryScenarioAggs = () =>
        admin.query(
          `SELECT scenario_id, sample_count, median_pass_rate, median_tps, median_agent_metrics
           FROM public.community_aggregates_cache WHERE artifact_id = $1 ORDER BY scenario_id ASC`,
          [scenarioArtifact],
        );
      const scenarioAggs = await queryScenarioAggs();
      expect(scenarioAggs.rows.map((r) => ({
        scenario_id: r.scenario_id, sample_count: r.sample_count,
        median_pass_rate: r.median_pass_rate, median_tps: r.median_tps,
        metric_scenario: r.median_agent_metrics.scenario_id,
      }))).toEqual([
        { scenario_id: "agent-radix-kv-v2", sample_count: 1, median_pass_rate: 0.8333, median_tps: 38, metric_scenario: "agent-radix-kv-v2" },
        { scenario_id: "agent-scheduler-v2", sample_count: 1, median_pass_rate: 1.0, median_tps: 48, metric_scenario: "agent-scheduler-v2" },
      ]);
      const pubScenarioAggs = await runAs("anon", null, (c) =>
        c.query("SELECT * FROM public.public_community_aggregates WHERE artifact_id = $1 ORDER BY scenario_id ASC", [scenarioArtifact]),
      );
      const scenarioRows = filterAggregateRows(
        pubScenarioAggs.rows as PublicCommunityAggregate[],
        {},
        buildHardwareIndex([], [], pubScenarioAggs.rows as PublicCommunityAggregate[]),
      );
      expect(new Set(scenarioRows.map((r) => r.key)).size).toBe(2);

      await admin.query("UPDATE public.benchmark_submissions SET pass_rate = 0.75, passed = 9 WHERE id = $1", [v2SubId]);
      expect((await queryScenarioAggs()).rows.map((r) => [r.scenario_id, r.median_pass_rate])).toEqual([
        ["agent-radix-kv-v2", 0.75],
        ["agent-scheduler-v2", 1.0],
      ]);
      await admin.query("DELETE FROM public.benchmark_submissions WHERE id = $1", [v2SubId]);
      expect((await queryScenarioAggs()).rows.map((r) => [r.scenario_id, r.sample_count, r.median_pass_rate])).toEqual([
        ["agent-scheduler-v2", 1, 1.0],
      ]);

      for (const [shaChar, ctxSize, speedTps, userId] of [
        ["6", 8192, 60, USER_A],
        ["7", 32768, 80, USER_B],
      ] as const) {
        await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20)", [
          userId,
          makePayload(shaChar, "dima", dima128k, speedTps, 0.9, {
            artifact_id: "qwen3-non-agent-ctx-q4", suite: "zh-core", bundle_version: "3.1.0",
            context_size: ctxSize, agent_id: null, agent_metrics: null,
          }),
        ]);
      }
      const nonAgentCache = await admin.query(
        `SELECT context_tier, scenario_id, sample_count, contributor_count, median_tps
         FROM public.community_aggregates_cache WHERE artifact_id = 'qwen3-non-agent-ctx-q4'`,
      );
      expect(nonAgentCache.rows).toEqual([
        { context_tier: 0, scenario_id: "", sample_count: 2, contributor_count: 2, median_tps: 70 },
      ]);

      const adminList = await admin.query(
        "SELECT public.admin_list_benchmark_submissions('approved', 20) AS rows",
      );
      const adminRows = adminList.rows[0].rows as Array<{
        agent_id: string | null;
        agent_metrics: AgentMetricsRecord | null;
      }>;
      expect(adminRows.some((r) => r.agent_id === "dima" && r.agent_metrics !== null)).toBe(true);
      expect(adminRows.some((r) => r.agent_id === "codex" && r.agent_metrics !== null)).toBe(true);

      await expect(
        admin.query(
          `INSERT INTO public.benchmark_submissions (
            user_id, artifact_id, binding_confidence, engine, backend, suite, bundle_version, scorer_version,
            reasoning_mode, speed_metric, speed_tps, hardware_label, hardware_class, source_manifest_sha256, payload, agent_id
          ) VALUES (
            $1, 'bad-agent', 'catalog_matched', 'llama-cpp', 'metal', 'agent-interaction', '2.0.0', 'phase2.v3',
            'off', 'decode_tps', 30, 'M4', 'm4', $2, '{}'::jsonb, 'BAD_AGENT'
          )`,
          [USER_A, "a".repeat(64)],
        ),
      ).rejects.toThrow(/benchmark_submissions_agent_id_check/);

      await expect(
        admin.query(
          `INSERT INTO public.benchmark_submissions (
            user_id, artifact_id, binding_confidence, engine, backend, suite, bundle_version, scorer_version,
            reasoning_mode, speed_metric, speed_tps, hardware_label, hardware_class, source_manifest_sha256, payload, agent_metrics
          ) VALUES (
            $1, 'bad-metrics', 'catalog_matched', 'llama-cpp', 'metal', 'agent-interaction', '2.0.0', 'phase2.v3',
            'off', 'decode_tps', 30, 'M4', 'm4', $2, '{}'::jsonb, '[]'::jsonb
          )`,
          [USER_A, "b".repeat(64)],
        ),
      ).rejects.toThrow(/benchmark_submissions_agent_metrics_object_check/);

      for (const [art, bver, sha, passed, rate, metrics] of [
        ["bad-v1-ver", "1.0.0", "c", 10, 1.0, '{"scenario_id":"agent-radix-kv-v2","completion_status":"completed"}'],
        ["bad-v1-scen", "2.0.0", "d", 10, 1.0, '{"scenario_id":" Agent-Repo-Debug-V1 ","completion_status":"completed"}'],
        ["bad-timeout", "2.0.0", "e", 11, 11 / 12, '{"scenario_id":"agent-radix-kv-v2","completion_status":"timeout"}'],
        ["bad-zero", "2.0.0", "f", 0, 0, '{"scenario_id":"agent-radix-kv-v2","completion_status":"task_failed"}'],
      ] as const) {
        await expect(
          admin.query(
            `INSERT INTO public.benchmark_submissions (
              user_id, artifact_id, binding_confidence, engine, backend, suite, bundle_version, scorer_version,
              reasoning_mode, speed_metric, speed_tps, passed, total, pass_rate, hardware_label, hardware_class, source_manifest_sha256, payload, agent_id, agent_metrics
            ) VALUES ($1, $2, 'catalog_matched', 'llama-cpp', 'metal', 'agent-interaction', $3, 'phase2.v3', 'off', 'decode_tps', 30, $4, 12, $5, 'M4', 'm4', $6, '{}'::jsonb, 'dima', $7::jsonb)`,
            [USER_A, art, bver, passed, rate, sha.repeat(64), metrics],
          ),
        ).rejects.toThrow(/benchmark_submissions_agent_v2_only_check/);
      }

      await expect(
        admin.query(
          `INSERT INTO public.community_aggregates_cache (
            artifact_id, hardware_class, engine, backend, suite, bundle_version, scorer_version,
            reasoning_mode, speed_metric, agent_id, context_tier, scenario_id, median_tps, p25_tps, p75_tps,
            sample_count, contributor_count, updated_at
          ) VALUES ('bad-tier','m4','llama-cpp','metal','zh-core','3.1.0','phase2.v3','off','decode_tps','',131072,'',40,40,40,1,1,now())`,
        ),
      ).rejects.toThrow(/community_aggregates_cache_context_tier_check/);
      await expect(
        admin.query(
          `INSERT INTO public.community_aggregates_cache (
            artifact_id, hardware_class, engine, backend, suite, bundle_version, scorer_version,
            reasoning_mode, speed_metric, agent_id, context_tier, scenario_id, median_tps, p25_tps, p75_tps,
            sample_count, contributor_count, updated_at
          ) VALUES ('bad-scen','m4','llama-cpp','metal','zh-core','3.1.0','phase2.v3','off','decode_tps','',0,'agent-radix-kv-v2',40,40,40,1,1,now())`,
        ),
      ).rejects.toThrow(/community_aggregates_cache_scenario_id_check/);

      for (const [role, uid] of [["anon", null], ["authenticated", USER_A]] as const) {
        await expect(runAs(role, uid, (c) => c.query("SELECT public.extract_agent_metric_num('{}'::jsonb, 'cold_prefill_tps')"))).rejects.toThrow(/permission denied/);
        await expect(runAs(role, uid, (c) => c.query("SELECT public.community_aggregate_context_tier('agent-interaction', '{}'::jsonb, 131072)"))).rejects.toThrow(/permission denied/);
        await expect(runAs(role, uid, (c) => c.query("SELECT public.community_aggregate_scenario_id('agent-interaction', '{}'::jsonb)"))).rejects.toThrow(/permission denied/);
      }
    } finally {
      await admin.end().catch(() => {});
      await pg.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  }, 60_000);
});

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

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";

function makeMetrics(
  agentId: "dima" | "codex",
  overrides: Partial<AgentMetricsRecord> = {},
): AgentMetricsRecord {
  return {
    agent_id: agentId,
    agent_version: agentId === "dima" ? "0.4.2" : "0.9.0",
    protocol_mode: agentId === "dima" ? "native_chat" : "responses_to_chat_bridge",
    scenario_id: "repo-fix-200k",
    context_tier: 204800,
    actual_context_min_tokens: 131072,
    actual_context_median_tokens: 163840,
    actual_context_max_tokens: 196608,
    sweet_spot_reached: true,
    cold_prefill_tps: 400,
    cold_ttft_s: 30,
    prefill_source: "engine",
    warm_ttft_p50_ms: 800,
    warm_ttft_p95_ms: 1400,
    incremental_prefill_tps: null,
    cache_hit_rate: 0.8,
    agent_prefix_stability: 0.9,
    decode_tps_median: 40,
    decode_curve: [
      {
        bucket: "128k",
        min_tokens: 131072,
        max_tokens: 163839,
        turns: 6,
        decode_tps_median: 44,
        warm_ttft_median_ms: 700,
      },
      {
        bucket: "160k",
        min_tokens: 163840,
        max_tokens: 196608,
        turns: 8,
        decode_tps_median: 36,
        warm_ttft_median_ms: 900,
      },
    ],
    primary_turns: 14,
    total_tool_calls: 20,
    valid_tool_call_rate: 0.9,
    protocol_errors: 0,
    compaction_count: 1,
    completion_status: "completed",
    wall_time_s: 150,
    model_time_s: 120,
    agent_overhead_s: 30,
    ...overrides,
  };
}

describe("0017_community_agent_interaction migration, bucket isolation, median_agent_metrics & RLS", () => {
  it("isolates dima vs codex aggregate buckets, computes exact median_agent_metrics preserving nulls, enforces CHECKs & RLS", async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "website-agent-interaction-"));
    const port = 54541;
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
      ) =>
        JSON.stringify({
          schema_version: "community-submission.v1",
          source_manifest_sha256: shaChar.repeat(64),
          artifact_id: "qwen3-coder-30b-q4",
          binding_confidence: "catalog_matched",
          engine: "llama-cpp",
          backend: "metal",
          suite: AGENT_INTERACTION_SUITE,
          bundle_version: "1.0.0",
          scorer_version: "phase2.v3",
          reasoning_mode: "off",
          speed_metric: "decode_tps",
          speed_tps: speedTps,
          passed: Math.round(passRate * 10),
          total: 10,
          pass_rate: passRate,
          peak_mem_bytes: 28_000_000_000,
          context_size: 204800,
          hardware_label: "Apple M4 Max 128GB",
          hardware_class: "apple-m4-max-128g",
          visibility: "public",
          agent_id: agentId,
          agent_metrics: metrics,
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
        cold_prefill_tps: 600,
        warm_ttft_p50_ms: 1200,
        warm_ttft_p95_ms: 1600,
        cache_hit_rate: 0.9,
        valid_tool_call_rate: 1.0,
        incremental_prefill_tps: null,
        decode_curve: [
          {
            bucket: "128k",
            min_tokens: 131072,
            max_tokens: 163839,
            turns: 6,
            decode_tps_median: 52,
            warm_ttft_median_ms: 900,
          },
          {
            bucket: "160k",
            min_tokens: 163840,
            max_tokens: 196608,
            turns: 8,
            decode_tps_median: 40,
            warm_ttft_median_ms: 1100,
          },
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

      // Public submissions view exposes trigger-populated agent_id and agent_metrics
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

      // Public aggregates MUST keep dima and codex in separate buckets!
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
        {
          bucket: "128k",
          min_tokens: 131072,
          max_tokens: 163839,
          turns: 6,
          decode_tps_median: 48,
          warm_ttft_median_ms: 800,
        },
        {
          bucket: "160k",
          min_tokens: 163840,
          max_tokens: 196608,
          turns: 8,
          decode_tps_median: 38,
          warm_ttft_median_ms: 1000,
        },
      ]);

      // Full refresh produces identical rows
      await runAs("service_role", null, (c) => c.query("SELECT public.refresh_community_aggregates()"));
      const aggsAfterRefresh = await runAs("anon", null, (c) =>
        c.query(
          "SELECT agent_id, sample_count, contributor_count, median_tps, median_agent_metrics FROM public.public_community_aggregates WHERE suite = $1 ORDER BY agent_id",
          [AGENT_INTERACTION_SUITE],
        ),
      );
      expect(aggsAfterRefresh.rows).toEqual(aggs.rows);

      // Admin RPC includes agent_id and agent_metrics
      const adminList = await admin.query(
        "SELECT public.admin_list_benchmark_submissions('approved', 20) AS rows",
      );
      const adminRows = adminList.rows[0].rows as Array<{
        agent_id: string | null;
        agent_metrics: AgentMetricsRecord | null;
      }>;
      expect(adminRows.some((r) => r.agent_id === "dima" && r.agent_metrics !== null)).toBe(true);
      expect(adminRows.some((r) => r.agent_id === "codex" && r.agent_metrics !== null)).toBe(true);

      // DB CHECK constraints reject invalid agent_id and non-object agent_metrics
      await expect(
        admin.query(
          `INSERT INTO public.benchmark_submissions (
            user_id, artifact_id, binding_confidence, engine, backend, suite, bundle_version, scorer_version,
            reasoning_mode, speed_metric, speed_tps, hardware_label, hardware_class, source_manifest_sha256, payload, agent_id
          ) VALUES (
            $1, 'bad-agent', 'catalog_matched', 'llama-cpp', 'metal', 'agent-interaction', '1.0.0', 'phase2.v3',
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
            $1, 'bad-metrics', 'catalog_matched', 'llama-cpp', 'metal', 'agent-interaction', '1.0.0', 'phase2.v3',
            'off', 'decode_tps', 30, 'M4', 'm4', $2, '{}'::jsonb, '[]'::jsonb
          )`,
          [USER_A, "b".repeat(64)],
        ),
      ).rejects.toThrow(/benchmark_submissions_agent_metrics_object_check/);

      // RLS & privilege hygiene on internal helper
      await expect(
        runAs("anon", null, (c) => c.query("SELECT public.extract_agent_metric_num('{}'::jsonb, 'cold_prefill_tps')")),
      ).rejects.toThrow(/permission denied/);
      await expect(
        runAs("authenticated", USER_A, (c) =>
          c.query("SELECT public.extract_agent_metric_num('{}'::jsonb, 'cold_prefill_tps')"),
        ),
      ).rejects.toThrow(/permission denied/);
    } finally {
      await admin.end().catch(() => {});
      await pg.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  }, 60_000);
});

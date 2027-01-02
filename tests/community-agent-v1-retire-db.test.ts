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
import { allocateFreeLoopbackPort } from "./helpers/loopback-port";

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";

function makeMetrics(overrides: Partial<AgentMetricsRecord> = {}): AgentMetricsRecord {
  return {
    agent_id: "dima", agent_version: "0.4.2", protocol_mode: "native_chat",
    scenario_id: "agent-radix-kv-v2", context_tier: 204800,
    actual_context_min_tokens: 131072, actual_context_median_tokens: 163840, actual_context_max_tokens: 196608,
    sweet_spot_reached: true, cold_prefill_tps: 400, cold_ttft_s: 30, prefill_source: "engine",
    warm_ttft_p50_ms: 800, warm_ttft_p95_ms: 1400, incremental_prefill_tps: null,
    cache_hit_rate: 0.85, agent_prefix_stability: 0.9, decode_tps_median: 40,
    decode_curve: [
      { bucket: "128k", min_tokens: 131072, max_tokens: 163839, turns: 6, decode_tps_median: 44, warm_ttft_median_ms: 700 },
    ],
    primary_turns: 14, total_tool_calls: 20, valid_tool_call_rate: 0.9, protocol_errors: 0, compaction_count: 1,
    completion_status: "completed", wall_time_s: 150, model_time_s: 120, agent_overhead_s: 30,
    ...overrides,
  };
}

function buildPre0023MigrationsDir(rootDir: string): string {
  const outDir = path.join(rootDir, "drizzle-pre-0023");
  fs.cpSync(path.resolve("drizzle"), outDir, { recursive: true });
  const journalPath = path.join(outDir, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as {
    entries: Array<{ idx: number; tag: string }>;
  };
  journal.entries = journal.entries.filter((entry) => entry.idx < 23);
  fs.writeFileSync(journalPath, JSON.stringify(journal, null, 2));
  fs.rmSync(path.join(outDir, "0023_community_agent_scenario_bucket.sql"), { force: true });
  return outDir;
}

describe("0023 migration purges retired agent-interaction v1 data and enforces v2-only CHECK guards", () => {
  it("purges pre-existing v1 rows across submissions/cache/views, splits surviving v2 scenarios, and blocks new v1 inserts", async () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "website-agent-v1-retire-"));
    const dataDir = path.join(tempRoot, "pgdata");
    const port = await allocateFreeLoopbackPort();
    const pg = new EmbeddedPostgres({ databaseDir: dataDir, user: "postgres", password: "postgres", port, persistent: false });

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
        CREATE TABLE auth.users (id uuid PRIMARY KEY, raw_user_meta_data jsonb DEFAULT '{}'::jsonb);
        CREATE TABLE auth.identities (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
          provider text NOT NULL, provider_id text NOT NULL,
          identity_data jsonb NOT NULL DEFAULT '{}'::jsonb,
          created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
          SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
        $$;
        GRANT USAGE ON SCHEMA auth TO anon, authenticated;
        GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;
      `);

      await runMigrations(connectionString, buildPre0023MigrationsDir(tempRoot));

      const runAs = async <T>(role: "anon" | "authenticated" | "service_role", uid: string | null, fn: (c: Client) => Promise<T>): Promise<T> => {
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
      };

      await admin.query("INSERT INTO auth.users (id) VALUES ($1), ($2)", [USER_A, USER_B]);
      await admin.query(
        `INSERT INTO auth.identities (user_id, provider, provider_id, identity_data) VALUES
          ($1, 'github', 'gh-ret-a', '{"user_name":"alice","name":"Alice","avatar_url":""}'::jsonb),
          ($2, 'github', 'gh-ret-b', '{"user_name":"bob","name":"Bob","avatar_url":""}'::jsonb)`,
        [USER_A, USER_B],
      );
      await runAs("authenticated", USER_A, (c) => c.query("SELECT * FROM public.ensure_my_profile()"));
      await runAs("authenticated", USER_B, (c) => c.query("SELECT * FROM public.ensure_my_profile()"));
      await admin.query("UPDATE public.user_profiles SET trust_level = 'trusted' WHERE user_id IN ($1, $2)", [USER_A, USER_B]);

      const makeSub = (
        shaChar: string,
        overrides: Record<string, unknown>,
      ) =>
        JSON.stringify({
          schema_version: "community-submission.v1",
          source_manifest_sha256: shaChar.repeat(64),
          artifact_id: "qwen4-35b-q4",
          binding_confidence: "catalog_matched",
          engine: "llama-cpp",
          backend: "metal",
          suite: AGENT_INTERACTION_SUITE,
          bundle_version: "2.0.0",
          scorer_version: "phase2.v3",
          reasoning_mode: "off",
          speed_metric: "decode_tps",
          speed_tps: 40,
          passed: 8,
          total: 10,
          pass_rate: 0.8,
          peak_mem_bytes: 24_000_000_000,
          context_size: 204800,
          hardware_label: "Apple M4 Max 128GB",
          hardware_class: "apple-m4-max-128g",
          visibility: "public",
          agent_id: "dima",
          agent_metrics: makeMetrics(),
          ...overrides,
        });

      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
        USER_A, makeSub("1", { bundle_version: "1.0.0", speed_tps: 52, passed: 5, total: 5, pass_rate: 1.0, agent_metrics: makeMetrics({ scenario_id: "agent-repo-debug-v1", decode_tps_median: 52 }) }),
      ]);
      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
        USER_B, makeSub("2", { artifact_id: "legacy-minor-q4", bundle_version: "1.2.0", speed_tps: 49, agent_metrics: makeMetrics({ scenario_id: "legacy-custom", decode_tps_median: 49 }) }),
      ]);
      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
        USER_A, makeSub("3", { bundle_version: "2.0.0", speed_tps: 55, passed: 10, total: 10, pass_rate: 1.0, agent_metrics: makeMetrics({ scenario_id: " AGENT-REPO-DEBUG-V1 ", decode_tps_median: 55 }) }),
      ]);
      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
        USER_A, makeSub("4", { bundle_version: "2.0.0", speed_tps: 38, passed: 10, total: 12, pass_rate: 10 / 12, agent_metrics: makeMetrics({ scenario_id: "agent-radix-kv-v2", decode_tps_median: 38, completion_status: "task_failed" }) }),
      ]);
      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
        USER_B, makeSub("5", { bundle_version: "2.0.0", speed_tps: 44, passed: 12, total: 12, pass_rate: 1.0, agent_metrics: makeMetrics({ scenario_id: "agent-scheduler-v2", decode_tps_median: 44, completion_status: "completed" }) }),
      ]);
      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
        USER_A, makeSub("6", { artifact_id: "core-keep-q4", suite: "zh-core", bundle_version: "3.1.0", context_size: 16384, agent_id: null, agent_metrics: null }),
      ]);
      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
        USER_A, makeSub("a", { artifact_id: "timeout-partial-q4", bundle_version: "2.0.0", speed_tps: 41, passed: 11, total: 12, pass_rate: 11 / 12, agent_metrics: makeMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: "timeout" }) }),
      ]);
      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
        USER_B, makeSub("b", { artifact_id: "engine-err-q4", bundle_version: "2.0.0", speed_tps: 42, passed: 6, total: 12, pass_rate: 0.5, agent_metrics: makeMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: "engine_error" }) }),
      ]);
      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
        USER_A, makeSub("c", { artifact_id: "cancelled-q4", bundle_version: "2.0.0", speed_tps: 43, passed: 9, total: 12, pass_rate: 0.75, agent_metrics: makeMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: "cancelled" }) }),
      ]);
      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
        USER_B, makeSub("d", { artifact_id: "overflow-q4", bundle_version: "2.0.0", speed_tps: 39, passed: 8, total: 12, pass_rate: 8 / 12, agent_metrics: makeMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: "context_overflow" }) }),
      ]);
      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
        USER_A, makeSub("e", { artifact_id: "proto-err-q4", bundle_version: "2.0.0", speed_tps: 37, passed: 4, total: 12, pass_rate: 4 / 12, agent_metrics: makeMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: "tool_protocol_error" }) }),
      ]);
      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
        USER_B, makeSub("f", { artifact_id: "zero-pass-q4", bundle_version: "2.0.0", speed_tps: 35, passed: 0, total: 12, pass_rate: 0, agent_metrics: makeMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: "task_failed" }) }),
      ]);
      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
        USER_A, makeSub("0", { artifact_id: "null-quality-q4", bundle_version: "2.0.0", speed_tps: 36, passed: null, total: null, pass_rate: null, agent_metrics: makeMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: "completed" }) }),
      ]);
      await admin.query(
        `INSERT INTO public.benchmark_submissions (
          user_id, artifact_id, binding_confidence, engine, backend, suite, bundle_version, scorer_version,
          reasoning_mode, speed_metric, speed_tps, hardware_label, hardware_class, source_manifest_sha256, payload, status, agent_id, agent_metrics
        ) VALUES ($1, 'pending-v1', 'catalog_matched', 'llama-cpp', 'metal', 'agent-interaction', '1.0.0', 'phase2.v3',
          'off', 'decode_tps', 30, 'Apple M4 Max 128GB', 'apple-m4-max-128g', $2, '{}'::jsonb, 'pending', 'dima', $3::jsonb)`,
        [USER_B, "7".repeat(64), JSON.stringify(makeMetrics({ scenario_id: "agent-repo-debug-v1" }))],
      );

      expect((await admin.query("SELECT count(*)::int AS n FROM public.benchmark_submissions")).rows[0].n).toBe(14);

      await runMigrations(connectionString, path.resolve("drizzle"));

      const remainingSubs = await admin.query(
        `SELECT suite, artifact_id, bundle_version, COALESCE(agent_metrics->>'scenario_id', '') AS scenario_id
         FROM public.benchmark_submissions ORDER BY suite ASC, scenario_id ASC`,
      );
      expect(remainingSubs.rows).toEqual([
        { suite: "agent-interaction", artifact_id: "qwen4-35b-q4", bundle_version: "2.0.0", scenario_id: "agent-radix-kv-v2" },
        { suite: "agent-interaction", artifact_id: "qwen4-35b-q4", bundle_version: "2.0.0", scenario_id: "agent-scheduler-v2" },
        { suite: "zh-core", artifact_id: "core-keep-q4", bundle_version: "3.1.0", scenario_id: "" },
      ]);

      const pubSubs = await runAs("anon", null, (c) =>
        c.query(
          `SELECT suite, artifact_id, bundle_version, COALESCE(agent_metrics->>'scenario_id', '') AS scenario_id
           FROM public.public_benchmark_submissions ORDER BY suite ASC, scenario_id ASC`,
        ),
      );
      expect(pubSubs.rows).toEqual(remainingSubs.rows);

      const cacheAggs = await admin.query(
        `SELECT suite, artifact_id, bundle_version, scenario_id, sample_count, median_tps
         FROM public.community_aggregates_cache ORDER BY suite ASC, scenario_id ASC`,
      );
      expect(cacheAggs.rows).toEqual([
        { suite: "agent-interaction", artifact_id: "qwen4-35b-q4", bundle_version: "2.0.0", scenario_id: "agent-radix-kv-v2", sample_count: 1, median_tps: 38 },
        { suite: "agent-interaction", artifact_id: "qwen4-35b-q4", bundle_version: "2.0.0", scenario_id: "agent-scheduler-v2", sample_count: 1, median_tps: 44 },
        { suite: "zh-core", artifact_id: "core-keep-q4", bundle_version: "3.1.0", scenario_id: "", sample_count: 1, median_tps: 40 },
      ]);

      const pubAggs = await runAs("anon", null, (c) =>
        c.query(
          `SELECT suite, artifact_id, bundle_version, scenario_id, sample_count, median_tps
           FROM public.public_community_aggregates ORDER BY suite ASC, scenario_id ASC`,
        ),
      );
      expect(pubAggs.rows).toEqual(cacheAggs.rows);

      await expect(
        admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
          USER_A, makeSub("8", { bundle_version: "1.0.0", agent_metrics: makeMetrics({ scenario_id: "agent-radix-kv-v2" }) }),
        ]),
      ).rejects.toThrow(/benchmark_submissions_agent_v2_only_check/);

      await expect(
        admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
          USER_A, makeSub("9", { bundle_version: "2.0.0", agent_metrics: makeMetrics({ scenario_id: "agent-repo-debug-v1" }) }),
        ]),
      ).rejects.toThrow(/benchmark_submissions_agent_v2_only_check/);

      for (const [shaChar, patch] of [
        ["a", { artifact_id: "post-timeout", passed: 11, total: 12, pass_rate: 11 / 12, agent_metrics: makeMetrics({ completion_status: "timeout" }) }],
        ["b", { artifact_id: "post-engine-err", passed: 6, total: 12, pass_rate: 0.5, agent_metrics: makeMetrics({ completion_status: "engine_error" }) }],
        ["c", { artifact_id: "post-cancelled", passed: 9, total: 12, pass_rate: 0.75, agent_metrics: makeMetrics({ completion_status: "cancelled" }) }],
        ["d", { artifact_id: "post-zero", passed: 0, total: 12, pass_rate: 0, agent_metrics: makeMetrics({ completion_status: "task_failed" }) }],
        ["e", { artifact_id: "post-null-rate", passed: null, total: null, pass_rate: null, agent_metrics: makeMetrics({ completion_status: "completed" }) }],
        ["f", { artifact_id: "post-null-counts", passed: null, total: null, pass_rate: 0.5, agent_metrics: makeMetrics({ completion_status: "task_failed" }) }],
        ["0", { artifact_id: "post-v3", bundle_version: "3.0.0", passed: 12, total: 12, pass_rate: 1.0, agent_metrics: makeMetrics({ completion_status: "completed" }) }],
      ] as const) {
        await expect(
          admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
            USER_A, makeSub(shaChar, { bundle_version: "2.0.0", ...patch }),
          ]),
        ).rejects.toThrow(/benchmark_submissions_agent_v2_only_check/);
      }

      for (const [art, bver, scen, rate, status] of [
        ["v1-cache", "1.0.0", "agent-radix-kv-v2", 0.9, "completed"],
        ["v1-scen-cache", "2.0.0", "agent-repo-debug-v1", 0.9, "completed"],
        ["timeout-cache", "2.0.0", "agent-radix-kv-v2", 11 / 12, "timeout"],
        ["zero-cache", "2.0.0", "agent-radix-kv-v2", 0, "task_failed"],
        ["null-rate-cache", "2.0.0", "agent-radix-kv-v2", null, "completed"],
      ] as const) {
        await expect(
          admin.query(
            `INSERT INTO public.community_aggregates_cache (
              artifact_id, hardware_class, engine, backend, suite, bundle_version, scorer_version,
              reasoning_mode, speed_metric, agent_id, context_tier, scenario_id, median_tps, p25_tps, p75_tps,
              median_pass_rate, median_agent_metrics, sample_count, contributor_count, updated_at
            ) VALUES ($1,'m4','llama-cpp','metal','agent-interaction',$2,'phase2.v3','off','decode_tps','dima',204800,$3,40,40,40,$4,$5::jsonb,1,1,now())`,
            [art, bver, scen, rate, JSON.stringify(makeMetrics({ scenario_id: scen, completion_status: status }))],
          ),
        ).rejects.toThrow(/community_aggregates_cache_agent_v2_only_check/);
      }
    } finally {
      await admin.end().catch(() => {});
      await pg.stop();
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  }, 60_000);
});

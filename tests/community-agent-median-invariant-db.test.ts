import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { Client } from "pg";
import { describe, expect, it } from "vitest";

import { runMigrations } from "@/db/migrate";
import {
  AGENT_INTERACTION_SUITE,
  MAX_DECODE_CURVE_POINTS,
  parseStrictAgentMetrics,
  type AgentDecodeCurvePoint,
  type AgentMetricsRecord,
} from "@/modules/community/agent-interaction";
import { aggregateToRow } from "@/modules/community/benchmark-adapters";
import { buildHardwareIndex } from "@/modules/community/benchmark-hardware";
import type { PublicCommunityAggregate } from "@/modules/community/contracts";
import { allocateFreeLoopbackPort } from "./helpers/loopback-port";

const USER_A = "33333333-3333-3333-3333-333333333333";
const USER_B = "44444444-4444-4444-4444-444444444444";
const USER_C = "55555555-5555-5555-5555-555555555555";

function makeAgentMetrics(overrides: Partial<AgentMetricsRecord> = {}): AgentMetricsRecord {
  return {
    agent_id: "dima",
    agent_version: "0.4.2",
    protocol_mode: "native_chat",
    scenario_id: "repo-fix-200k",
    context_tier: 204800,
    actual_context_min_tokens: 131072,
    actual_context_median_tokens: 163840,
    actual_context_max_tokens: 196608,
    sweet_spot_reached: true,
    cold_prefill_tps: 420,
    cold_ttft_s: 28,
    prefill_source: "engine",
    warm_ttft_p50_ms: 820,
    warm_ttft_p95_ms: 1450,
    incremental_prefill_tps: null,
    cache_hit_rate: 0.84,
    agent_prefix_stability: 0.91,
    decode_tps_median: 41,
    decode_curve: [
      {
        bucket: "128k",
        min_tokens: 131072,
        max_tokens: 163839,
        turns: 6,
        decode_tps_median: 44,
        warm_ttft_median_ms: 760,
      },
    ],
    primary_turns: 12,
    total_tool_calls: 12,
    valid_tool_call_rate: 0.9167,
    protocol_errors: 0,
    compaction_count: 1,
    completion_status: "completed",
    wall_time_s: 160,
    model_time_s: 125,
    agent_overhead_s: 35,
    ...overrides,
  };
}

function makeCurveRange(prefix: string, startIdx: number, count: number): AgentDecodeCurvePoint[] {
  return Array.from({ length: count }, (_, idx) => {
    const n = startIdx + idx;
    const minTokens = n * 8192;
    return {
      bucket: `${prefix}-${n}`,
      min_tokens: minTokens,
      max_tokens: minTokens + 8191,
      turns: 2 + (idx % 4),
      decode_tps_median: 45 - idx,
      warm_ttft_median_ms: 500 + idx * 40,
    };
  });
}

function buildPre0021MigrationsDir(rootDir: string): string {
  const outDir = path.join(rootDir, "drizzle-pre-0021");
  fs.cpSync(path.resolve("drizzle"), outDir, { recursive: true });
  const journalPath = path.join(outDir, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as {
    entries: Array<{ idx: number; tag: string }>;
  };
  journal.entries = journal.entries.filter((entry) => entry.idx < 21);
  fs.writeFileSync(journalPath, JSON.stringify(journal, null, 2));
  fs.rmSync(path.join(outDir, "0021_fix_agent_median_invariants.sql"), { force: true });
  return outDir;
}

describe("community agent aggregate median cross-field invariants", () => {
  it("repairs pre-0021 poisoned aggregates on upgrade and preserves strictly parseable median_agent_metrics across all cross-field invariants", async () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "website-agent-median-invariant-"));
    const dataDir = path.join(tempRoot, "pgdata");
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

      await runMigrations(connectionString, buildPre0021MigrationsDir(tempRoot));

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

      await admin.query("INSERT INTO auth.users (id) VALUES ($1), ($2), ($3)", [USER_A, USER_B, USER_C]);
      await admin.query(
        `INSERT INTO auth.identities (user_id, provider, provider_id, identity_data)
         VALUES
           ($1, 'github', 'gh-inv-a', '{"user_name":"alice","name":"Alice","avatar_url":""}'::jsonb),
           ($2, 'github', 'gh-inv-b', '{"user_name":"bob","name":"Bob","avatar_url":""}'::jsonb),
           ($3, 'github', 'gh-inv-c', '{"user_name":"carol","name":"Carol","avatar_url":""}'::jsonb)`,
        [USER_A, USER_B, USER_C],
      );
      for (const uid of [USER_A, USER_B, USER_C]) {
        await runAs("authenticated", uid, (c) => c.query("SELECT * FROM public.ensure_my_profile()"));
      }
      await admin.query(
        "UPDATE public.user_profiles SET trust_level = 'trusted' WHERE user_id IN ($1, $2, $3)",
        [USER_A, USER_B, USER_C],
      );

      const makePayload = (
        artifactId: string,
        shaChar: string,
        metrics: AgentMetricsRecord,
        speedTps: number,
        passed: number,
      ) =>
        JSON.stringify({
          schema_version: "community-submission.v1",
          source_manifest_sha256: shaChar.repeat(64),
          artifact_id: artifactId,
          binding_confidence: "catalog_matched",
          engine: "llama-cpp",
          backend: "metal",
          suite: AGENT_INTERACTION_SUITE,
          bundle_version: "1.0.0",
          scorer_version: "phase2.v3",
          reasoning_mode: "off",
          speed_metric: "decode_tps",
          speed_tps: speedTps,
          passed,
          total: 10,
          pass_rate: passed / 10,
          peak_mem_bytes: 28_000_000_000,
          context_size: 204800,
          hardware_label: "Apple M4 Max 128GB",
          hardware_class: "apple-m4-max-128g",
          visibility: "public",
          agent_id: "dima",
          agent_metrics: metrics,
        });

      const ingestBucket = async (
        artifactId: string,
        entries: readonly [string, string, AgentMetricsRecord, number, number][],
      ): Promise<PublicCommunityAggregate> => {
        for (const [uid, shaChar, metrics, speedTps, passed] of entries) {
          expect(() => parseStrictAgentMetrics(metrics)).not.toThrow();
          await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20)", [
            uid,
            makePayload(artifactId, shaChar, metrics, speedTps, passed),
          ]);
        }
        const res = await runAs("anon", null, (c) =>
          c.query<PublicCommunityAggregate>(
            "SELECT * FROM public.public_community_aggregates WHERE suite = $1 AND artifact_id = $2",
            [AGENT_INTERACTION_SUITE, artifactId],
          ),
        );
        expect(res.rows).toHaveLength(1);
        return res.rows[0]!;
      };

      const preUpgradeToolAgg = await ingestBucket("qwen3-coder-tool-invariant", [
        [
          USER_A,
          "a",
          makeAgentMetrics({
            completion_status: "tool_protocol_error",
            total_tool_calls: 0,
            valid_tool_call_rate: null,
            protocol_errors: 3,
          }),
          39,
          0,
        ],
        [
          USER_B,
          "b",
          makeAgentMetrics({
            completion_status: "tool_protocol_error",
            total_tool_calls: 0,
            valid_tool_call_rate: null,
            protocol_errors: 4,
          }),
          40,
          0,
        ],
        [
          USER_C,
          "c",
          makeAgentMetrics({
            completion_status: "completed",
            total_tool_calls: 12,
            valid_tool_call_rate: 0.9167,
            protocol_errors: 0,
          }),
          42,
          10,
        ],
      ]);

      expect(() => parseStrictAgentMetrics(preUpgradeToolAgg.median_agent_metrics)).toThrow(
        "invalid_tool_call_metrics",
      );
      expect(
        aggregateToRow(preUpgradeToolAgg, undefined, buildHardwareIndex([], [], [preUpgradeToolAgg]))
          .agentMetrics,
      ).toBeNull();

      await runMigrations(connectionString, path.resolve("drizzle"));

      const repairedToolRes = await runAs("anon", null, (c) =>
        c.query<PublicCommunityAggregate>(
          "SELECT * FROM public.public_community_aggregates WHERE suite = $1 AND artifact_id = $2",
          [AGENT_INTERACTION_SUITE, "qwen3-coder-tool-invariant"],
        ),
      );
      expect(repairedToolRes.rows).toHaveLength(1);
      const toolAgg = repairedToolRes.rows[0]!;
      const toolRow = aggregateToRow(toolAgg, undefined, buildHardwareIndex([], [], [toolAgg]));
      expect(() => parseStrictAgentMetrics(toolAgg.median_agent_metrics)).not.toThrow();
      expect(toolRow.agentMetrics).not.toBeNull();
      expect(toolRow.agentMetrics?.total_tool_calls).toBe(0);
      expect(toolRow.agentMetrics?.valid_tool_call_rate).toBeNull();
      expect(toolRow.agentMetrics?.cold_prefill_tps).toBe(420);
      expect(toolRow.agentMetrics?.warm_ttft_p50_ms).toBe(820);
      expect(toolRow.agentMetrics?.decode_tps_median).toBe(41);
      expect(toolRow.agentMetrics?.context_tier).toBe(204800);

      const contextTimingAgg = await ingestBucket("qwen3-coder-range-timing-invariant", [
        [
          USER_A,
          "d",
          makeAgentMetrics({
            actual_context_min_tokens: 150000,
            actual_context_median_tokens: null,
            actual_context_max_tokens: null,
            warm_ttft_p50_ms: 1800,
            warm_ttft_p95_ms: null,
            wall_time_s: 55,
            model_time_s: null,
            agent_overhead_s: null,
          }),
          38,
          8,
        ],
        [
          USER_B,
          "e",
          makeAgentMetrics({
            actual_context_min_tokens: 160000,
            actual_context_median_tokens: null,
            actual_context_max_tokens: null,
            warm_ttft_p50_ms: 1900,
            warm_ttft_p95_ms: null,
            wall_time_s: 60,
            model_time_s: null,
            agent_overhead_s: null,
          }),
          40,
          9,
        ],
        [
          USER_C,
          "f",
          makeAgentMetrics({
            actual_context_min_tokens: 20000,
            actual_context_median_tokens: 40000,
            actual_context_max_tokens: 80000,
            warm_ttft_p50_ms: 600,
            warm_ttft_p95_ms: 1000,
            wall_time_s: 210,
            model_time_s: 150,
            agent_overhead_s: 60,
          }),
          44,
          10,
        ],
      ]);

      const rangeRow = aggregateToRow(
        contextTimingAgg,
        undefined,
        buildHardwareIndex([], [], [contextTimingAgg]),
      );
      expect(() => parseStrictAgentMetrics(contextTimingAgg.median_agent_metrics)).not.toThrow();
      expect(rangeRow.agentMetrics).not.toBeNull();
      expect(rangeRow.agentMetrics?.actual_context_min_tokens).toBe(150000);
      expect(rangeRow.agentMetrics?.actual_context_median_tokens).toBe(150000);
      expect(rangeRow.agentMetrics?.actual_context_max_tokens).toBe(150000);
      expect(rangeRow.agentMetrics?.warm_ttft_p50_ms).toBe(1800);
      expect(rangeRow.agentMetrics?.warm_ttft_p95_ms).toBe(1800);
      expect(rangeRow.agentMetrics?.wall_time_s).toBe(150);
      expect(rangeRow.agentMetrics?.model_time_s).toBe(150);

      const medAboveMaxAgg = await ingestBucket("qwen3-coder-med-above-max-invariant", [
        [
          USER_A,
          "g",
          makeAgentMetrics({
            actual_context_min_tokens: null,
            actual_context_median_tokens: 180000,
            actual_context_max_tokens: null,
          }),
          40,
          9,
        ],
        [
          USER_B,
          "h",
          makeAgentMetrics({
            actual_context_min_tokens: null,
            actual_context_median_tokens: 190000,
            actual_context_max_tokens: null,
          }),
          41,
          9,
        ],
        [
          USER_C,
          "i",
          makeAgentMetrics({
            actual_context_min_tokens: 50000,
            actual_context_median_tokens: 70000,
            actual_context_max_tokens: 90000,
          }),
          42,
          10,
        ],
      ]);

      const medAboveMaxRow = aggregateToRow(
        medAboveMaxAgg,
        undefined,
        buildHardwareIndex([], [], [medAboveMaxAgg]),
      );
      expect(() => parseStrictAgentMetrics(medAboveMaxAgg.median_agent_metrics)).not.toThrow();
      expect(medAboveMaxRow.agentMetrics).not.toBeNull();
      expect(medAboveMaxRow.agentMetrics?.actual_context_min_tokens).toBe(50000);
      expect(medAboveMaxRow.agentMetrics?.actual_context_median_tokens).toBe(90000);
      expect(medAboveMaxRow.agentMetrics?.actual_context_max_tokens).toBe(90000);

      const curveAgg = await ingestBucket("qwen3-coder-curve-cap-invariant", [
        [
          USER_A,
          "j",
          makeAgentMetrics({
            decode_curve: makeCurveRange("v1", 0, 8),
          }),
          40,
          9,
        ],
        [
          USER_B,
          "k",
          makeAgentMetrics({
            decode_curve: makeCurveRange("v2", 8, 8),
          }),
          41,
          10,
        ],
      ]);

      const curveRow = aggregateToRow(
        curveAgg,
        undefined,
        buildHardwareIndex([], [], [curveAgg]),
      );
      expect(() => parseStrictAgentMetrics(curveAgg.median_agent_metrics)).not.toThrow();
      expect(curveRow.agentMetrics).not.toBeNull();
      expect(curveRow.agentMetrics?.decode_curve.length).toBeLessThanOrEqual(
        MAX_DECODE_CURVE_POINTS,
      );
      expect(curveRow.agentMetrics?.decode_curve.length).toBe(MAX_DECODE_CURVE_POINTS);
    } finally {
      await admin.end().catch(() => {});
      await pg.stop();
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  }, 60_000);
});

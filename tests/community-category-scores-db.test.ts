import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { Client } from "pg";
import { describe, expect, it } from "vitest";

import { assertSessionPoolerConnectionString, runMigrations } from "@/db/migrate";
import { parseStrictAgentMetrics } from "@/modules/community/agent-interaction";
import { allocateFreeLoopbackPort } from "./helpers/loopback-port";

const USER_B = "22222222-2222-2222-2222-222222222222";

describe("0011_community_category_scores migration, views & RPC", () => {
  it("populates category_scores via trigger, exposes views/admin RPC, and computes null-safe OS medians", async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "website-category-scores-"));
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

      await admin.query(`INSERT INTO auth.users (id, raw_user_meta_data) VALUES ($1, '{}'::jsonb)`, [USER_B]);
      await admin.query(
        `INSERT INTO auth.identities (user_id, provider, provider_id, identity_data)
         VALUES ($1, 'github', 'gh-1002', '{"user_name":"bob","name":"Bob","avatar_url":"https://a/b.png"}'::jsonb)`,
        [USER_B],
      );
      await runAs("authenticated", USER_B, (c) => c.query("SELECT * FROM public.ensure_my_profile()"));

      const makeOsOps = (sha: string, scores: Record<string, unknown> | null) =>
        JSON.stringify({
          schema_version: "community-submission.v1",
          source_manifest_sha256: sha,
          artifact_id: "model-qwen4-35b-a3b-fable5-coding-q4km",
          binding_confidence: "catalog_matched",
          engine: "llama-cpp",
          backend: "metal",
          suite: "zh-os-ops",
          bundle_version: "1.0.0",
          scorer_version: "phase2.v3",
          reasoning_mode: "on",
          speed_metric: "decode_tps",
          speed_tps: 66.98,
          passed: 23,
          total: 30,
          pass_rate: 23 / 30,
          peak_mem_bytes: 35_880_370_176,
          hardware_label: "Apple M5 Pro 64GB",
          hardware_class: "apple-m5-pro-64g",
          visibility: "public",
          ...(scores !== null ? { category_scores: scores } : {}),
        });

      const osScores1 = {
        os_windows: { passed: 6, total: 10, pass_rate: 0.6 },
        os_linux: { passed: 8, total: 10, pass_rate: 0.8 },
        os_macos: { passed: 9, total: 10, pass_rate: 0.9 },
      };
      const osScores2 = {
        os_windows: { passed: 8, total: 10, pass_rate: 0.8 },
        os_linux: { passed: 6, total: 10, pass_rate: 0.6 },
      };
      const osIds: number[] = [];
      for (const [sha, scores] of [["6", osScores1], ["7", osScores2], ["8", null]] as const) {
        const res = await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20) AS r", [
          USER_B,
          makeOsOps(sha.repeat(64), scores),
        ]);
        osIds.push(res.rows[0].r.submission_id as number);
      }
      const coreRes = await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20) AS r", [
        USER_B,
        JSON.stringify({
          ...JSON.parse(makeOsOps("5".repeat(64), null)),
          suite: "zh-core",
          bundle_version: "3.1.0",
        }),
      ]);
      osIds.push(coreRes.rows[0].r.submission_id as number);
      await admin.query(
        "UPDATE public.benchmark_submissions SET status = 'approved', reviewed_at = now() WHERE id = ANY($1::bigint[])",
        [osIds],
      );

      const coreAgg = await runAs("anon", null, (c) =>
        c.query("SELECT median_category_pass_rates FROM public.public_community_aggregates WHERE suite = 'zh-core'"),
      );
      expect(coreAgg.rows[0].median_category_pass_rates).toBeNull();

      const pubOs = await runAs("anon", null, (c) =>
        c.query("SELECT id::int, category_scores FROM public.public_benchmark_submissions WHERE suite = 'zh-os-ops' ORDER BY id"),
      );
      expect(pubOs.rows.map((r) => r.category_scores)).toEqual([osScores1, osScores2, null]);

      const osAgg = await runAs("anon", null, (c) =>
        c.query("SELECT median_category_pass_rates FROM public.public_community_aggregates WHERE suite = 'zh-os-ops'"),
      );
      expect(osAgg.rows[0].median_category_pass_rates).toEqual({
        os_windows: 0.7,
        os_linux: 0.7,
        os_macos: 0.9,
      });

      const adminList = await admin.query("SELECT public.admin_list_benchmark_submissions('approved', 20) AS rows");
      const adminOsRow = (adminList.rows[0].rows as Array<{ id: number; category_scores: unknown }>).find(
        (r) => r.id === osIds[0],
      );
      expect(adminOsRow?.category_scores).toEqual(osScores1);

      await expect(
        runAs("authenticated", USER_B, (c) => c.query("SELECT public.admin_list_benchmark_submissions('approved', 20)")),
      ).rejects.toThrow(/permission denied/);
      await expect(
        runAs("authenticated", USER_B, (c) =>
          c.query("UPDATE public.benchmark_submissions SET category_scores = '{}'::jsonb WHERE id = $1", [osIds[0]]),
        ),
      ).rejects.toThrow(/permission denied/);

      expect(() =>
        assertSessionPoolerConnectionString("postgres://user:pw@aws-0.pooler.supabase.com:6543/postgres"),
      ).toThrow(/6543/);
      expect(() =>
        assertSessionPoolerConnectionString("postgres://user:pw@aws-0.pooler.supabase.com:5432/postgres"),
      ).not.toThrow();

      await expect(
        runAs("authenticated", USER_B, (c) =>
          c.query("UPDATE public.user_profiles SET display_name = repeat('x', 81) WHERE user_id = $1", [USER_B]),
        ),
      ).rejects.toThrow(/user_profiles_display_name_len_check/);

      const toolCol = await admin.query(
        "SELECT column_name, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tools' AND column_name = 'seed_managed'",
      );
      expect(toolCol.rows).toEqual([{ column_name: "seed_managed", column_default: "false" }]);

      const wSha = "9".repeat(64);
      const wPayload = makeOsOps(wSha, { custom_eval: { passed: 4, total: 5, pass_rate: 0.8 } });
      const wRes = await admin.query(
        "SELECT public.ingest_benchmark_submission($1, $2::jsonb, 6) AS r",
        [USER_B, wPayload],
      );
      const wId = wRes.rows[0].r.submission_id as number;
      await runAs("authenticated", USER_B, (c) => c.query("SELECT public.withdraw_submission($1)", [wId]));
      const delRes = await runAs("authenticated", USER_B, (c) =>
        c.query("SELECT public.delete_withdrawn_submission($1) AS ok", [wId]),
      );
      expect(delRes.rows[0].ok).toBe(true);

      const resubmit = await admin.query(
        "SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50) AS r",
        [USER_B, wPayload],
      );
      expect(resubmit.rows[0].r).toMatchObject({ outcome: "error", error: "already_withdrawn", http_status: 409 });

      const rateBlocked = await admin.query(
        "SELECT public.ingest_benchmark_submission($1, $2::jsonb, 5) AS r",
        [USER_B, makeOsOps("a".repeat(64), null)],
      );
      expect(rateBlocked.rows[0].r).toMatchObject({ outcome: "error", error: "rate_limit_exceeded", http_status: 429 });

      for (const role of ["anon", "authenticated"] as const) {
        const uid = role === "authenticated" ? USER_B : null;
        await expect(
          runAs(role, uid, (c) => c.query("SELECT * FROM public.benchmark_submission_rate_events")),
        ).rejects.toThrow(/permission denied/);
        await expect(
          runAs(role, uid, (c) => c.query("SELECT * FROM public.withdrawn_submission_tombstones")),
        ).rejects.toThrow(/permission denied/);
      }

      const updatedPayload = JSON.stringify({
        ...JSON.parse(makeOsOps("6".repeat(64), { custom_future_cat: { passed: 3, total: 4, pass_rate: 0.75 } })),
        context_size: 32768,
        decode_tps: 77.5,
      });
      await admin.query("UPDATE public.benchmark_submissions SET payload = $2::jsonb WHERE id = $1", [
        osIds[0],
        updatedPayload,
      ]);
      const refreshedRow = await admin.query(
        "SELECT context_size, decode_tps, category_scores FROM public.benchmark_submissions WHERE id = $1",
        [osIds[0]],
      );
      expect(refreshedRow.rows[0]).toEqual({
        context_size: 32768,
        decode_tps: 77.5,
        category_scores: { custom_future_cat: { passed: 3, total: 4, pass_rate: 0.75 } },
      });
      const dynAgg = await runAs("anon", null, (c) =>
        c.query("SELECT median_category_pass_rates FROM public.public_community_aggregates WHERE suite = 'zh-os-ops'"),
      );
      expect(dynAgg.rows[0].median_category_pass_rates).toMatchObject({ custom_future_cat: 0.75 });

      await admin.query("UPDATE public.user_profiles SET trust_level = 'trusted' WHERE user_id = $1", [USER_B]);
      const makeAgentSub = (shaChar: string, metrics: Record<string, unknown>) =>
        JSON.stringify({
          schema_version: "community-submission.v1",
          source_manifest_sha256: shaChar.repeat(64),
          artifact_id: "qwen3-agent-clamp-q4",
          binding_confidence: "catalog_matched",
          engine: "llama-cpp",
          backend: "metal",
          suite: "agent-interaction",
          bundle_version: "1.0.0",
          scorer_version: "phase2.v3",
          reasoning_mode: "off",
          speed_metric: "decode_tps",
          speed_tps: 40,
          passed: 1,
          total: 2,
          pass_rate: 0.5,
          peak_mem_bytes: 10_000_000_000,
          context_size: 131072,
          hardware_label: "Apple M5 Pro 64GB",
          hardware_class: "apple-m5-pro-64g",
          visibility: "public",
          agent_id: "dima",
          agent_metrics: {
            agent_id: "dima",
            agent_version: "0.5.0",
            protocol_mode: "native_chat",
            scenario_id: "clamp-test",
            context_tier: 131072,
            sweet_spot_reached: true,
            cold_prefill_tps: 400,
            cold_ttft_s: 20,
            prefill_source: "engine",
            warm_ttft_p50_ms: 500,
            warm_ttft_p95_ms: 800,
            incremental_prefill_tps: null,
            cache_hit_rate: 0.8,
            agent_prefix_stability: 0.9,
            decode_tps_median: 40,
            decode_curve: [],
            primary_turns: 4,
            protocol_errors: 0,
            compaction_count: 0,
            completion_status: "completed",
            agent_overhead_s: 10,
            ...metrics,
          },
        });

      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
        USER_B,
        makeAgentSub("b", {
          actual_context_min_tokens: 1000,
          actual_context_median_tokens: 1000,
          actual_context_max_tokens: 1000,
          total_tool_calls: 0,
          valid_tool_call_rate: null,
          wall_time_s: 10,
          model_time_s: 10,
        }),
      ]);
      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
        USER_B,
        makeAgentSub("c", {
          actual_context_min_tokens: 1000,
          actual_context_median_tokens: 5000,
          actual_context_max_tokens: 5000,
          total_tool_calls: 0,
          valid_tool_call_rate: null,
          wall_time_s: 10,
          model_time_s: 10,
        }),
      ]);
      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
        USER_B,
        makeAgentSub("d", {
          actual_context_min_tokens: 9000,
          actual_context_median_tokens: 9000,
          actual_context_max_tokens: 9000,
          total_tool_calls: 4,
          valid_tool_call_rate: 1,
          wall_time_s: 100,
          model_time_s: 95,
        }),
      ]);

      const clampAgg = await runAs("anon", null, (c) =>
        c.query(
          "SELECT median_agent_metrics FROM public.public_community_aggregates WHERE artifact_id = 'qwen3-agent-clamp-q4'",
        ),
      );
      const med = clampAgg.rows[0].median_agent_metrics;
      expect(med.total_tool_calls).toBe(0);
      expect(med.valid_tool_call_rate).toBeNull();
      expect(med.model_time_s).toBeLessThanOrEqual(med.wall_time_s);
      expect(med.actual_context_median_tokens).toBeGreaterThanOrEqual(med.actual_context_min_tokens);
      expect(med.actual_context_median_tokens).toBeLessThanOrEqual(med.actual_context_max_tokens);
      expect(parseStrictAgentMetrics(med)).not.toBeNull();
    } finally {
      await admin.end().catch(() => {});
      await pg.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  }, 60_000);
});

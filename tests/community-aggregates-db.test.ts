import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { Client } from "pg";
import { describe, expect, it } from "vitest";

import { runMigrations } from "@/db/migrate";

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";
const USER_C = "33333333-3333-3333-3333-333333333333";

interface PlanNode {
  "Node Type": string;
  "Index Name"?: string;
  "Relation Name"?: string;
  Plans?: PlanNode[];
}

function collectPlanNodes(root: PlanNode): PlanNode[] {
  const out: PlanNode[] = [root];
  for (const child of root.Plans ?? []) {
    out.push(...collectPlanNodes(child));
  }
  return out;
}

function createPre0015MigrationsDir(sourceDir: string): string {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "website-migrations-pre-0015-"));
  fs.cpSync(sourceDir, tmpDir, { recursive: true });
  const journalPath = path.join(tmpDir, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as {
    version: string;
    dialect: string;
    entries: Array<{ idx: number; tag: string }>;
  };
  journal.entries = journal.entries.filter((entry) => entry.idx < 15);
  fs.writeFileSync(journalPath, JSON.stringify(journal, null, 2));
  return tmpDir;
}

describe("0015_community_aggregates_materialized migration, triggers, unknown-hardware exclusion, 9 categories & partial indexes", () => {
  it("backfills on upgrade, excludes unknown hardware, maintains exact aggregates via triggers & concurrency locks, computes all 9 categories, enforces RLS, and uses partial indexes", async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "website-agg-mat-"));
    const pre0015Dir = createPre0015MigrationsDir(path.resolve("drizzle"));
    const port = 54539;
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

      // 1. Run migrations 0000..0014 first to exercise the real production upgrade backfill path.
      await runMigrations(connectionString, pre0015Dir);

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

      await admin.query(
        `INSERT INTO auth.users (id) VALUES ($1), ($2), ($3)`,
        [USER_A, USER_B, USER_C],
      );
      await admin.query(
        `INSERT INTO auth.identities (user_id, provider, provider_id, identity_data)
         VALUES
           ($1, 'github', 'gh-a', '{"user_name":"alice","name":"Alice","avatar_url":"https://a/1.png"}'::jsonb),
           ($2, 'github', 'gh-b', '{"user_name":"bob","name":"Bob","avatar_url":"https://a/2.png"}'::jsonb),
           ($3, 'github', 'gh-c', '{"user_name":"charlie","name":"Charlie","avatar_url":"https://a/3.png"}'::jsonb)`,
        [USER_A, USER_B, USER_C],
      );
      await runAs("authenticated", USER_A, (c) => c.query("SELECT * FROM public.ensure_my_profile()"));
      await runAs("authenticated", USER_B, (c) => c.query("SELECT * FROM public.ensure_my_profile()"));
      await runAs("authenticated", USER_C, (c) => c.query("SELECT * FROM public.ensure_my_profile()"));
      await admin.query("UPDATE public.user_profiles SET trust_level = 'trusted' WHERE user_id = $1", [USER_B]);
      await admin.query("UPDATE public.user_profiles SET trust_level = 'blocked' WHERE user_id = $1", [USER_C]);

      const makePayload = (
        shaChar: string,
        overrides: Record<string, unknown> = {},
      ) =>
        JSON.stringify({
          schema_version: "community-submission.v1",
          source_manifest_sha256: shaChar.repeat(64),
          artifact_id: "qwen3-8b-q4",
          binding_confidence: "catalog_matched",
          engine: "llama-cpp",
          backend: "metal",
          suite: "zh-core",
          bundle_version: "3.1.0",
          scorer_version: "phase2.v3",
          reasoning_mode: "off",
          speed_metric: "decode_tps",
          speed_tps: 60,
          passed: 90,
          total: 100,
          pass_rate: 0.9,
          peak_mem_bytes: 5_000_000_000,
          peak_gpu_mem_bytes: 6_000_000_000,
          latency_p50_ms: 1000,
          latency_p95_ms: 2000,
          context_size: 8192,
          hardware_label: "Apple M4 Max 64GB",
          hardware_class: "apple-m4-max-64g",
          visibility: "public",
          note: "",
          ...overrides,
        });

      const zhCoreScoresA = {
        instruction: { passed: 8, total: 10, pass_rate: 0.8 },
        extraction: { passed: 6, total: 10, pass_rate: 0.6 },
        qa: { passed: 9, total: 10, pass_rate: 0.9 },
        math: { passed: 7, total: 10, pass_rate: 0.7 },
        classification: { passed: 10, total: 10, pass_rate: 1.0 },
        structured: { passed: 5, total: 10, pass_rate: 0.5 },
        ignored_custom: { passed: 1, total: 10, pass_rate: 0.1 },
      };
      const zhCoreScoresB = {
        instruction: { passed: 10, total: 10, pass_rate: 1.0 },
        extraction: { passed: 8, total: 10, pass_rate: 0.8 },
        qa: { passed: 7, total: 10, pass_rate: 0.7 },
        math: { passed: 9, total: 10, pass_rate: 0.9 },
        classification: { passed: 6, total: 10, pass_rate: 0.6 },
        // structured intentionally omitted on B to test single-value median
      };
      const osScoresB = {
        os_windows: { passed: 6, total: 10, pass_rate: 0.6 },
        os_linux: { passed: 8, total: 10, pass_rate: 0.8 },
        os_macos: { passed: 9, total: 10, pass_rate: 0.9 },
      };

      const ingest = async (userId: string, payloadJson: string): Promise<number> => {
        const res = await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50) AS r", [
          userId,
          payloadJson,
        ]);
        expect(res.rows[0].r.outcome).toBe("created");
        return res.rows[0].r.submission_id as number;
      };

      // Pre-0015 data:
      const idA1 = await ingest(USER_A, makePayload("a", { speed_tps: 60, pass_rate: 0.8, peak_mem_bytes: 4_000_000_000, peak_gpu_mem_bytes: 5_000_000_000, latency_p50_ms: 800, category_scores: zhCoreScoresA }));
      await ingest(USER_B, makePayload("b", { speed_tps: 80, pass_rate: 0.9, peak_mem_bytes: 6_000_000_000, peak_gpu_mem_bytes: 7_000_000_000, latency_p50_ms: 1200, category_scores: zhCoreScoresB }));
      const idBOs = await ingest(USER_B, makePayload("c", { suite: "zh-os-ops", bundle_version: "1.0.0", speed_tps: 55, category_scores: osScoresB }));
      // Excluded rows: pending, unmatched_local, null speed_tps, blocked user, unknown hardware
      await ingest(USER_A, makePayload("d", { speed_tps: 999 })); // stays pending
      const idUnmatched = await ingest(USER_B, makePayload("e", { binding_confidence: "unmatched_local", speed_tps: 999 }));
      const idNullSpeed = await ingest(USER_B, makePayload("f", { speed_tps: null }));
      await ingest(USER_B, makePayload("0", { hardware_class: "unknown", hardware_label: "Apple M4 Max 64GB", speed_tps: 999, pass_rate: 0.1 }));
      await ingest(USER_B, makePayload("9", { hardware_class: "apple-m4-max-64g", hardware_label: "  Unknown Hardware  ", speed_tps: 888, pass_rate: 0.1 }));
      const idCBlocked = await admin.query(
        `INSERT INTO public.benchmark_submissions (
          user_id, artifact_id, binding_confidence, engine, backend, suite, bundle_version, scorer_version,
          reasoning_mode, speed_metric, speed_tps, passed, total, pass_rate, peak_mem_bytes,
          hardware_label, hardware_class, source_manifest_sha256, payload, status, reviewed_at, category_scores
        ) VALUES (
          $1, 'qwen3-8b-q4', 'catalog_matched', 'llama-cpp', 'metal', 'zh-core', '3.1.0', 'phase2.v3',
          'off', 'decode_tps', 120, 100, 100, 1.0, 8000000000,
          'Apple M4 Max 64GB', 'apple-m4-max-64g', $2, '{}'::jsonb, 'approved', now(),
          '{"structured":{"passed":9,"total":10,"pass_rate":0.9}}'::jsonb
        ) RETURNING id`,
        [USER_C, "g".repeat(64)],
      );
      expect(idCBlocked.rows).toHaveLength(1);
      await admin.query(
        "UPDATE public.benchmark_submissions SET status = 'approved', reviewed_at = now() WHERE id = ANY($1::bigint[])",
        [[idA1, idUnmatched, idNullSpeed]],
      );

      // Capture exact pre-0015 view schema (column names + data types) before applying 0015.
      const preCols = await admin.query(`
        SELECT column_name, data_type, ordinal_position
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'public_community_aggregates'
        ORDER BY ordinal_position
      `);

      // 2. Apply migration 0015 on top of existing pre-0015 rows!
      await runMigrations(connectionString, path.resolve("drizzle"));

      // Verify backward-compatible column prefix (exact names, order, and Postgres types)
      // plus additive migration 0016 (`recommended_launch_config`) and 0017 (`agent_id`, `median_agent_metrics`).
      const postCols = await admin.query(`
        SELECT column_name, data_type, ordinal_position
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'public_community_aggregates'
        ORDER BY ordinal_position
      `);
      expect(postCols.rows.slice(0, preCols.rows.length)).toEqual(preCols.rows);
      expect(postCols.rows.slice(preCols.rows.length)).toEqual([
        {
          column_name: "recommended_launch_config",
          data_type: "jsonb",
          ordinal_position: preCols.rows.length + 1,
        },
        {
          column_name: "agent_id",
          data_type: "text",
          ordinal_position: preCols.rows.length + 2,
        },
        {
          column_name: "median_agent_metrics",
          data_type: "jsonb",
          ordinal_position: preCols.rows.length + 3,
        },
      ]);

      // Verify migration 0015 backfilled both buckets accurately with all 6 zh-core + 3 OS categories
      // and excluded unknown-hardware rows.
      const backfilled = await runAs("anon", null, (c) =>
        c.query("SELECT * FROM public.public_community_aggregates ORDER BY suite"),
      );
      expect(backfilled.rows).toHaveLength(2);
      const zhCore0 = backfilled.rows[0];
      expect(zhCore0).toMatchObject({
        suite: "zh-core",
        sample_count: 2,
        contributor_count: 2,
        median_tps: 70,
        p25_tps: 65,
        p75_tps: 75,
        median_peak_mem_bytes: 5_000_000_000,
        median_peak_gpu_mem_bytes: 6_000_000_000,
        median_latency_p50_ms: 1000,
      });
      expect(zhCore0.median_pass_rate).toBeCloseTo(0.85, 6);
      expect(zhCore0.median_category_pass_rates).toEqual({
        instruction: 0.9,
        extraction: 0.7,
        qa: 0.8,
        math: 0.8,
        classification: 0.8,
        structured: 0.5,
      });
      expect(backfilled.rows[1]).toMatchObject({
        suite: "zh-os-ops",
        sample_count: 1,
        contributor_count: 1,
        median_tps: 55,
        median_category_pass_rates: {
          os_windows: 0.6,
          os_linux: 0.8,
          os_macos: 0.9,
        },
      });

      // 3. Trusted user INSERT approved via ingest RPC -> trigger updates cache immediately,
      // including BEFORE INSERT trigger-populated category_scores & peak_gpu_mem_bytes.
      const idB2 = await ingest(
        USER_B,
        makePayload("h", {
          speed_tps: 100,
          pass_rate: 1.0,
          peak_mem_bytes: 8_000_000_000,
          peak_gpu_mem_bytes: 9_000_000_000,
          latency_p50_ms: 1400,
          category_scores: {
            structured: { passed: 9, total: 10, pass_rate: 0.9 },
          },
        }),
      );
      const afterTrustedInsert = await runAs("anon", null, (c) =>
        c.query("SELECT * FROM public.public_community_aggregates WHERE suite = 'zh-core'"),
      );
      expect(afterTrustedInsert.rows[0]).toMatchObject({
        sample_count: 3,
        contributor_count: 2,
        median_tps: 80,
        p25_tps: 70,
        p75_tps: 90,
        median_peak_mem_bytes: 6_000_000_000,
        median_peak_gpu_mem_bytes: 7_000_000_000,
        median_latency_p50_ms: 1200,
      });
      expect(afterTrustedInsert.rows[0].median_category_pass_rates.structured).toBeCloseTo(0.7, 6);

      // 4. Standard user INSERT pending -> cache unchanged; pending -> approved -> cache updates.
      const idAPending = await ingest(USER_A, makePayload("i", { speed_tps: 120, pass_rate: 0.95 }));
      const whilePending = await runAs("anon", null, (c) =>
        c.query("SELECT sample_count FROM public.public_community_aggregates WHERE suite = 'zh-core'"),
      );
      expect(whilePending.rows[0].sample_count).toBe(3);

      await admin.query(
        "UPDATE public.benchmark_submissions SET status = 'approved', reviewed_at = now() WHERE id = $1",
        [idAPending],
      );
      const afterApprove = await runAs("anon", null, (c) =>
        c.query("SELECT sample_count, median_tps FROM public.public_community_aggregates WHERE suite = 'zh-core'"),
      );
      expect(afterApprove.rows[0]).toEqual({ sample_count: 4, median_tps: 90 });

      // 5. Authenticated visibility/note update works with no permission error and leaves cache intact.
      await runAs("authenticated", USER_A, (c) =>
        c.query(
          "UPDATE public.benchmark_submissions SET visibility = 'anonymous', note = 'quiet fan' WHERE id = $1",
          [idAPending],
        ),
      );
      const afterNoteEdit = await runAs("anon", null, (c) =>
        c.query("SELECT sample_count, median_tps FROM public.public_community_aggregates WHERE suite = 'zh-core'"),
      );
      expect(afterNoteEdit.rows[0]).toEqual({ sample_count: 4, median_tps: 90 });

      // 6. Withdraw RPC decrements bucket; delete_withdrawn_submission leaves cache unchanged.
      await runAs("authenticated", USER_A, (c) =>
        c.query("SELECT public.withdraw_submission($1)", [idAPending]),
      );
      const afterWithdraw = await runAs("anon", null, (c) =>
        c.query("SELECT sample_count, median_tps FROM public.public_community_aggregates WHERE suite = 'zh-core'"),
      );
      expect(afterWithdraw.rows[0]).toEqual({ sample_count: 3, median_tps: 80 });

      const deletedWithdrawn = await runAs("authenticated", USER_A, (c) =>
        c.query("SELECT public.delete_withdrawn_submission($1) AS ok", [idAPending]),
      );
      expect(deletedWithdrawn.rows[0].ok).toBe(true);
      const afterDeleteWithdrawn = await runAs("anon", null, (c) =>
        c.query("SELECT sample_count FROM public.public_community_aggregates WHERE suite = 'zh-core'"),
      );
      expect(afterDeleteWithdrawn.rows[0].sample_count).toBe(3);

      // 7. Bucket key mutation moves row across buckets and deletes emptied bucket.
      await admin.query(
        "UPDATE public.benchmark_submissions SET hardware_class = 'apple-m5-max-128g' WHERE id = $1",
        [idB2],
      );
      const afterMove = await runAs("anon", null, (c) =>
        c.query(
          "SELECT hardware_class, sample_count FROM public.public_community_aggregates WHERE suite = 'zh-core' ORDER BY hardware_class",
        ),
      );
      expect(afterMove.rows).toEqual([
        { hardware_class: "apple-m4-max-64g", sample_count: 2 },
        { hardware_class: "apple-m5-max-128g", sample_count: 1 },
      ]);
      await admin.query(
        "UPDATE public.benchmark_submissions SET hardware_class = 'apple-m4-max-64g' WHERE id = $1",
        [idB2],
      );
      const afterMoveBack = await runAs("anon", null, (c) =>
        c.query(
          "SELECT hardware_class, sample_count FROM public.public_community_aggregates WHERE suite = 'zh-core'",
        ),
      );
      expect(afterMoveBack.rows).toEqual([{ hardware_class: "apple-m4-max-64g", sample_count: 3 }]);

      // 7b. Unknown-hardware rows are excluded across INSERT and UPDATE triggers (both hardware_class & hardware_label).
      await ingest(
        USER_B,
        makePayload("7", {
          hardware_class: "unknown",
          hardware_label: "Unknown",
          speed_tps: 500,
        }),
      );
      await ingest(
        USER_B,
        makePayload("8", {
          hardware_class: "apple-m4-max-64g",
          hardware_label: "unknown_hardware",
          speed_tps: 500,
        }),
      );
      const afterUnknownInserts = await runAs("anon", null, (c) =>
        c.query(
          "SELECT hardware_class, sample_count, median_tps FROM public.public_community_aggregates WHERE suite = 'zh-core' ORDER BY hardware_class",
        ),
      );
      expect(afterUnknownInserts.rows).toEqual([
        { hardware_class: "apple-m4-max-64g", sample_count: 3, median_tps: 80 },
      ]);

      // Updating hardware_class to 'unknown' removes the row from aggregates; restoring re-includes it.
      await admin.query(
        "UPDATE public.benchmark_submissions SET hardware_class = 'unknown' WHERE id = $1",
        [idB2],
      );
      const afterMarkClassUnknown = await runAs("anon", null, (c) =>
        c.query(
          "SELECT hardware_class, sample_count, median_tps FROM public.public_community_aggregates WHERE suite = 'zh-core' ORDER BY hardware_class",
        ),
      );
      expect(afterMarkClassUnknown.rows).toEqual([
        { hardware_class: "apple-m4-max-64g", sample_count: 2, median_tps: 70 },
      ]);
      await admin.query(
        "UPDATE public.benchmark_submissions SET hardware_class = 'apple-m4-max-64g' WHERE id = $1",
        [idB2],
      );

      // Updating hardware_label to 'Unknown Hardware' (keeping hardware_class valid) also excludes the row.
      await admin.query(
        "UPDATE public.benchmark_submissions SET hardware_label = 'Unknown Hardware' WHERE id = $1",
        [idB2],
      );
      const afterMarkLabelUnknown = await runAs("anon", null, (c) =>
        c.query(
          "SELECT hardware_class, sample_count, median_tps FROM public.public_community_aggregates WHERE suite = 'zh-core' ORDER BY hardware_class",
        ),
      );
      expect(afterMarkLabelUnknown.rows).toEqual([
        { hardware_class: "apple-m4-max-64g", sample_count: 2, median_tps: 70 },
      ]);
      await admin.query(
        "UPDATE public.benchmark_submissions SET hardware_label = 'Apple M4 Max 64GB' WHERE id = $1",
        [idB2],
      );
      const afterRestoreLabel = await runAs("anon", null, (c) =>
        c.query(
          "SELECT hardware_class, sample_count, median_tps FROM public.public_community_aggregates WHERE suite = 'zh-core' ORDER BY hardware_class",
        ),
      );
      expect(afterRestoreLabel.rows).toEqual([
        { hardware_class: "apple-m4-max-64g", sample_count: 3, median_tps: 80 },
      ]);

      // 8. Direct SQL DELETE of the last approved row in a bucket removes the bucket row completely.
      await admin.query("DELETE FROM public.benchmark_submissions WHERE id = $1", [idBOs]);
      const osAfterDelete = await runAs("anon", null, (c) =>
        c.query("SELECT * FROM public.public_community_aggregates WHERE suite = 'zh-os-ops'"),
      );
      expect(osAfterDelete.rows).toHaveLength(0);

      // 9. User trust_level blocked <-> unblocked automatically syncs all affected buckets.
      await admin.query("UPDATE public.user_profiles SET trust_level = 'standard' WHERE user_id = $1", [USER_C]);
      const afterUnblockC = await runAs("anon", null, (c) =>
        c.query(
          "SELECT sample_count, contributor_count, median_tps, median_category_pass_rates FROM public.public_community_aggregates WHERE suite = 'zh-core'",
        ),
      );
      expect(afterUnblockC.rows[0]).toMatchObject({
        sample_count: 4,
        contributor_count: 3,
        median_tps: 90,
      });
      expect(afterUnblockC.rows[0].median_category_pass_rates.structured).toBeCloseTo(0.9, 6);

      await admin.query("UPDATE public.user_profiles SET trust_level = 'blocked' WHERE user_id = $1", [USER_C]);
      const afterReblockC = await runAs("anon", null, (c) =>
        c.query(
          "SELECT sample_count, contributor_count, median_tps FROM public.public_community_aggregates WHERE suite = 'zh-core'",
        ),
      );
      expect(afterReblockC.rows[0]).toEqual({
        sample_count: 3,
        contributor_count: 2,
        median_tps: 80,
      });

      // Blocking User B leaves only User A in zh-core; unblocking restores User B.
      await admin.query("UPDATE public.user_profiles SET trust_level = 'blocked' WHERE user_id = $1", [USER_B]);
      const afterBlockB = await runAs("anon", null, (c) =>
        c.query(
          "SELECT sample_count, contributor_count, median_tps FROM public.public_community_aggregates WHERE suite = 'zh-core'",
        ),
      );
      expect(afterBlockB.rows[0]).toEqual({
        sample_count: 1,
        contributor_count: 1,
        median_tps: 60,
      });
      await admin.query("UPDATE public.user_profiles SET trust_level = 'trusted' WHERE user_id = $1", [USER_B]);

      // Toggling standard <-> trusted does not disturb aggregates.
      await admin.query("UPDATE public.user_profiles SET trust_level = 'trusted' WHERE user_id = $1", [USER_A]);
      await admin.query("UPDATE public.user_profiles SET trust_level = 'standard' WHERE user_id = $1", [USER_A]);
      const afterTrustToggle = await runAs("anon", null, (c) =>
        c.query(
          "SELECT sample_count, contributor_count FROM public.public_community_aggregates WHERE suite = 'zh-core'",
        ),
      );
      expect(afterTrustToggle.rows[0]).toEqual({ sample_count: 3, contributor_count: 2 });

      // 10. All 9 category keys together & all-null category_scores bucket semantics.
      await ingest(
        USER_B,
        makePayload("1", {
          artifact_id: "all-9-cat-model",
          category_scores: {
            os_windows: { passed: 1, total: 10, pass_rate: 0.1 },
            os_linux: { passed: 2, total: 10, pass_rate: 0.2 },
            os_macos: { passed: 3, total: 10, pass_rate: 0.3 },
            instruction: { passed: 4, total: 10, pass_rate: 0.4 },
            extraction: { passed: 5, total: 10, pass_rate: 0.5 },
            qa: { passed: 6, total: 10, pass_rate: 0.6 },
            math: { passed: 7, total: 10, pass_rate: 0.7 },
            classification: { passed: 8, total: 10, pass_rate: 0.8 },
            structured: { passed: 9, total: 10, pass_rate: 0.9 },
          },
        }),
      );
      await ingest(
        USER_B,
        makePayload("2", {
          artifact_id: "all-9-cat-model",
          category_scores: {
            os_windows: { passed: 3, total: 10, pass_rate: 0.3 },
            os_linux: { passed: 4, total: 10, pass_rate: 0.4 },
            os_macos: { passed: 5, total: 10, pass_rate: 0.5 },
            instruction: { passed: 6, total: 10, pass_rate: 0.6 },
            extraction: { passed: 7, total: 10, pass_rate: 0.7 },
            qa: { passed: 8, total: 10, pass_rate: 0.8 },
            math: { passed: 9, total: 10, pass_rate: 0.9 },
            classification: { passed: 10, total: 10, pass_rate: 1.0 },
            structured: { passed: 7, total: 10, pass_rate: 0.7 },
          },
        }),
      );
      const all9 = await runAs("anon", null, (c) =>
        c.query(
          "SELECT median_category_pass_rates FROM public.public_community_aggregates WHERE artifact_id = 'all-9-cat-model'",
        ),
      );
      const rates9 = all9.rows[0].median_category_pass_rates as Record<string, number>;
      expect(Object.keys(rates9).sort()).toEqual([
        "classification",
        "extraction",
        "instruction",
        "math",
        "os_linux",
        "os_macos",
        "os_windows",
        "qa",
        "structured",
      ]);
      expect(rates9.os_windows).toBeCloseTo(0.2, 6);
      expect(rates9.os_linux).toBeCloseTo(0.3, 6);
      expect(rates9.os_macos).toBeCloseTo(0.4, 6);
      expect(rates9.instruction).toBeCloseTo(0.5, 6);
      expect(rates9.extraction).toBeCloseTo(0.6, 6);
      expect(rates9.qa).toBeCloseTo(0.7, 6);
      expect(rates9.math).toBeCloseTo(0.8, 6);
      expect(rates9.classification).toBeCloseTo(0.9, 6);
      expect(rates9.structured).toBeCloseTo(0.8, 6);

      await ingest(USER_B, makePayload("3", { artifact_id: "null-cat-model" }));
      const nullCat = await runAs("anon", null, (c) =>
        c.query(
          "SELECT median_category_pass_rates FROM public.public_community_aggregates WHERE artifact_id = 'null-cat-model'",
        ),
      );
      expect(nullCat.rows[0].median_category_pass_rates).toBeNull();

      // 11. Concurrent READ COMMITTED writers from two different users to the same bucket must not lose updates.
      await admin.query("UPDATE public.user_profiles SET trust_level = 'trusted' WHERE user_id = $1", [USER_A]);
      const tx1 = new Client({ connectionString });
      const tx2 = new Client({ connectionString });
      await tx1.connect();
      await tx2.connect();
      try {
        await tx1.query("BEGIN");
        await tx1.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
          USER_A,
          makePayload("4", { artifact_id: "concurrent-bucket", speed_tps: 40 }),
        ]);

        await tx2.query("BEGIN");
        const tx2Insert = tx2.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50)", [
          USER_B,
          makePayload("5", { artifact_id: "concurrent-bucket", speed_tps: 80 }),
        ]);
        // Give tx2 a moment to hit the bucket advisory lock before tx1 commits.
        await new Promise((resolve) => setTimeout(resolve, 60));
        await tx1.query("COMMIT");
        await tx2Insert;
        await tx2.query("COMMIT");
      } finally {
        await tx1.end().catch(() => {});
        await tx2.end().catch(() => {});
      }
      const concurrentAgg = await runAs("anon", null, (c) =>
        c.query(
          "SELECT sample_count, contributor_count, median_tps FROM public.public_community_aggregates WHERE artifact_id = 'concurrent-bucket'",
        ),
      );
      expect(concurrentAgg.rows[0]).toEqual({ sample_count: 2, contributor_count: 2, median_tps: 60 });

      // 12. Deleting auth.users cascades to benchmark_submissions and updates aggregates via trigger.
      await admin.query("DELETE FROM auth.users WHERE id = $1", [USER_A]);
      const afterCascadeDelete = await runAs("anon", null, (c) =>
        c.query(
          "SELECT sample_count, contributor_count, median_tps FROM public.public_community_aggregates WHERE artifact_id = 'qwen3-8b-q4'",
        ),
      );
      expect(afterCascadeDelete.rows[0]).toEqual({
        sample_count: 2,
        contributor_count: 1,
        median_tps: 90,
      });

      // 13. Full refresh idempotency & exact parity with incremental trigger state and live SQL reference.
      const orderByKey =
        "ORDER BY artifact_id, hardware_class, engine, backend, suite, bundle_version, scorer_version, reasoning_mode, speed_metric";
      const incrementalSnapshot = await runAs("anon", null, (c) =>
        c.query(`SELECT * FROM public.public_community_aggregates ${orderByKey}`),
      );
      const liveReference = await admin.query(`
        SELECT
          s.artifact_id,
          s.hardware_class,
          s.engine,
          s.backend,
          s.suite,
          s.bundle_version,
          s.scorer_version,
          s.reasoning_mode,
          s.speed_metric,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY s.speed_tps) AS median_tps,
          percentile_cont(0.25) WITHIN GROUP (ORDER BY s.speed_tps) AS p25_tps,
          percentile_cont(0.75) WITHIN GROUP (ORDER BY s.speed_tps) AS p75_tps,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY s.pass_rate) FILTER (WHERE s.pass_rate IS NOT NULL) AS median_pass_rate,
          count(*)::int AS sample_count,
          count(DISTINCT s.user_id)::int AS contributor_count,
          max(COALESCE(s.reviewed_at, s.created_at)) AS updated_at,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY s.peak_mem_bytes) FILTER (WHERE s.peak_mem_bytes IS NOT NULL) AS median_peak_mem_bytes,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY s.peak_gpu_mem_bytes) FILTER (WHERE s.peak_gpu_mem_bytes IS NOT NULL) AS median_peak_gpu_mem_bytes,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY s.latency_p50_ms) FILTER (WHERE s.latency_p50_ms IS NOT NULL) AS median_latency_p50_ms,
          NULLIF(
            jsonb_strip_nulls(
              jsonb_build_object(
                'os_windows', percentile_cont(0.5) WITHIN GROUP (ORDER BY (s.category_scores->'os_windows'->>'pass_rate')::double precision) FILTER (WHERE jsonb_typeof(s.category_scores->'os_windows'->'pass_rate') = 'number'),
                'os_linux', percentile_cont(0.5) WITHIN GROUP (ORDER BY (s.category_scores->'os_linux'->>'pass_rate')::double precision) FILTER (WHERE jsonb_typeof(s.category_scores->'os_linux'->'pass_rate') = 'number'),
                'os_macos', percentile_cont(0.5) WITHIN GROUP (ORDER BY (s.category_scores->'os_macos'->>'pass_rate')::double precision) FILTER (WHERE jsonb_typeof(s.category_scores->'os_macos'->'pass_rate') = 'number'),
                'instruction', percentile_cont(0.5) WITHIN GROUP (ORDER BY (s.category_scores->'instruction'->>'pass_rate')::double precision) FILTER (WHERE jsonb_typeof(s.category_scores->'instruction'->'pass_rate') = 'number'),
                'extraction', percentile_cont(0.5) WITHIN GROUP (ORDER BY (s.category_scores->'extraction'->>'pass_rate')::double precision) FILTER (WHERE jsonb_typeof(s.category_scores->'extraction'->'pass_rate') = 'number'),
                'qa', percentile_cont(0.5) WITHIN GROUP (ORDER BY (s.category_scores->'qa'->>'pass_rate')::double precision) FILTER (WHERE jsonb_typeof(s.category_scores->'qa'->'pass_rate') = 'number'),
                'math', percentile_cont(0.5) WITHIN GROUP (ORDER BY (s.category_scores->'math'->>'pass_rate')::double precision) FILTER (WHERE jsonb_typeof(s.category_scores->'math'->'pass_rate') = 'number'),
                'classification', percentile_cont(0.5) WITHIN GROUP (ORDER BY (s.category_scores->'classification'->>'pass_rate')::double precision) FILTER (WHERE jsonb_typeof(s.category_scores->'classification'->'pass_rate') = 'number'),
                'structured', percentile_cont(0.5) WITHIN GROUP (ORDER BY (s.category_scores->'structured'->>'pass_rate')::double precision) FILTER (WHERE jsonb_typeof(s.category_scores->'structured'->'pass_rate') = 'number')
              )
            ),
            '{}'::jsonb
          ) AS median_category_pass_rates,
          (
            SELECT best.launch_config
            FROM public.benchmark_submissions best
            JOIN public.user_profiles bp ON bp.user_id = best.user_id
            WHERE best.status = 'approved'
              AND best.binding_confidence = 'catalog_matched'
              AND bp.trust_level <> 'blocked'
              AND best.speed_tps IS NOT NULL
              AND lower(btrim(best.hardware_class)) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
              AND lower(btrim(best.hardware_label)) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
              AND best.launch_config IS NOT NULL
              AND best.artifact_id = s.artifact_id
              AND best.hardware_class = s.hardware_class
              AND best.engine = s.engine
              AND best.backend = s.backend
              AND best.suite = s.suite
              AND best.bundle_version = s.bundle_version
              AND best.scorer_version = s.scorer_version
              AND best.reasoning_mode = s.reasoning_mode
              AND best.speed_metric = s.speed_metric
              AND COALESCE(best.agent_id, '') = s.agent_id
            ORDER BY
              best.pass_rate DESC NULLS LAST,
              best.speed_tps DESC NULLS LAST,
              COALESCE(best.reviewed_at, best.created_at) DESC,
              best.id DESC
            LIMIT 1
          ) AS recommended_launch_config,
          s.agent_id,
          NULL::jsonb AS median_agent_metrics
        FROM (
          SELECT sub.*, COALESCE(sub.agent_id, '') AS norm_agent_id
          FROM public.benchmark_submissions sub
        ) raw_s
        CROSS JOIN LATERAL (SELECT raw_s.norm_agent_id AS agent_id) ag
        JOIN public.benchmark_submissions bs ON bs.id = raw_s.id
        JOIN public.user_profiles p ON p.user_id = bs.user_id
        CROSS JOIN LATERAL (
          SELECT
            bs.artifact_id, bs.hardware_class, bs.engine, bs.backend, bs.suite,
            bs.bundle_version, bs.scorer_version, bs.reasoning_mode, bs.speed_metric,
            ag.agent_id, bs.speed_tps, bs.pass_rate, bs.user_id, bs.reviewed_at,
            bs.created_at, bs.peak_mem_bytes, bs.peak_gpu_mem_bytes, bs.latency_p50_ms,
            bs.category_scores
        ) s
        WHERE bs.status = 'approved'
          AND bs.binding_confidence = 'catalog_matched'
          AND p.trust_level <> 'blocked'
          AND bs.speed_tps IS NOT NULL
          AND lower(btrim(bs.hardware_class)) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
          AND lower(btrim(bs.hardware_label)) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
        GROUP BY
          s.artifact_id, s.hardware_class, s.engine, s.backend,
          s.suite, s.bundle_version, s.scorer_version, s.reasoning_mode, s.speed_metric,
          s.agent_id
        ${orderByKey}
      `);
      expect(incrementalSnapshot.rows).toEqual(liveReference.rows);

      await runAs("service_role", null, (c) => c.query("SELECT public.refresh_community_aggregates()"));
      const afterFirstRefresh = await runAs("anon", null, (c) =>
        c.query(`SELECT * FROM public.public_community_aggregates ${orderByKey}`),
      );
      await runAs("service_role", null, (c) => c.query("SELECT public.refresh_community_aggregates()"));
      const afterSecondRefresh = await runAs("anon", null, (c) =>
        c.query(`SELECT * FROM public.public_community_aggregates ${orderByKey}`),
      );
      expect(afterFirstRefresh.rows).toEqual(incrementalSnapshot.rows);
      expect(afterSecondRefresh.rows).toEqual(incrementalSnapshot.rows);

      // 14. RLS & function grant enforcement.
      for (const role of ["anon", "authenticated"] as const) {
        const uid = role === "authenticated" ? USER_B : null;
        await expect(
          runAs(role, uid, (c) => c.query("SELECT * FROM public.community_aggregates_cache")),
        ).rejects.toThrow(/permission denied/);
        await expect(
          runAs(role, uid, (c) => c.query("SELECT public.refresh_community_aggregates()")),
        ).rejects.toThrow(/permission denied/);
        await expect(
          runAs(role, uid, (c) =>
            c.query(
              "SELECT public.refresh_community_aggregate_bucket('a','b','c','d','e','f','g','off','decode_tps')",
            ),
          ),
        ).rejects.toThrow(/permission denied/);
        await expect(
          runAs(role, uid, (c) => c.query("SELECT public.extract_category_pass_rate('{}'::jsonb, 'qa')")),
        ).rejects.toThrow(/permission denied/);
        await expect(
          runAs(role, uid, (c) =>
            c.query("SELECT public.community_aggregate_bucket_lock_key('a','b','c','d','e','f','g','off','decode_tps')"),
          ),
        ).rejects.toThrow(/permission denied/);
      }

      // 15. Verify partial indexes exist and PostgreSQL selects them without extra Sort / full scans.
      const idxRes = await admin.query(`
        SELECT indexname
        FROM pg_indexes
        WHERE schemaname = 'public'
          AND tablename IN ('benchmark_submissions', 'community_aggregates_cache')
      `);
      const indexNames = idxRes.rows.map((r) => r.indexname as string);
      expect(indexNames).toEqual(
        expect.arrayContaining([
          "community_aggregates_cache_pkey",
          "community_aggregates_cache_order_idx",
          "benchmark_submissions_public_verified_idx",
          "benchmark_submissions_pelican_verified_idx",
          "benchmark_submissions_agg_bucket_idx",
        ]),
      );

      // Add a pelican row so pelican view also has data to analyze.
      await ingest(
        USER_B,
        makePayload("6", {
          suite: "zh-svg-pelican",
          bundle_version: "1.0.0",
          passed: null,
          total: null,
          pass_rate: null,
          svg_outputs: [{ case_id: "svg-pelican-01", svg: "<svg viewBox='0 0 10 10'/>" }],
        }),
      );
      await admin.query("ANALYZE public.benchmark_submissions; ANALYZE public.community_aggregates_cache;");

      const explainNodes = async (
        sqlText: string,
        params: unknown[] = [],
        extraSettings: string[] = [],
      ): Promise<PlanNode[]> => {
        await admin.query("BEGIN");
        try {
          await admin.query("SET LOCAL enable_seqscan = off");
          for (const setting of extraSettings) {
            await admin.query(setting);
          }
          const res = await admin.query(`EXPLAIN (FORMAT JSON) ${sqlText}`, params);
          await admin.query("COMMIT");
          const planRoot = (res.rows[0]["QUERY PLAN"] as Array<{ Plan: PlanNode }>)[0].Plan;
          return collectPlanNodes(planRoot);
        } catch (err) {
          await admin.query("ROLLBACK");
          throw err;
        }
      };

      const aggLeaderboardNodes = await explainNodes(`
        SELECT *
        FROM public.public_community_aggregates
        WHERE suite <> 'zh-svg-pelican'
        ORDER BY sample_count DESC, artifact_id, hardware_class, engine, backend, suite, bundle_version, reasoning_mode, speed_metric
        LIMIT 50
      `);
      expect(aggLeaderboardNodes.some((n) => n["Index Name"] === "community_aggregates_cache_order_idx")).toBe(true);
      expect(aggLeaderboardNodes.some((n) => n["Node Type"] === "Sort")).toBe(false);
      expect(aggLeaderboardNodes.some((n) => n["Relation Name"] === "benchmark_submissions")).toBe(false);

      const aggSimpleOrderNodes = await explainNodes(`
        SELECT * FROM public.public_community_aggregates ORDER BY sample_count DESC LIMIT 500
      `);
      expect(aggSimpleOrderNodes.some((n) => n["Index Name"] === "community_aggregates_cache_order_idx")).toBe(true);
      expect(aggSimpleOrderNodes.some((n) => n["Node Type"] === "Sort")).toBe(false);

      // On a tiny 9-row test table with LIMIT > rows, Postgres may pick Bitmap Index Scan + in-memory
      // Sort over Index Scan; testing top-N pagination (LIMIT 2) verifies the index order eliminates Sort.
      const directVerifiedNodes = await explainNodes(`
        SELECT id, COALESCE(reviewed_at, created_at) AS verified_at
        FROM public.benchmark_submissions
        WHERE status = 'approved' AND suite <> 'zh-svg-pelican'
        ORDER BY COALESCE(reviewed_at, created_at) DESC, id DESC
        LIMIT 2
      `);
      expect(directVerifiedNodes.some((n) => n["Index Name"] === "benchmark_submissions_public_verified_idx")).toBe(true);
      expect(directVerifiedNodes.some((n) => n["Node Type"] === "Sort")).toBe(false);

      // With only 2 user_profiles rows in the test DB, Postgres may prefer Hash Join + Sort over
      // Nested Loop; disabling hash/merge joins verifies the view's verified_at/id ordering matches
      // the partial expression index directly without any Sort node.
      const pubSubsNodes = await explainNodes(
        `
        SELECT id, verified_at
        FROM public.public_benchmark_submissions
        WHERE suite <> 'zh-svg-pelican'
        ORDER BY verified_at DESC, id DESC
        LIMIT 2
      `,
        [],
        ["SET LOCAL enable_hashjoin = off", "SET LOCAL enable_mergejoin = off"],
      );
      expect(pubSubsNodes.some((n) => n["Index Name"] === "benchmark_submissions_public_verified_idx")).toBe(true);
      expect(pubSubsNodes.some((n) => n["Node Type"] === "Sort")).toBe(false);

      const pelicanNodes = await explainNodes(`
        SELECT submission_id, case_id
        FROM public.public_benchmark_svgs
        ORDER BY verified_at DESC, submission_id DESC, case_id ASC
        LIMIT 24
      `);
      expect(pelicanNodes.some((n) => n["Index Name"] === "benchmark_submissions_pelican_verified_idx")).toBe(true);

      const bucketQueryNodes = await explainNodes(
        `
        SELECT count(*)
        FROM public.benchmark_submissions s
        JOIN public.user_profiles p ON p.user_id = s.user_id
        WHERE s.status = 'approved'
          AND s.binding_confidence = 'catalog_matched'
          AND p.trust_level <> 'blocked'
          AND s.speed_tps IS NOT NULL
          AND lower(btrim(s.hardware_class)) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
          AND lower(btrim(s.hardware_label)) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
          AND s.artifact_id = $1
          AND s.hardware_class = $2
          AND s.engine = $3
          AND s.backend = $4
          AND s.suite = $5
          AND s.bundle_version = $6
          AND s.scorer_version = $7
          AND s.reasoning_mode = $8
          AND s.speed_metric = $9
        `,
        [
          "qwen3-8b-q4",
          "apple-m4-max-64g",
          "llama-cpp",
          "metal",
          "zh-core",
          "3.1.0",
          "phase2.v3",
          "off",
          "decode_tps",
        ],
      );
      expect(bucketQueryNodes.some((n) => n["Index Name"] === "benchmark_submissions_agg_bucket_idx")).toBe(true);
    } finally {
      await admin.end().catch(() => {});
      await pg.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
      fs.rmSync(pre0015Dir, { recursive: true, force: true });
    }
  }, 60_000);

  it("serializes concurrent submission approval and user blocking across both transaction orders and 20 auto-commit races with zero drift", async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "website-agg-race-"));
    const port = 54540;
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
    const connA = new Client({ connectionString });
    const connB = new Client({ connectionString });
    await admin.connect();
    await connA.connect();
    await connB.connect();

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

      await admin.query("INSERT INTO auth.users (id) VALUES ($1)", [USER_A]);
      await admin.query(
        `INSERT INTO auth.identities (user_id, provider, provider_id, identity_data)
         VALUES ($1, 'github', 'gh-race-a', '{"user_name":"race_alice","name":"Race Alice","avatar_url":"https://a/1.png"}'::jsonb)`,
        [USER_A],
      );
      await runAs("authenticated", USER_A, (c) => c.query("SELECT * FROM public.ensure_my_profile()"));

      const makePayload = (shaChar: string, artifactId: string) =>
        JSON.stringify({
          schema_version: "community-submission.v1",
          source_manifest_sha256: shaChar.repeat(64),
          artifact_id: artifactId,
          binding_confidence: "catalog_matched",
          engine: "llama-cpp",
          backend: "metal",
          suite: "zh-core",
          bundle_version: "3.1.0",
          scorer_version: "phase2.v3",
          reasoning_mode: "off",
          speed_metric: "decode_tps",
          speed_tps: 72,
          passed: 90,
          total: 100,
          pass_rate: 0.9,
          peak_mem_bytes: 5_000_000_000,
          hardware_label: "Apple M4 Max 64GB",
          hardware_class: "apple-m4-max-64g",
          visibility: "public",
          note: "",
        });

      const ingest = async (shaChar: string, artifactId: string): Promise<number> => {
        const res = await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 50) AS r", [
          USER_A,
          makePayload(shaChar, artifactId),
        ]);
        expect(res.rows[0].r.outcome).toBe("created");
        return res.rows[0].r.submission_id as number;
      };

      const readPublicCounts = async () =>
        runAs("anon", null, async (c) => {
          const visibleRes = await c.query("SELECT count(*)::int AS visible FROM public.public_benchmark_submissions");
          const cachedRes = await c.query(
            "SELECT COALESCE(sum(sample_count), 0)::int AS cached FROM public.public_community_aggregates",
          );
          return {
            visible: visibleRes.rows[0].visible as number,
            cached: cachedRes.rows[0].cached as number,
          };
        });

      const approveSql =
        "UPDATE public.benchmark_submissions SET status = 'approved', reject_reason = NULL, reviewed_at = now(), updated_at = now() WHERE id = $1 AND status IN ('pending', 'rejected')";
      const blockSql =
        "UPDATE public.user_profiles SET trust_level = 'blocked', updated_at = now() WHERE user_id = $1";

      const targetId = await ingest("a", "race-target-model");

      // 1. Deterministic interleaving (Approve runs first, Block runs concurrently before Approve commits).
      await connA.query("BEGIN");
      const approve1 = await connA.query(approveSql, [targetId]);
      expect(approve1.rowCount).toBe(1);

      await connB.query("BEGIN");
      let block1Settled = false;
      const block1Promise = connB.query(blockSql, [USER_A]).then((res) => {
        block1Settled = true;
        return res;
      });
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(block1Settled).toBe(false);

      await connA.query("COMMIT");
      const block1 = await block1Promise;
      expect(block1.rowCount).toBe(1);
      await connB.query("COMMIT");

      expect(await readPublicCounts()).toEqual({ visible: 0, cached: 0 });
      await runAs("service_role", null, (c) => c.query("SELECT public.refresh_community_aggregates()"));
      expect(await readPublicCounts()).toEqual({ visible: 0, cached: 0 });

      // 2. Deterministic reverse interleaving (Block runs first, Approve runs concurrently before Block commits).
      await admin.query("UPDATE public.benchmark_submissions SET status = 'pending', reviewed_at = NULL WHERE id = $1", [
        targetId,
      ]);
      await admin.query("UPDATE public.user_profiles SET trust_level = 'standard' WHERE user_id = $1", [USER_A]);

      await connB.query("BEGIN");
      const block2 = await connB.query(blockSql, [USER_A]);
      expect(block2.rowCount).toBe(1);

      await connA.query("BEGIN");
      let approve2Settled = false;
      const approve2Promise = connA.query(approveSql, [targetId]).then((res) => {
        approve2Settled = true;
        return res;
      });
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(approve2Settled).toBe(false);

      await connB.query("COMMIT");
      const approve2 = await approve2Promise;
      expect(approve2.rowCount).toBe(1);
      await connA.query("COMMIT");

      expect(await readPublicCounts()).toEqual({ visible: 0, cached: 0 });
      await runAs("service_role", null, (c) => c.query("SELECT public.refresh_community_aggregates()"));
      expect(await readPublicCounts()).toEqual({ visible: 0, cached: 0 });

      // 3. 20 consecutive auto-commit concurrent races when the user already has another approved bucket.
      await admin.query("UPDATE public.user_profiles SET trust_level = 'standard' WHERE user_id = $1", [USER_A]);
      const otherId = await ingest("b", "race-other-model");
      await admin.query(approveSql, [otherId]);

      let drift = 0;
      for (let i = 0; i < 20; i += 1) {
        await admin.query(
          "UPDATE public.benchmark_submissions SET status = 'rejected', reject_reason = 'reset' WHERE id = $1",
          [targetId],
        );
        await admin.query("UPDATE public.user_profiles SET trust_level = 'standard' WHERE user_id = $1", [USER_A]);

        const [approveRes, blockRes] = await Promise.all([
          connA.query(approveSql, [targetId]),
          connB.query(blockSql, [USER_A]),
        ]);
        expect(approveRes.rowCount).toBe(1);
        expect(blockRes.rowCount).toBe(1);

        const actual = await readPublicCounts();
        if (actual.visible !== 0 || actual.cached !== 0) {
          drift += 1;
        }
      }

      expect(drift).toBe(0);
      await runAs("service_role", null, (c) => c.query("SELECT public.refresh_community_aggregates()"));
      expect(await readPublicCounts()).toEqual({ visible: 0, cached: 0 });
    } finally {
      await connA.end().catch(() => {});
      await connB.end().catch(() => {});
      await admin.end().catch(() => {});
      await pg.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  }, 60_000);
});

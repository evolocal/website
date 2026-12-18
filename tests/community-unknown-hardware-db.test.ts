import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { Client } from "pg";
import { describe, expect, it } from "vitest";

import { runMigrations } from "@/db/migrate";

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";

async function withEmbeddedPg(
  prefix: string,
  port: number,
  fn: (admin: Client, connectionString: string) => Promise<void>,
): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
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
    await fn(admin, connectionString);
  } finally {
    await admin.end().catch(() => {});
    await pg.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

describe("0013_exclude_unknown_hardware_aggregates migration & view behavior", () => {
  it("preserves unknown-hardware runs in public_benchmark_submissions while excluding them from public_community_aggregates", async () => {
    await withEmbeddedPg("website-unknown-hw-rls-", 54536, async (admin, connectionString) => {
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

      await admin.query(
        `INSERT INTO auth.users (id, raw_user_meta_data) VALUES ($1, '{}'::jsonb), ($2, '{}'::jsonb)`,
        [USER_A, USER_B],
      );
      await admin.query(
        `INSERT INTO auth.identities (user_id, provider, provider_id, identity_data)
         VALUES
           ($1, 'github', 'gh-2001', '{"user_name":"alice","name":"Alice","avatar_url":"https://a/a.png"}'::jsonb),
           ($2, 'github', 'gh-2002', '{"user_name":"bob","name":"Bob","avatar_url":"https://a/b.png"}'::jsonb)`,
        [USER_A, USER_B],
      );
      await runAs("authenticated", USER_A, (c) => c.query("SELECT * FROM public.ensure_my_profile()"));
      await runAs("authenticated", USER_B, (c) => c.query("SELECT * FROM public.ensure_my_profile()"));

      const makeSubmission = (overrides: {
        sha: string;
        hardware_label: string;
        hardware_class: string;
        speed_tps: number;
        pass_rate: number;
      }) =>
        JSON.stringify({
          schema_version: "community-submission.v1",
          source_manifest_sha256: overrides.sha,
          artifact_id: "model-qwen3-8b-q4km",
          binding_confidence: "catalog_matched",
          engine: "llama-cpp",
          backend: "metal",
          suite: "zh-core",
          bundle_version: "3.1.0",
          scorer_version: "phase2.v3",
          reasoning_mode: "off",
          speed_metric: "decode_tps",
          speed_tps: overrides.speed_tps,
          passed: Math.round(overrides.pass_rate * 100),
          total: 100,
          pass_rate: overrides.pass_rate,
          peak_mem_bytes: 8_000_000_000,
          hardware_label: overrides.hardware_label,
          hardware_class: overrides.hardware_class,
          visibility: "public",
        });

      const fixtures: Array<{
        user: string;
        sha: string;
        hardware_label: string;
        hardware_class: string;
        speed_tps: number;
        pass_rate: number;
      }> = [
        // Real hardware records (should aggregate to median_tps = 70, median_pass_rate = 0.85)
        {
          user: USER_A,
          sha: "1".repeat(64),
          hardware_label: "Apple M4 Max 64GB",
          hardware_class: "apple-m4-max-64g",
          speed_tps: 60,
          pass_rate: 0.8,
        },
        {
          user: USER_B,
          sha: "2".repeat(64),
          hardware_label: "Apple M4 Max 64GB",
          hardware_class: "apple-m4-max-64g",
          speed_tps: 80,
          pass_rate: 0.9,
        },
        // Unknown hardware variants (must stay in public_benchmark_submissions, excluded from aggregates)
        {
          user: USER_A,
          sha: "3".repeat(64),
          hardware_label: "Unknown Hardware",
          hardware_class: "unknown-hardware",
          speed_tps: 999,
          pass_rate: 0.1,
        },
        {
          user: USER_B,
          sha: "4".repeat(64),
          hardware_label: "  UNKNOWN  ",
          hardware_class: "  Unknown  ",
          speed_tps: 10,
          pass_rate: 0.2,
        },
        {
          user: USER_A,
          sha: "5".repeat(64),
          hardware_label: "Apple M4 Max 64GB",
          hardware_class: "unknown-hardware",
          speed_tps: 888,
          pass_rate: 0.3,
        },
        {
          user: USER_B,
          sha: "6".repeat(64),
          hardware_label: "Unknown Hardware",
          hardware_class: "apple-m4-max-64g",
          speed_tps: 500,
          pass_rate: 0.4,
        },
      ];

      const ids: number[] = [];
      for (const fixture of fixtures) {
        const res = await admin.query(
          "SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20) AS r",
          [fixture.user, makeSubmission(fixture)],
        );
        expect(res.rows[0].r.outcome).toBe("created");
        ids.push(res.rows[0].r.submission_id as number);
      }

      await admin.query(
        "UPDATE public.benchmark_submissions SET status = 'approved', reviewed_at = now() WHERE id = ANY($1::bigint[])",
        [ids],
      );

      // 1. All 6 approved records remain visible in public_benchmark_submissions (history preserved)
      const anonSubs = await runAs("anon", null, (c) =>
        c.query(
          "SELECT id::int, hardware_label, hardware_class FROM public.public_benchmark_submissions ORDER BY id",
        ),
      );
      expect(anonSubs.rows).toHaveLength(6);
      expect(anonSubs.rows.map((r) => r.hardware_class)).toEqual([
        "apple-m4-max-64g",
        "apple-m4-max-64g",
        "unknown-hardware",
        "  Unknown  ",
        "unknown-hardware",
        "apple-m4-max-64g",
      ]);

      // 2 & 3. public_community_aggregates excludes every unknown hardware row and preserves real medians
      for (const role of ["anon", "authenticated"] as const) {
        const agg = await runAs(role, role === "authenticated" ? USER_A : null, (c) =>
          c.query(
            "SELECT hardware_class, sample_count, contributor_count, median_tps, median_pass_rate FROM public.public_community_aggregates",
          ),
        );
        expect(agg.rows).toHaveLength(1);
        expect(agg.rows[0].hardware_class).toBe("apple-m4-max-64g");
        expect(agg.rows[0].sample_count).toBe(2);
        expect(agg.rows[0].contributor_count).toBe(2);
        expect(agg.rows[0].median_tps).toBeCloseTo(70, 6);
        expect(agg.rows[0].median_pass_rate).toBeCloseTo(0.85, 6);
      }

      // Base table access control remains intact for anon
      await expect(
        runAs("anon", null, (c) => c.query("SELECT * FROM public.benchmark_submissions")),
      ).rejects.toThrow(/permission denied/);
    });
  }, 60_000);

  it("migrates cleanly on plain local embedded Postgres without Supabase roles or auth schema", async () => {
    await withEmbeddedPg("website-unknown-hw-plain-", 54537, async (client, connectionString) => {
      await runMigrations(connectionString, path.resolve("drizzle"));

      await client.query(
        `INSERT INTO public.user_profiles (user_id, github_id, github_login, display_name)
         VALUES ($1, 'gh-plain-1', 'plainuser', 'Plain User')`,
        [USER_A],
      );
      await client.query(
        `INSERT INTO public.benchmark_submissions (
           user_id, artifact_id, binding_confidence, engine, backend, suite,
           bundle_version, scorer_version, reasoning_mode, speed_metric,
           speed_tps, passed, total, pass_rate, hardware_label, hardware_class,
           source_manifest_sha256, payload, status, reviewed_at
         ) VALUES
           ($1, 'model-x', 'catalog_matched', 'llama-cpp', 'cpu', 'zh-core', '3.1.0', 'phase2.v3', 'off', 'decode_tps', 99, 90, 100, 0.9, 'Unknown Hardware', 'unknown-hardware', $2, '{}'::jsonb, 'approved', now()),
           ($1, 'model-x', 'catalog_matched', 'llama-cpp', 'cpu', 'zh-core', '3.1.0', 'phase2.v3', 'off', 'decode_tps', 42, 85, 100, 0.85, 'AMD Ryzen 9 7950X', 'amd-ryzen-9-7950x', $3, '{}'::jsonb, 'approved', now())`,
        [USER_A, "a".repeat(64), "b".repeat(64)],
      );

      const subs = await client.query("SELECT count(*)::int AS c FROM public.public_benchmark_submissions");
      expect(subs.rows[0].c).toBe(2);

      const agg = await client.query(
        "SELECT hardware_class, median_tps FROM public.public_community_aggregates",
      );
      expect(agg.rows).toEqual([{ hardware_class: "amd-ryzen-9-7950x", median_tps: 42 }]);
    });
  }, 60_000);
});

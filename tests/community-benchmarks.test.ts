import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { Client } from "pg";
import { describe, expect, it } from "vitest";

import { runMigrations } from "@/db/migrate";
import { communitySubmissionInputSchema } from "@/modules/community/contracts";
import { parseCommunitySubmission } from "../supabase/functions/inferyard-submit/validate";

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";
const USER_A_REJOIN = "33333333-3333-3333-3333-333333333333";

describe("community submission schema & edge validator parity", () => {
  const validPayload = {
    schema_version: "community-submission.v1" as const,
    source_manifest_sha256: "a".repeat(64),
    artifact_id: "model-qwen3-8b-q4",
    engine: "llama-cpp",
    backend: "metal",
    suite: "zh-core",
    bundle_version: "3.1.0",
    scorer_version: "phase2.v3",
    reasoning_mode: "off" as const,
    speed_metric: "decode_tps" as const,
    speed_tps: 62.5,
    passed: 110,
    total: 120,
    pass_rate: 0.9167,
    peak_mem_bytes: 6_200_000_000,
    hardware_label: "Apple M4 Max 64GB",
    hardware_class: "apple-m4-max-64g",
  };

  it("accepts a valid payload identically in Zod and Edge parser", () => {
    const zodOut = communitySubmissionInputSchema.parse(validPayload);
    const edgeOut = parseCommunitySubmission(validPayload);
    expect(edgeOut).toEqual(zodOut);

    const withMetrics = {
      ...validPayload,
      peak_gpu_mem_bytes: 9_000_000_000,
      decode_tps: 62.5,
      output_tps: 55.1,
      latency_p50_ms: 1800,
      latency_p95_ms: 3200.5,
      context_size: 8192,
    };
    expect(parseCommunitySubmission(withMetrics)).toEqual(communitySubmissionInputSchema.parse(withMetrics));
    expect(parseCommunitySubmission(validPayload)).toMatchObject({ peak_gpu_mem_bytes: null, context_size: null });

    const padded = { ...validPayload, scorer_version: " phase2.v3 " };
    expect(parseCommunitySubmission(padded)).toEqual(communitySubmissionInputSchema.parse(padded));

    const withModel = {
      ...validPayload,
      model_title: " Qwen4-35B-A3B Balanced ",
      model_quantization: "IQ3_XXS",
      model_publisher: "Qwen",
    };
    expect(parseCommunitySubmission(withModel)).toEqual(communitySubmissionInputSchema.parse(withModel));
    expect(parseCommunitySubmission(withModel)).toMatchObject({ model_title: "Qwen4-35B-A3B Balanced" });
  });

  it("rejects overlong sha256, overlong artifact_id, missing nullable metrics, and invalid mode in both", () => {
    const invalidCases: Record<string, unknown>[] = [
      { ...validPayload, source_manifest_sha256: "a".repeat(65) },
      { ...validPayload, artifact_id: "x".repeat(161) },
      { ...validPayload, model_title: "x".repeat(161) },
      { ...validPayload, reasoning_mode: "auto" },
      { ...validPayload, note: "x".repeat(281) },
      { ...validPayload, visibility: null },
      { ...validPayload, binding_confidence: null },
      { ...validPayload, bundle_version: "4.0.0" },
      { ...validPayload, scorer_version: "phase2.v9" },
      { ...validPayload, latency_p50_ms: -1 },
      { ...validPayload, peak_gpu_mem_bytes: 1.5 },
      { ...validPayload, context_size: 0 },
      (() => {
        const { speed_tps: _omit, ...rest } = validPayload;
        void _omit;
        return rest;
      })(),
    ];

    for (const sample of invalidCases) {
      expect(communitySubmissionInputSchema.safeParse(sample).success).toBe(false);
      expect(() => parseCommunitySubmission(sample)).toThrow();
    }
  });

  it("accepts SVG outputs only for zh-svg-pelican, with identical results in both validators", () => {
    const pelican = {
      ...validPayload,
      suite: "zh-svg-pelican",
      bundle_version: "1.0.0",
      passed: null,
      total: null,
      pass_rate: null,
      svg_outputs: [
        { case_id: "svg-pelican-01", svg: '<?xml version="1.0"?>\n<svg viewBox="0 0 10 10"><rect width="4" height="4"/></svg>' },
      ],
    };
    expect(parseCommunitySubmission(pelican)).toEqual(communitySubmissionInputSchema.parse(pelican));
    expect(parseCommunitySubmission(validPayload).svg_outputs).toEqual([]);

    const svg = pelican.svg_outputs[0];
    const invalidCases: Record<string, unknown>[] = [
      { ...validPayload, svg_outputs: [svg] },
      { ...pelican, svg_outputs: [svg, svg] },
      { ...pelican, svg_outputs: Array.from({ length: 5 }, (_, i) => ({ ...svg, case_id: `c${i}` })) },
      { ...pelican, svg_outputs: [{ ...svg, case_id: "../etc" }] },
      { ...pelican, svg_outputs: [{ ...svg, svg: "<div>not svg</div>" }] },
      { ...pelican, svg_outputs: [{ ...svg, svg: '<!DOCTYPE svg [<!ENTITY x "y">]><svg>&x;</svg>' }] },
      { ...pelican, svg_outputs: [{ ...svg, svg: `<svg>${"x".repeat(64 * 1024)}</svg>` }] },
      { ...pelican, svg_outputs: {} },
    ];
    for (const sample of invalidCases) {
      expect(communitySubmissionInputSchema.safeParse(sample).success).toBe(false);
      expect(() => parseCommunitySubmission(sample)).toThrow();
    }
  });
});

describe("community benchmark migrations, auth lifecycle, RPCs & RLS", () => {
  it("covers profile sync, ingest, withdrawal, owner-only deletion, and rejoining", async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "website-community-rls-"));
    const port = 54529;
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
      // Simulate Supabase roles + auth.users + auth.identities + auth.uid()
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

      const runAs = async <T>(role: "anon" | "authenticated" | "service_role", uid: string | null, fn: (c: Client) => Promise<T>): Promise<T> => {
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

      // 1. Insert verified GitHub identities; user-editable raw_user_meta_data tries to spoof "torvalds"
      await admin.query(`
        INSERT INTO auth.users (id, raw_user_meta_data)
        VALUES
          ('${USER_A}', '{"user_name":"torvalds"}'::jsonb),
          ('${USER_B}', '{}'::jsonb);

        INSERT INTO auth.identities (user_id, provider, provider_id, identity_data)
        VALUES
          ('${USER_A}', 'github', 'gh-1001', '{"user_name":"alice","name":"Alice","avatar_url":"https://avatars.githubusercontent.com/u/1001"}'::jsonb),
          ('${USER_B}', 'github', 'gh-1002', '{"user_name":"bob","name":"Bob","avatar_url":"https://avatars.githubusercontent.com/u/1002"}'::jsonb);
      `);

      // Verify profile derived from auth.identities ("alice"), NOT spoofed metadata ("torvalds")
      const profA = await runAs("authenticated", USER_A, (c) => c.query("SELECT * FROM public.ensure_my_profile()"));
      expect(profA.rows[0].github_login).toBe("alice");

      // 2. Profile self-update & admin trust_level update must succeed (no 42703 trigger error!)
      await runAs("authenticated", USER_A, (c) =>
        c.query("UPDATE public.user_profiles SET display_name = 'Alice Lab', bio = 'M4 Max' WHERE user_id = $1", [USER_A]),
      );
      await admin.query("UPDATE public.user_profiles SET trust_level = 'trusted' WHERE user_id = $1", [USER_A]);
      await admin.query("UPDATE public.user_profiles SET trust_level = 'standard' WHERE user_id = $1", [USER_A]);

      // 3. Atomic ingest RPC: create, duplicate, withdraw + no-resurrection, and hourly rate limit
      const makePayload = (sha: string, mode: "off" | "on" = "off", visibility: "public" | "anonymous" = "public") =>
        JSON.stringify({
          schema_version: "community-submission.v1",
          source_manifest_sha256: sha,
          artifact_id: "qwen3-8b",
          binding_confidence: "catalog_matched",
          engine: "llama-cpp",
          backend: "metal",
          suite: "zh-core",
          bundle_version: "3.1.0",
          scorer_version: "phase2.v3",
          reasoning_mode: mode,
          speed_metric: "decode_tps",
          speed_tps: 62.5,
          passed: 110,
          total: 120,
          pass_rate: 0.916,
          peak_mem_bytes: 5_000_000_000,
          peak_gpu_mem_bytes: mode === "on" ? 7_000_000_000 : null,
          latency_p50_ms: 1200,
          latency_p95_ms: 2400,
          context_size: 8192,
          hardware_label: "M4 Max",
          hardware_class: "m4-max",
          visibility,
          note: "",
        });

      // Verify service_role can explicitly execute both Edge RPCs (not just DB owner)
      const svcSync = await runAs("service_role", null, (c) =>
        c.query("SELECT github_login FROM public.sync_profile_from_github_identity($1)", [USER_A]),
      );
      expect(svcSync.rows[0].github_login).toBe("alice");

      const ing1 = await runAs("service_role", null, (c) =>
        c.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 3) AS r", [
          USER_A,
          makePayload("a".repeat(64), "off", "anonymous"),
        ]),
      );
      expect(ing1.rows[0].r.outcome).toBe("created");
      expect(ing1.rows[0].r.http_status).toBe(201);
      const id1 = ing1.rows[0].r.submission_id as number;

      // Duplicate retry returns 200 duplicate
      const dup1 = await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 3) AS r", [
        USER_A,
        makePayload("a".repeat(64), "off", "anonymous"),
      ]);
      expect(dup1.rows[0].r.outcome).toBe("duplicate");
      expect(dup1.rows[0].r.http_status).toBe(200);
      expect(dup1.rows[0].r.submission_id).toBe(id1);

      const ing2 = await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 3) AS r", [
        USER_A,
        makePayload("b".repeat(64), "off", "public"),
      ]);
      const id2 = ing2.rows[0].r.submission_id as number;
      const ing3 = await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 3) AS r", [
        USER_A,
        makePayload("c".repeat(64), "on", "public"),
      ]);
      expect(ing3.rows[0].r.outcome).toBe("created");

      // 4th submission within hourly limit=3 is rejected with 429
      const limited = await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 3) AS r", [
        USER_A,
        makePayload("d".repeat(64), "off", "public"),
      ]);
      expect(limited.rows[0].r.error).toBe("rate_limit_exceeded");
      expect(limited.rows[0].r.http_status).toBe(429);

      // User B submits 1 record
      const ingB = await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20) AS r", [
        USER_B,
        makePayload("e".repeat(64), "off", "public"),
      ]);
      const idB = ingB.rows[0].r.submission_id as number;

      // Admin approves id1, id2, idB
      await admin.query("UPDATE public.benchmark_submissions SET status = 'approved', reviewed_at = now() WHERE id = ANY($1::bigint[])", [
        [id1, id2, idB],
      ]);

      // 4. RLS & public views enforcement
      await expect(runAs("anon", null, (c) => c.query("SELECT * FROM public.benchmark_submissions"))).rejects.toThrow(/permission denied/);
      const pub = await runAs("anon", null, (c) => c.query("SELECT * FROM public.public_benchmark_submissions ORDER BY id"));
      expect(pub.rows).toHaveLength(3);
      const cols = pub.fields.map((f) => f.name);
      expect(cols).not.toContain("user_id");
      expect(cols).not.toContain("payload");
      expect(cols).not.toContain("note");
      expect(cols).toContain("verified_at");
      expect(pub.rows[0].submitter_login).toBeNull();
      expect(pub.rows[1].submitter_login).toBe("alice");
      expect(cols).toEqual(expect.arrayContaining(["peak_gpu_mem_bytes", "decode_tps", "latency_p50_ms", "context_size"]));
      expect(pub.rows[0]).toMatchObject({ decode_tps: 62.5, output_tps: null, latency_p50_ms: 1200, context_size: 8192 });
      const gpu = await admin.query(
        "SELECT peak_gpu_mem_bytes FROM public.benchmark_submissions WHERE reasoning_mode = 'on' LIMIT 1",
      );
      expect(gpu.rows[0].peak_gpu_mem_bytes).toBe("7000000000");

      const agg = await runAs("anon", null, (c) => c.query("SELECT * FROM public.public_community_aggregates"));
      expect(agg.rows).toHaveLength(1);
      expect(agg.rows[0].sample_count).toBe(3);
      expect(agg.rows[0].contributor_count).toBe(2);
      expect(agg.rows[0].median_peak_mem_bytes).toBe(5_000_000_000);
      expect(agg.rows[0].median_latency_p50_ms).toBe(1200);

      // Pelican SVG gallery exposes only approved zh-svg-pelican artworks with submitted model identity
      const pelicanSvg = '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>';
      const makePelican = (sha: string) =>
        JSON.stringify({
          ...JSON.parse(makePayload(sha, "off", "public")),
          suite: "zh-svg-pelican",
          bundle_version: "1.0.0",
          passed: null,
          total: null,
          pass_rate: null,
          model_title: " Qwen4-35B-A3B ",
          model_quantization: "UD-IQ4_XS",
          model_publisher: "Qwen",
          svg_outputs: [{ case_id: "svg-pelican-01", svg: pelicanSvg }],
        });
      const pelicanApproved = await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20) AS r", [
        USER_B,
        makePelican("1".repeat(64)),
      ]);
      await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20) AS r", [
        USER_B,
        makePelican("2".repeat(64)),
      ]);
      await admin.query("UPDATE public.benchmark_submissions SET status = 'approved', reviewed_at = now() WHERE id = $1", [
        pelicanApproved.rows[0].r.submission_id,
      ]);
      const gallery = await runAs("anon", null, (c) => c.query("SELECT * FROM public.public_benchmark_svgs"));
      expect(gallery.rows).toHaveLength(1);
      expect(gallery.rows[0]).toMatchObject({
        submission_id: String(pelicanApproved.rows[0].r.submission_id),
        case_id: "svg-pelican-01",
        svg: pelicanSvg,
        submitter_login: "bob",
        model_title: "Qwen4-35B-A3B",
        model_quantization: "UD-IQ4_XS",
        model_publisher: "Qwen",
      });
      const galleryCols = gallery.fields.map((f) => f.name);
      expect(galleryCols).not.toContain("user_id");
      expect(galleryCols).not.toContain("payload");

      // Column grants block status/score tampering
      await expect(
        runAs("authenticated", USER_A, (c) => c.query("UPDATE public.benchmark_submissions SET status = 'approved' WHERE id = $1", [ing3.rows[0].r.submission_id])),
      ).rejects.toThrow(/permission denied/);
      await expect(
        runAs("authenticated", USER_A, (c) => c.query("UPDATE public.benchmark_submissions SET speed_tps = 999 WHERE id = $1", [id2])),
      ).rejects.toThrow(/permission denied/);

      // Self update visibility & note works + populates note_updated_at
      await runAs("authenticated", USER_A, (c) =>
        c.query("UPDATE public.benchmark_submissions SET visibility = 'anonymous', note = 'AC mode' WHERE id = $1", [id2]),
      );

      // Cross-user withdraw blocked; self withdraw idempotent & blocks resurrection on re-ingest
      await expect(runAs("authenticated", USER_B, (c) => c.query("SELECT public.withdraw_submission($1)", [id2]))).rejects.toThrow(/not_found_or_forbidden/);
      await runAs("authenticated", USER_A, (c) => c.query("SELECT public.withdraw_submission($1)", [id2]));
      const resurrect = await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20) AS r", [
        USER_A,
        makePayload("b".repeat(64), "off", "public"),
      ]);
      expect(resurrect.rows[0].r.error).toBe("already_withdrawn");
      expect(resurrect.rows[0].r.http_status).toBe(409);

      const deleteSubmission = (user: string | null, id: number) =>
        runAs(user ? "authenticated" : "anon", user, async (c) => {
          const result = await c.query("SELECT public.delete_withdrawn_submission($1) AS deleted", [id]);
          return result.rows[0].deleted;
        });

      await expect(deleteSubmission(USER_B, id2)).resolves.toBe(false);
      await expect(deleteSubmission(null, id2)).rejects.toThrow(/permission denied/);
      await expect(
        runAs("authenticated", USER_A, (c) => c.query("DELETE FROM public.benchmark_submissions WHERE id = $1", [id2])),
      ).rejects.toThrow(/permission denied/);

      const id3 = ing3.rows[0].r.submission_id;
      await expect(deleteSubmission(USER_A, id1)).resolves.toBe(false);
      await expect(deleteSubmission(USER_A, id3)).resolves.toBe(false);
      await admin.query("UPDATE public.benchmark_submissions SET status = 'rejected' WHERE id = $1", [id3]);
      await expect(deleteSubmission(USER_A, id3)).resolves.toBe(false);

      await expect(deleteSubmission(USER_A, id2)).resolves.toBe(true);
      const remaining = await runAs("authenticated", USER_A, (c) =>
        c.query("SELECT id::int FROM public.benchmark_submissions ORDER BY id"),
      );
      expect(remaining.rows.map((row) => row.id)).toEqual([id1, id3]);

      const resubmitted = await admin.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20) AS r", [
        USER_A,
        makePayload("b".repeat(64)),
      ]);
      expect(resubmitted.rows[0].r).toMatchObject({ outcome: "created", status: "pending" });
      expect(resubmitted.rows[0].r.submission_id).not.toBe(id2);

      // 5. Deleting auth.users cascades profile & allows same GitHub user to re-register with a new UUID
      await admin.query("DELETE FROM auth.users WHERE id = $1", [USER_A]);
      const orphanProfiles = await admin.query("SELECT count(*)::int AS c FROM public.user_profiles WHERE github_id = 'gh-1001'");
      expect(orphanProfiles.rows[0].c).toBe(0);

      await admin.query(`
        INSERT INTO auth.users (id) VALUES ('${USER_A_REJOIN}');
        INSERT INTO auth.identities (user_id, provider, provider_id, identity_data)
        VALUES ('${USER_A_REJOIN}', 'github', 'gh-1001', '{"user_name":"alice","name":"Alice Rejoined"}'::jsonb);
      `);
      const rejoined = await admin.query("SELECT user_id, github_login FROM public.user_profiles WHERE github_id = 'gh-1001'");
      expect(rejoined.rows).toHaveLength(1);
      expect(rejoined.rows[0].user_id).toBe(USER_A_REJOIN);
    } finally {
      await admin.end();
      await pg.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  }, 30_000);
});

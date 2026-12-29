import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { load } from "cheerio";
import EmbeddedPostgres from "embedded-postgres";
import { Client } from "pg";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BenchmarkRowDetail } from "@/components/site/benchmarks-row-detail";
import { runMigrations } from "@/db/migrate";
import { formatSuiteOptionLabel } from "@/lib/i18n/messages/benchmarks-os-ops";
import { buildHardwareIndex, officialToRow } from "@/modules/community/benchmark-rows";
import {
  communitySubmissionInputSchema,
  SUPPORTED_SUITE_MAJORS,
  VISION_SUITE,
} from "@/modules/community/contracts";
import { parseCommunitySubmission } from "../supabase/functions/inferyard-submit/validate";
import { allocateFreeLoopbackPort } from "./helpers/loopback-port";

describe("zh-vision community submission validation parity", () => {
  const basePayload = {
    schema_version: "community-submission.v1" as const,
    source_manifest_sha256: "b".repeat(64),
    artifact_id: "model-qwen3-vl-8b-q4",
    engine: "llama-cpp",
    backend: "metal",
    suite: VISION_SUITE,
    bundle_version: "1.0.0",
    scorer_version: "phase2.v3",
    reasoning_mode: "on" as const,
    speed_metric: "decode_tps" as const,
    speed_tps: 48.2,
    passed: 24,
    total: 30,
    pass_rate: 24 / 30,
    peak_mem_bytes: 7_400_000_000,
    hardware_label: "Apple M4 Max 64GB",
    hardware_class: "apple-m4-max-64g",
  };

  const fullVisionScores = {
    vision_ocr: { passed: 5, total: 6, pass_rate: 5 / 6 },
    vision_chart: { passed: 5, total: 6, pass_rate: 5 / 6 },
    vision_struct: { passed: 4, total: 6, pass_rate: 4 / 6 },
    vision_spatial: { passed: 5, total: 6, pass_rate: 5 / 6 },
    vision_dev_multi: { passed: 5, total: 6, pass_rate: 5 / 6 },
  };

  it("registers zh-vision major 1 and validates identically in Zod and Edge", () => {
    expect(SUPPORTED_SUITE_MAJORS[VISION_SUITE]).toBe("1");

    const omittedEdge = parseCommunitySubmission(basePayload);
    const omittedZod = communitySubmissionInputSchema.parse(basePayload);
    expect(omittedEdge).toEqual(omittedZod);
    expect(omittedEdge.category_scores).toBeNull();

    const withScores = { ...basePayload, category_scores: fullVisionScores };
    const edgeOut = parseCommunitySubmission(withScores);
    const zodOut = communitySubmissionInputSchema.parse(withScores);
    expect(edgeOut).toEqual(zodOut);
    expect(edgeOut.category_scores).toEqual(fullVisionScores);
  });

  it("rejects mismatched major version for zh-vision in both validators", () => {
    const badMajor = { ...basePayload, bundle_version: "2.0.0" };
    expect(() => parseCommunitySubmission(badMajor)).toThrow();
    expect(() => communitySubmissionInputSchema.parse(badMajor)).toThrow();
  });
});

describe("zh-vision suite option labels and row detail breakdown", () => {
  it("formats zh-vision suite label in en and zh", () => {
    expect(formatSuiteOptionLabel(VISION_SUITE, VISION_SUITE, "en")).toBe("zh-vision · Vision");
    expect(formatSuiteOptionLabel(VISION_SUITE, VISION_SUITE, "zh")).toBe("zh-vision · 视觉多模态");
  });

  it("renders all 5 vision categories in canonical order in en and zh", () => {
    const hw = buildHardwareIndex([], [], []);
    const row = officialToRow(
      {
        id: "o-vision",
        artifact_id: "model-qwen3-vl-8b-q4",
        model_title: "Qwen3-VL-8B",
        quantization: "Q4_K_M",
        model_publisher: "Qwen",
        artifact_publisher: "",
        sources: [],
        hardware_label: "Apple M4 Max 64GB",
        engine: "llama-cpp",
        backend: "metal",
        suite: VISION_SUITE,
        bundle_version: "1.0.0",
        scorer_version: "phase2.v3",
        reasoning_mode: "on",
        speed_metric: "decode_tps",
        speed_tps: 48.2,
        passed: 24,
        total: 30,
        pass_rate: 0.8,
        peak_mem_bytes: null,
        peak_gpu_mem_bytes: null,
        decode_tps: 48.2,
        output_tps: null,
        latency_p50_ms: null,
        latency_p95_ms: null,
        context_size: 8192,
        measured_at: "2026-12-29T00:00:00Z",
        category_scores: {
          vision_dev_multi: { passed: 5, total: 6, pass_rate: 5 / 6 },
          vision_ocr: { passed: 5, total: 6, pass_rate: 5 / 6 },
          vision_spatial: { passed: 4, total: 6, pass_rate: 4 / 6 },
          vision_chart: { passed: 5, total: 6, pass_rate: 5 / 6 },
          vision_struct: { passed: 5, total: 6, pass_rate: 5 / 6 },
        },
      },
      hw,
    );

    const htmlZh = renderToStaticMarkup(
      createElement(BenchmarkRowDetail, { row, kind: "official", locale: "zh" }),
    );
    const $zh = load(htmlZh);
    const textZh = $zh.text();
    const expectedZh = ["文档识图", "图表解析", "结构理解", "空间推理", "开发与多图"];
    for (let i = 0; i < expectedZh.length - 1; i += 1) {
      expect(textZh.indexOf(expectedZh[i]!)).toBeGreaterThan(-1);
      expect(textZh.indexOf(expectedZh[i]!)).toBeLessThan(textZh.indexOf(expectedZh[i + 1]!));
    }

    const htmlEn = renderToStaticMarkup(
      createElement(BenchmarkRowDetail, { row, kind: "official", locale: "en" }),
    );
    const $en = load(htmlEn);
    const textEn = $en.text();
    const expectedEn = [
      "Document OCR",
      "Chart Reading",
      "Structural Understanding",
      "Spatial Reasoning",
      "Dev & Multi-Image",
    ];
    for (let i = 0; i < expectedEn.length - 1; i += 1) {
      expect(textEn.indexOf(expectedEn[i]!)).toBeGreaterThan(-1);
      expect(textEn.indexOf(expectedEn[i]!)).toBeLessThan(textEn.indexOf(expectedEn[i + 1]!));
    }
  });
});

function buildPreVisionMigrationsDir(rootDir: string): string {
  const drizzleSrc = path.resolve("drizzle");
  const outDir = path.join(rootDir, "drizzle-pre-0018");
  fs.cpSync(drizzleSrc, outDir, { recursive: true });
  const journalPath = path.join(outDir, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as {
    entries: Array<{ idx: number; tag: string }>;
  };
  journal.entries = journal.entries.filter((entry) => entry.idx < 18);
  fs.writeFileSync(journalPath, JSON.stringify(journal, null, 2));
  fs.rmSync(path.join(outDir, "0018_community_vision_categories.sql"), { force: true });
  return outDir;
}

describe("0018_community_vision_categories migration & aggregate recomputation", () => {
  it("backfills 5 vision category medians on upgrade, aggregates two runs null-safely, and recomputes on withdrawal", async () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "website-vision-db-"));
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

    const userId = "44444444-4444-4444-4444-444444444444";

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

      await runMigrations(connectionString, buildPreVisionMigrationsDir(tempRoot));

      const runAs = async <T>(
        role: "anon" | "authenticated",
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

      await admin.query(`INSERT INTO auth.users (id, raw_user_meta_data) VALUES ($1, '{}'::jsonb)`, [userId]);
      await admin.query(
        `INSERT INTO auth.identities (user_id, provider, provider_id, identity_data)
         VALUES ($1, 'github', 'gh-4004', '{"user_name":"vision-tester","name":"Vision Tester","avatar_url":"https://a/v.png"}'::jsonb)`,
        [userId],
      );
      await runAs("authenticated", userId, (c) => c.query("SELECT * FROM public.ensure_my_profile()"));

      const makeVisionSubmission = (shaChar: string, scores: Record<string, unknown> | null) =>
        JSON.stringify({
          schema_version: "community-submission.v1",
          source_manifest_sha256: shaChar.repeat(64),
          artifact_id: "model-qwen3.5-9b-ud-q4kxl",
          binding_confidence: "catalog_matched",
          engine: "llama-cpp",
          backend: "metal",
          suite: VISION_SUITE,
          bundle_version: "1.0.0",
          scorer_version: "phase2.v3",
          reasoning_mode: "on",
          speed_metric: "decode_tps",
          speed_tps: 44.4,
          passed: 24,
          total: 30,
          pass_rate: 0.8,
          peak_mem_bytes: 14_400_000_000,
          hardware_label: "Apple M5 Pro 64GB",
          hardware_class: "apple-m5-pro-64g",
          visibility: "public",
          ...(scores !== null ? { category_scores: scores } : {}),
        });

      const scores1 = {
        vision_ocr: { passed: 6, total: 6, pass_rate: 1.0 },
        vision_chart: { passed: 5, total: 6, pass_rate: 0.75 },
        vision_struct: { passed: 3, total: 6, pass_rate: 0.5 },
        vision_spatial: { passed: 2, total: 6, pass_rate: 0.25 },
        vision_dev_multi: { passed: 6, total: 6, pass_rate: 1.0 },
      };
      const scores2 = {
        vision_ocr: { passed: 3, total: 6, pass_rate: 0.5 },
        vision_chart: { passed: 2, total: 6, pass_rate: 0.25 },
        vision_struct: { passed: 6, total: 6, pass_rate: 1.0 },
        vision_spatial: { passed: 5, total: 6, pass_rate: 0.75 },
        vision_dev_multi: { passed: 3, total: 6, pass_rate: 0.5 },
      };

      const ingest1 = await admin.query(
        "SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20) AS r",
        [userId, makeVisionSubmission("a", scores1)],
      );
      const id1 = ingest1.rows[0].r.submission_id as number;
      await admin.query(
        "UPDATE public.benchmark_submissions SET status = 'approved', reviewed_at = now() WHERE id = $1",
        [id1],
      );

      const preUpgrade = await runAs("anon", null, (c) =>
        c.query("SELECT median_category_pass_rates FROM public.public_community_aggregates WHERE suite = $1", [
          VISION_SUITE,
        ]),
      );
      expect(preUpgrade.rows[0].median_category_pass_rates).toBeNull();

      await runMigrations(connectionString, path.resolve("drizzle"));

      const postUpgrade = await runAs("anon", null, (c) =>
        c.query("SELECT median_category_pass_rates FROM public.public_community_aggregates WHERE suite = $1", [
          VISION_SUITE,
        ]),
      );
      expect(postUpgrade.rows[0].median_category_pass_rates).toEqual({
        vision_ocr: 1.0,
        vision_chart: 0.75,
        vision_struct: 0.5,
        vision_spatial: 0.25,
        vision_dev_multi: 1.0,
      });

      const ingest2 = await admin.query(
        "SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20) AS r",
        [userId, makeVisionSubmission("b", scores2)],
      );
      const id2 = ingest2.rows[0].r.submission_id as number;
      const ingest3 = await admin.query(
        "SELECT public.ingest_benchmark_submission($1, $2::jsonb, 20) AS r",
        [userId, makeVisionSubmission("c", null)],
      );
      const id3 = ingest3.rows[0].r.submission_id as number;
      await admin.query(
        "UPDATE public.benchmark_submissions SET status = 'approved', reviewed_at = now() WHERE id = ANY($1::bigint[])",
        [[id2, id3]],
      );

      const twoRuns = await runAs("anon", null, (c) =>
        c.query(
          "SELECT sample_count, median_category_pass_rates FROM public.public_community_aggregates WHERE suite = $1",
          [VISION_SUITE],
        ),
      );
      expect(twoRuns.rows[0].sample_count).toBe(3);
      expect(twoRuns.rows[0].median_category_pass_rates).toEqual({
        vision_ocr: 0.75,
        vision_chart: 0.5,
        vision_struct: 0.75,
        vision_spatial: 0.5,
        vision_dev_multi: 0.75,
      });

      await admin.query("UPDATE public.benchmark_submissions SET status = 'withdrawn' WHERE id = $1", [id2]);

      const afterWithdraw = await runAs("anon", null, (c) =>
        c.query(
          "SELECT sample_count, median_category_pass_rates FROM public.public_community_aggregates WHERE suite = $1",
          [VISION_SUITE],
        ),
      );
      expect(afterWithdraw.rows[0].sample_count).toBe(2);
      expect(afterWithdraw.rows[0].median_category_pass_rates).toEqual({
        vision_ocr: 1.0,
        vision_chart: 0.75,
        vision_struct: 0.5,
        vision_spatial: 0.25,
        vision_dev_multi: 1.0,
      });
    } finally {
      await admin.end().catch(() => {});
      await pg.stop();
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  }, 60_000);
});

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import * as fc from "fast-check";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "@/db/migrate";
import { allocateFreeLoopbackPort } from "../helpers/loopback-port";

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";
const USER_C = "33333333-3333-3333-3333-333333333333";
const USERS = [USER_A, USER_B, USER_C] as const;

const REFERENCE_LIVE_AGG_SQL = `
  SELECT
    s."artifact_id", s."hardware_class", s."engine", s."backend", s."suite",
    s."bundle_version", s."scorer_version", s."reasoning_mode", s."speed_metric",
    percentile_cont(0.5) WITHIN GROUP (ORDER BY s."speed_tps") AS "median_tps",
    percentile_cont(0.25) WITHIN GROUP (ORDER BY s."speed_tps") AS "p25_tps",
    percentile_cont(0.75) WITHIN GROUP (ORDER BY s."speed_tps") AS "p75_tps",
    percentile_cont(0.5) WITHIN GROUP (ORDER BY s."pass_rate") FILTER (WHERE s."pass_rate" IS NOT NULL) AS "median_pass_rate",
    count(*)::int AS "sample_count",
    count(DISTINCT s."user_id")::int AS "contributor_count",
    percentile_cont(0.5) WITHIN GROUP (ORDER BY s."peak_mem_bytes") FILTER (WHERE s."peak_mem_bytes" IS NOT NULL) AS "median_peak_mem_bytes",
    percentile_cont(0.5) WITHIN GROUP (ORDER BY s."peak_gpu_mem_bytes") FILTER (WHERE s."peak_gpu_mem_bytes" IS NOT NULL) AS "median_peak_gpu_mem_bytes",
    percentile_cont(0.5) WITHIN GROUP (ORDER BY s."latency_p50_ms") FILTER (WHERE s."latency_p50_ms" IS NOT NULL) AS "median_latency_p50_ms",
    (
      SELECT NULLIF(jsonb_object_agg(c.cat_key, to_jsonb(c.median_pass_rate)), '{}'::jsonb)
      FROM (
        SELECT
          kv.key AS cat_key,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY (kv.value->>'pass_rate')::double precision) AS median_pass_rate
        FROM "public"."benchmark_submissions" cs
        JOIN "public"."user_profiles" cp ON cp."user_id" = cs."user_id"
        CROSS JOIN LATERAL jsonb_each(
          CASE WHEN jsonb_typeof(cs."category_scores") = 'object' THEN cs."category_scores" ELSE '{}'::jsonb END
        ) AS kv(key, value)
        WHERE cs."status" = 'approved'
          AND cs."binding_confidence" = 'catalog_matched'
          AND cp."trust_level" <> 'blocked'
          AND cs."speed_tps" IS NOT NULL
          AND lower(btrim(cs."hardware_class")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
          AND lower(btrim(cs."hardware_label")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
          AND cs."artifact_id" = s."artifact_id"
          AND cs."hardware_class" = s."hardware_class"
          AND cs."engine" = s."engine"
          AND cs."backend" = s."backend"
          AND cs."suite" = s."suite"
          AND cs."bundle_version" = s."bundle_version"
          AND cs."scorer_version" = s."scorer_version"
          AND cs."reasoning_mode" = s."reasoning_mode"
          AND cs."speed_metric" = s."speed_metric"
          AND jsonb_typeof(kv.value) = 'object'
          AND jsonb_typeof(kv.value->'pass_rate') = 'number'
        GROUP BY kv.key
      ) c
    ) AS "median_category_pass_rates"
  FROM "public"."benchmark_submissions" s
  JOIN "public"."user_profiles" p ON p."user_id" = s."user_id"
  WHERE s."status" = 'approved'
    AND s."binding_confidence" = 'catalog_matched'
    AND p."trust_level" <> 'blocked'
    AND s."speed_tps" IS NOT NULL
    AND lower(btrim(s."hardware_class")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
    AND lower(btrim(s."hardware_label")) NOT IN ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')
  GROUP BY s."artifact_id", s."hardware_class", s."engine", s."backend", s."suite", s."bundle_version", s."scorer_version", s."reasoning_mode", s."speed_metric"
  ORDER BY s."artifact_id", s."hardware_class", s."engine", s."backend", s."suite", s."bundle_version", s."scorer_version", s."reasoning_mode", s."speed_metric"
`;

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
  await admin.query(
    "TRUNCATE TABLE public.benchmark_submissions, public.benchmark_submission_rate_events, public.withdrawn_submission_tombstones, public.community_aggregates_cache, public.feedback_tickets, public.feedback_rate_events RESTART IDENTITY CASCADE",
  );
  await admin.query("UPDATE public.user_profiles SET trust_level = 'standard'");
}

function makeSubPayload(shaIdx: number, artifactId: string, binding: "catalog_matched" | "unmatched_local") {
  return JSON.stringify({
    schema_version: "community-submission.v1", source_manifest_sha256: shaIdx.toString(16).padStart(64, "0"),
    artifact_id: artifactId, binding_confidence: binding, engine: "llama-cpp", backend: "metal",
    suite: "zh-core", bundle_version: "3.1.0", scorer_version: "phase2.v3", reasoning_mode: "off",
    speed_metric: "decode_tps", speed_tps: 60 + shaIdx, passed: 80, total: 100, pass_rate: 0.8,
    peak_mem_bytes: 5_000_000_000, hardware_label: "Apple M4 Max 64GB", hardware_class: "apple-m4-max-64g",
    visibility: "public", note: "",
  });
}

function expectFloatCloseOrNull(actual: number | null, expected: number | null): void {
  if (expected === null) expect(actual).toBeNull();
  else { expect(actual).not.toBeNull(); expect(Math.abs((actual ?? 0) - expected)).toBeLessThanOrEqual(1e-9); }
}

beforeAll(async () => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "website-prop-db-sm-"));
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
  await admin.query("INSERT INTO auth.users (id) VALUES ($1), ($2), ($3)", [USER_A, USER_B, USER_C]);
  await admin.query(
    `INSERT INTO auth.identities (user_id, provider, provider_id, identity_data) VALUES
      ($1, 'github', 'gh-a', '{"user_name":"alice","name":"Alice"}'::jsonb),
      ($2, 'github', 'gh-b', '{"user_name":"bob","name":"Bob"}'::jsonb),
      ($3, 'github', 'gh-c', '{"user_name":"charlie","name":"Charlie"}'::jsonb)`,
    [USER_A, USER_B, USER_C],
  );
}, 60_000);

afterAll(async () => {
  try {
    await admin?.end();
  } finally {
    if (pgServer) await pgServer.stop();
    if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
  }
}, 30_000);

describe("WEB-13-03: ingest_benchmark_submission_state_machine_invariants", () => {
  it("enforces idempotency, anti-resurrection, blocked-user rejection, hourly rate limits, and trusted auto-approval", async () => {
    const arbOp = fc.oneof(
      fc.record({
        type: fc.constant("submit" as const),
        shaIdx: fc.integer({ min: 0, max: 6 }),
        artifact: fc.constantFrom("qwen3-8b", "llama3-8b"),
        binding: fc.constantFrom("catalog_matched" as const, "unmatched_local" as const),
      }),
      fc.record({ type: fc.constant("withdraw" as const), shaIdx: fc.integer({ min: 0, max: 6 }), artifact: fc.constantFrom("qwen3-8b", "llama3-8b") }),
      fc.record({ type: fc.constant("deleteWithdrawn" as const), shaIdx: fc.integer({ min: 0, max: 6 }), artifact: fc.constantFrom("qwen3-8b", "llama3-8b") }),
      fc.record({ type: fc.constant("setTrust" as const), trust: fc.constantFrom("standard" as const, "trusted" as const, "blocked" as const) }),
    );

    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 5 }), fc.array(arbOp, { minLength: 1, maxLength: 18 }), async (hourlyLimit, ops) => {
        await resetDbState();
        let trust: "standard" | "trusted" | "blocked" = "standard";
        const rows = new Map<string, { id: number | null; status: "pending" | "approved" | "withdrawn" | "deleted_withdrawn" }>();
        let createdCount = 0;
        let liveRowCount = 0;

        for (const op of ops) {
          if (op.type === "setTrust") {
            await admin.query("UPDATE public.user_profiles SET trust_level = $1 WHERE user_id = $2", [op.trust, USER_A]);
            trust = op.trust;
            continue;
          }
          const key = `${op.shaIdx}:${op.artifact}`;
          if (op.type === "withdraw") {
            const existing = rows.get(key);
            if (!existing || existing.id === null) continue;
            const out = await runAs("authenticated", USER_A, (c) => c.query("SELECT public.withdraw_submission($1) AS st", [existing.id]));
            expect(out.rows[0].st).toBe("withdrawn");
            existing.status = "withdrawn";
            continue;
          }
          if (op.type === "deleteWithdrawn") {
            const existing = rows.get(key);
            if (!existing || existing.id === null || existing.status !== "withdrawn") continue;
            const out = await runAs("authenticated", USER_A, (c) => c.query("SELECT public.delete_withdrawn_submission($1) AS ok", [existing.id]));
            expect(out.rows[0].ok).toBe(true);
            existing.id = null;
            existing.status = "deleted_withdrawn";
            liveRowCount -= 1;
            continue;
          }

          const res = await runAs("service_role", null, (c) =>
            c.query("SELECT public.ingest_benchmark_submission($1, $2::jsonb, $3) AS r", [USER_A, makeSubPayload(op.shaIdx, op.artifact, op.binding), hourlyLimit]),
          );
          const r = res.rows[0].r as Record<string, unknown>;
          const existing = rows.get(key);
          if (trust === "blocked") {
            expect(r).toMatchObject({ outcome: "error", error: "account_blocked", http_status: 403 });
          } else if (existing) {
            if (existing.status === "withdrawn") {
              expect(r).toMatchObject({ outcome: "error", error: "already_withdrawn", submission_id: existing.id, http_status: 409 });
            } else if (existing.status === "deleted_withdrawn") {
              expect(r).toMatchObject({ outcome: "error", error: "already_withdrawn", http_status: 409 });
            } else {
              expect(r).toMatchObject({ outcome: "duplicate", submission_id: existing.id, status: existing.status, http_status: 200 });
            }
          } else if (createdCount >= hourlyLimit) {
            expect(r).toMatchObject({ outcome: "error", error: "rate_limit_exceeded", limit_per_hour: hourlyLimit, http_status: 429 });
          } else {
            const expectedStatus = trust === "trusted" && op.binding === "catalog_matched" ? "approved" : "pending";
            expect(r).toMatchObject({ outcome: "created", status: expectedStatus, http_status: 201 });
            rows.set(key, { id: r.submission_id as number, status: expectedStatus });
            createdCount += 1;
            liveRowCount += 1;
          }
          const dbCount = await admin.query("SELECT count(*)::int AS c FROM public.benchmark_submissions WHERE user_id = $1", [USER_A]);
          expect(dbCount.rows[0].c).toBe(liveRowCount);
        }
      }),
      { numRuns: 25 },
    );
  }, 45_000);
});

describe("WEB-33-03: feedback_rate_limit_immune_to_ticket_deletion", () => {
  it("never reduces hourly rate consumption on delete_my_feedback_ticket while refunding exactly one event on rollback", async () => {
    const arbCmd = fc.constantFrom("create" as const, "delete" as const, "rollback" as const);
    const fbPayload = JSON.stringify({ schema_version: "feedback-ticket.v1", source: "web", category: "bug", title: "Rate limit ticket", description: "details" });

    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 5 }), fc.array(arbCmd, { minLength: 1, maxLength: 18 }), async (limit, cmds) => {
        await resetDbState();
        const activeTickets: number[] = [];
        let rateEvents = 0;

        for (const cmd of cmds) {
          if (cmd === "create") {
            const res = await runAs("service_role", null, (c) => c.query("SELECT public.ingest_feedback_ticket($1, $2::jsonb, $3) AS r", [USER_A, fbPayload, limit]));
            const r = res.rows[0].r as Record<string, unknown>;
            if (rateEvents >= limit) {
              expect(r).toMatchObject({ outcome: "error", error: "rate_limit_exceeded", limit_per_hour: limit, http_status: 429 });
            } else {
              expect(r).toMatchObject({ outcome: "created", status: "open", http_status: 201 });
              activeTickets.push(r.ticket_id as number);
              rateEvents += 1;
            }
          } else if (cmd === "delete") {
            const targetId = activeTickets.shift();
            if (targetId !== undefined) {
              const del = await runAs("authenticated", USER_A, (c) => c.query("SELECT public.delete_my_feedback_ticket($1) AS ok", [targetId]));
              expect(del.rows[0].ok).toBe(true);
            }
          } else {
            const targetId = activeTickets.pop();
            const rb = await runAs("service_role", null, (c) => c.query("SELECT public.rollback_feedback_ticket($1, $2) AS ok", [USER_A, targetId ?? 999999]));
            expect(rb.rows[0].ok).toBe(targetId !== undefined);
            if (targetId !== undefined) rateEvents = Math.max(0, rateEvents - 1);
          }
          const evCount = await admin.query("SELECT count(*)::int AS c FROM public.feedback_rate_events WHERE user_id = $1", [USER_A]);
          expect(evCount.rows[0].c).toBe(rateEvents);
        }

        while (rateEvents < limit) {
          const res = await runAs("service_role", null, (c) => c.query("SELECT public.ingest_feedback_ticket($1, $2::jsonb, $3) AS r", [USER_A, fbPayload, limit]));
          activeTickets.push((res.rows[0].r as { ticket_id: number }).ticket_id);
          rateEvents += 1;
        }
        for (const id of activeTickets) {
          await runAs("authenticated", USER_A, (c) => c.query("SELECT public.delete_my_feedback_ticket($1)", [id]));
        }
        const blocked = await runAs("service_role", null, (c) => c.query("SELECT public.ingest_feedback_ticket($1, $2::jsonb, $3) AS r", [USER_A, fbPayload, limit]));
        expect(blocked.rows[0].r).toMatchObject({ outcome: "error", error: "rate_limit_exceeded", http_status: 429 });
      }),
      { numRuns: 25 },
    );
  }, 45_000);
});

describe("WEB-55-04: legacy_delete_feedback_rpc_blocks_tickets_with_attachments", () => {
  it("enforces owner-only delete and raises 42501 attachments_require_edge_delete whenever attachments > 0", async () => {
    const fbPayload = JSON.stringify({ schema_version: "feedback-ticket.v1", source: "web", category: "bug", title: "Attachment guard" });

    await fc.assert(
      fc.asyncProperty(fc.boolean(), fc.integer({ min: 0, max: 3 }), async (isOwner, attCount) => {
        await resetDbState();
        const created = await runAs("service_role", null, (c) => c.query("SELECT public.ingest_feedback_ticket($1, $2::jsonb, 20) AS r", [USER_A, fbPayload]));
        const ticketId = (created.rows[0].r as { ticket_id: number }).ticket_id;

        if (attCount > 0) {
          const atts = Array.from({ length: attCount }, (_, i) => ({
            path: `${USER_A}/${ticketId}/shot-${i}.png`, filename: `shot-${i}.png`, content_type: "image/png", size_bytes: 512, width: 100, height: 100,
          }));
          await admin.query("UPDATE public.feedback_tickets SET attachments = $2::jsonb WHERE id = $1", [ticketId, JSON.stringify(atts)]);
        }

        const caller = isOwner ? USER_A : USER_B;
        if (!isOwner) {
          const res = await runAs("authenticated", caller, (c) => c.query("SELECT public.delete_my_feedback_ticket($1) AS ok", [ticketId]));
          expect(res.rows[0].ok).toBe(false);
          expect((await admin.query("SELECT count(*)::int AS c FROM public.feedback_tickets WHERE id = $1", [ticketId])).rows[0].c).toBe(1);
        } else if (attCount === 0) {
          const res = await runAs("authenticated", caller, (c) => c.query("SELECT public.delete_my_feedback_ticket($1) AS ok", [ticketId]));
          expect(res.rows[0].ok).toBe(true);
          expect((await admin.query("SELECT count(*)::int AS c FROM public.feedback_tickets WHERE id = $1", [ticketId])).rows[0].c).toBe(0);
        } else {
          let caught: { code?: string; message?: string } | null = null;
          try { await runAs("authenticated", caller, (c) => c.query("SELECT public.delete_my_feedback_ticket($1)", [ticketId])); }
          catch (err) { caught = err as { code?: string; message?: string }; }
          expect(caught?.code).toBe("42501");
          expect(caught?.message).toContain("attachments_require_edge_delete");
          expect((await admin.query("SELECT count(*)::int AS c FROM public.feedback_tickets WHERE id = $1", [ticketId])).rows[0].c).toBe(1);
        }
      }),
      { numRuns: 25 },
    );
  }, 45_000);
});

describe("WEB-63-03: materialized_community_aggregates_matches_live_query", () => {
  it("matches direct live GROUP BY aggregation across arbitrary submission and user trust mutations", async () => {
    const arbHw = fc.constantFrom(
      { hwClass: "apple-m4-max-64g", hwLabel: "Apple M4 Max 64GB" },
      { hwClass: "nvidia-rtx-4090", hwLabel: "RTX 4090" },
      { hwClass: "unknown", hwLabel: "Apple M4 Max 64GB" },
      { hwClass: "apple-m4-max-64g", hwLabel: "  Unknown Hardware  " },
    );
    const arbCatScores = fc
      .option(
        fc.array(
          fc.tuple(
            fc.constantFrom(
              "instruction",
              "math",
              "os_linux",
              "os_macos",
              "vision_ocr",
              "vision_chart",
              "vision_struct",
              "vision_spatial",
              "vision_dev_multi",
              "ignored_custom",
            ),
            fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true }).map((r) => Number(r.toFixed(3))),
          ),
          { minLength: 1, maxLength: 3 },
        ),
        { nil: null },
      )
      .map((entries) => (entries ? Object.fromEntries(entries.map(([k, rate]) => [k, { passed: Math.round(rate * 10), total: 10, pass_rate: rate }])) : null));

    const arbSuite = fc.constantFrom(
      { suite: "zh-core", bundleVersion: "3.1.0" },
      { suite: "zh-vision", bundleVersion: "1.0.0" },
    );

    const arbSpeed = fc.option(fc.double({ min: 5, max: 200, noNaN: true, noDefaultInfinity: true }).map((n) => Number(n.toFixed(2))), { nil: null });
    const arbRate = fc.option(fc.double({ min: 0, max: 1, noNaN: true, noDefaultInfinity: true }).map((n) => Number(n.toFixed(3))), { nil: null });

    const arbOp = fc.oneof(
      fc.record({
        type: fc.constant("insert" as const), user: fc.constantFrom(...USERS), artifact: fc.constantFrom("model-a", "model-b"),
        suiteInfo: arbSuite,
        hw: arbHw, status: fc.constantFrom("pending", "approved", "rejected", "withdrawn"), binding: fc.constantFrom("catalog_matched", "unmatched_local"),
        speed: arbSpeed, passRate: arbRate, mem: fc.option(fc.integer({ min: 1_000_000, max: 50_000_000 }), { nil: null }),
        gpuMem: fc.option(fc.integer({ min: 1_000_000, max: 50_000_000 }), { nil: null }), lat: fc.option(fc.integer({ min: 50, max: 5000 }), { nil: null }), cats: arbCatScores,
      }),
      fc.record({
        type: fc.constant("update" as const), idx: fc.integer({ min: 0, max: 20 }), status: fc.constantFrom("pending", "approved", "rejected", "withdrawn"),
        hw: arbHw, binding: fc.constantFrom("catalog_matched", "unmatched_local"), speed: arbSpeed, passRate: arbRate, cats: arbCatScores,
      }),
      fc.record({ type: fc.constant("delete" as const), idx: fc.integer({ min: 0, max: 20 }) }),
      fc.record({ type: fc.constant("trust" as const), user: fc.constantFrom(...USERS), trust: fc.constantFrom("standard", "trusted", "blocked") }),
    );

    await fc.assert(
      fc.asyncProperty(fc.array(arbOp, { minLength: 1, maxLength: 22 }), async (ops) => {
        await resetDbState();
        const ids: number[] = [];
        let shaSeq = 1;

        for (const op of ops) {
          if (op.type === "insert") {
            const sha = (shaSeq++).toString(16).padStart(64, "0");
            const ins = await admin.query(
              `INSERT INTO public.benchmark_submissions (
                user_id, artifact_id, binding_confidence, engine, backend, suite, bundle_version, scorer_version,
                reasoning_mode, speed_metric, speed_tps, passed, total, pass_rate, peak_mem_bytes,
                peak_gpu_mem_bytes, latency_p50_ms, hardware_label, hardware_class,
                source_manifest_sha256, payload, status, reviewed_at, category_scores
              ) VALUES (
                $1, $2, $3, 'llama-cpp', 'metal', $16, $17, 'phase2.v3',
                'off', 'decode_tps', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, '{}'::jsonb, $14,
                CASE WHEN $14 = 'approved' THEN now() ELSE NULL END, $15::jsonb
              ) RETURNING id`,
              [
                op.user, op.artifact, op.binding, op.speed, op.passRate === null ? null : Math.round(op.passRate * 100),
                op.passRate === null ? null : 100, op.passRate, op.mem, op.gpuMem, op.lat, op.hw.hwLabel, op.hw.hwClass,
                sha, op.status, op.cats ? JSON.stringify(op.cats) : null, op.suiteInfo.suite, op.suiteInfo.bundleVersion,
              ],
            );
            ids.push(Number(ins.rows[0].id));
          } else if (op.type === "update" && ids.length > 0) {
            const targetId = ids[op.idx % ids.length]!;
            await admin.query(
              "UPDATE public.benchmark_submissions SET status=$2, hardware_class=$3, hardware_label=$4, binding_confidence=$5, speed_tps=$6, pass_rate=$7, category_scores=$8::jsonb WHERE id=$1",
              [targetId, op.status, op.hw.hwClass, op.hw.hwLabel, op.binding, op.speed, op.passRate, op.cats ? JSON.stringify(op.cats) : null],
            );
          } else if (op.type === "delete" && ids.length > 0) {
            const [targetId] = ids.splice(op.idx % ids.length, 1);
            await admin.query("DELETE FROM public.benchmark_submissions WHERE id = $1", [targetId]);
          } else if (op.type === "trust") {
            await admin.query("UPDATE public.user_profiles SET trust_level = $1 WHERE user_id = $2", [op.trust, op.user]);
          }
        }

        const cached = await runAs("anon", null, (c) =>
          c.query("SELECT * FROM public.public_community_aggregates ORDER BY artifact_id, hardware_class, engine, backend, suite, bundle_version, scorer_version, reasoning_mode, speed_metric"),
        );
        const live = await admin.query(REFERENCE_LIVE_AGG_SQL);

        expect(cached.rows.length).toBe(live.rows.length);
        for (let i = 0; i < live.rows.length; i += 1) {
          const c = cached.rows[i] as Record<string, unknown>;
          const l = live.rows[i] as Record<string, unknown>;
          for (const k of ["artifact_id", "hardware_class", "engine", "backend", "suite", "bundle_version", "scorer_version", "reasoning_mode", "speed_metric", "sample_count", "contributor_count"]) {
            expect(c[k]).toBe(l[k]);
          }
          for (const col of ["median_tps", "p25_tps", "p75_tps", "median_pass_rate", "median_peak_mem_bytes", "median_peak_gpu_mem_bytes", "median_latency_p50_ms"]) {
            expectFloatCloseOrNull(c[col] as number | null, l[col] as number | null);
          }
          const cCats = c.median_category_pass_rates as Record<string, number> | null;
          const lCats = l.median_category_pass_rates as Record<string, number> | null;
          if (lCats === null) expect(cCats).toBeNull();
          else {
            expect(cCats).not.toBeNull();
            expect(Object.keys(cCats!).sort()).toEqual(Object.keys(lCats).sort());
            for (const [k, v] of Object.entries(lCats)) expectFloatCloseOrNull(cCats![k] ?? null, v);
          }
        }
      }),
      { numRuns: 25 },
    );
  }, 60_000);
});

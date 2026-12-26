import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { Client } from "pg";
import { describe, expect, it } from "vitest";

import { runMigrations } from "@/db/migrate";
import {
  parseFeedbackTicket,
  redactSecretString,
  sanitizeDiagnostics,
} from "../supabase/functions/inferyard-feedback/validate";

const USER_A = "44444444-4444-4444-4444-444444444444";
const USER_B = "55555555-5555-5555-5555-555555555555";
const BLOCKED_USER = "66666666-6666-6666-6666-666666666666";

async function withEmbeddedPg(
  prefix: string,
  port: number,
  fn: (client: Client, connectionString: string) => Promise<void>,
) {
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
  const client = new Client({ connectionString });
  await client.connect();
  try {
    await fn(client, connectionString);
  } finally {
    await client.end();
    await pg.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

describe("inferyard-feedback edge validator & secret redaction", () => {
  it("strips control characters and normalizes line endings", () => {
    const ticket = parseFeedbackTicket({
      schema_version: "feedback-ticket.v1",
      source: "cli",
      category: "bug",
      title: "Crash\u0000 on\r\nstartup\u0007\tnow",
      description: "line1\r\nline2\u0000\u001B[31mred\u007F",
      error_code: "ERR_\u0007CRASH\nCODE",
    });

    expect(ticket.title).toBe("Crash on startup now");
    expect(ticket.description).toBe("line1\nline2[31mred");
    expect(ticket.error_code).toBe("ERR_CRASH CODE");
  });

  it("redacts Bearer, Basic, sk-, hf_, GitHub tokens, JWTs, URL creds, and sensitive keys in diagnostics", () => {
    const sampleJwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturePayload12345";
    const input = {
      stderr: [
        "Authorization: Bearer super_secret_token_123456",
        "Proxy-Authorization: Basic dXNlcjpwYXNzd29yZA==",
        "OPENAI_API_KEY=sk-proj-abcdef1234567890XYZ",
        "HF_TOKEN=hf_AbCdEfGhIjKlMnOpQrSt",
        "GH=ghp_1234567890abcdef1234567890",
        "PAT=github_pat_11AAAAAA0123456789abcdef_XYZ123",
        `JWT=${sampleJwt}`,
        "proxy=https://alice:s3cr3tPass@proxy.internal:8080/v1",
      ].join("\n"),
      headers: {
        Authorization: "anything-secret",
        api_key: "custom-local-key",
        "X-Request-Id": "req-42",
      },
      metrics: {
        max_tokens: 4096,
        tokens_per_second: 62.5,
      },
      nested: [{ password: "my-password", ok: true }],
    };

    const parsed = parseFeedbackTicket({
      schema_version: "feedback-ticket.v1",
      source: "studio",
      category: "bug",
      title: "Network failure",
      diagnostics: input,
    });

    const diag = parsed.diagnostics as Record<string, unknown>;
    const stderr = String(diag.stderr);
    expect(stderr).toContain("Bearer [REDACTED]");
    expect(stderr).toContain("Basic [REDACTED]");
    expect(stderr).toContain("https://[REDACTED]:[REDACTED]@proxy.internal:8080/v1");
    expect(stderr).not.toContain("super_secret_token");
    expect(stderr).not.toContain("dXNlcjpwYXNzd29yZA==");
    expect(stderr).not.toContain("sk-proj-");
    expect(stderr).not.toContain("hf_AbCd");
    expect(stderr).not.toContain("ghp_1234");
    expect(stderr).not.toContain("github_pat_");
    expect(stderr).not.toContain("signaturePayload12345");
    expect(stderr).not.toContain("s3cr3tPass");

    expect(diag.headers).toEqual({
      Authorization: "[REDACTED]",
      api_key: "[REDACTED]",
      "X-Request-Id": "req-42",
    });
    expect(diag.metrics).toEqual({
      max_tokens: 4096,
      tokens_per_second: 62.5,
    });
    expect(diag.nested).toEqual([{ password: "[REDACTED]", ok: true }]);
  });

  it("truncates deeply nested diagnostics safely and leaves plain strings intact", () => {
    expect(redactSecretString("normal log line: loaded 16 layers in 2.4s")).toBe(
      "normal log line: loaded 16 layers in 2.4s",
    );

    let deep: Record<string, unknown> = { leaf: "ok" };
    for (let i = 0; i < 20; i++) {
      deep = { child: deep };
    }
    const sanitized = sanitizeDiagnostics(deep);
    expect(JSON.stringify(sanitized)).toContain("[TRUNCATED]");
  });

  it("redacts non-string non-empty values under sensitive keys while preserving empty sentinels", () => {
    const parsed = parseFeedbackTicket({
      schema_version: "feedback-ticket.v1",
      source: "studio",
      category: "bug",
      title: "Sensitive non-string diagnostics",
      diagnostics: {
        authorization: ["CustomScheme super-secret-cred-123"],
        cookie: ["session_id=abc123secretcookie"],
        password: { raw: "MyP@ssw0rd2026!" },
        api_key: [123456, "plain-api-key-no-sk-prefix"],
        secret: 987654321,
        token: 0,
        client_secret: true,
        refresh_token: false,
        empty_vals: {
          password: "",
          api_key: "   ",
          token: null,
          cookie: [],
          secret: {},
        },
      },
    });

    expect(parsed.diagnostics).toEqual({
      authorization: "[REDACTED]",
      cookie: "[REDACTED]",
      password: "[REDACTED]",
      api_key: "[REDACTED]",
      secret: "[REDACTED]",
      token: "[REDACTED]",
      client_secret: "[REDACTED]",
      refresh_token: "[REDACTED]",
      empty_vals: {
        password: "",
        api_key: "   ",
        token: null,
        cookie: [],
        secret: {},
      },
    });
    const serialized = JSON.stringify(parsed.diagnostics);
    expect(serialized).not.toContain("super-secret-cred-123");
    expect(serialized).not.toContain("abc123secretcookie");
    expect(serialized).not.toContain("MyP@ssw0rd2026!");
    expect(serialized).not.toContain("plain-api-key-no-sk-prefix");
    expect(serialized).not.toContain("987654321");
  });

  it("blocks prototype pollution keys without mutating diagnostics prototypes", () => {
    const raw = JSON.parse(
      '{"schema_version":"feedback-ticket.v1","source":"web","category":"bug","title":"Proto","diagnostics":{"__proto__":{"polluted":true},"__proto__\\u0000":{"polluted2":true},"constructor":{"bad":1},"prototype":{"p":2},"nested":{"__proto__":{"deep":true},"ok":2},"safe":1}}',
    );
    const ticket = parseFeedbackTicket(raw);
    const diag = ticket.diagnostics as Record<string, unknown>;

    expect(Object.getPrototypeOf(diag)).toBe(Object.prototype);
    expect(diag.polluted).toBeUndefined();
    expect(diag.polluted2).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(diag, "__proto__")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(diag, "constructor")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(diag, "prototype")).toBe(false);

    const nested = diag.nested as Record<string, unknown>;
    expect(Object.getPrototypeOf(nested)).toBe(Object.prototype);
    expect(nested.deep).toBeUndefined();
    expect(diag).toEqual({ nested: { ok: 2 }, safe: 1 });
  });
});

describe("0010 & 0012 feedback migrations, RLS, Storage, RPCs & local Postgres compatibility", () => {
  it("enforces ingest rate limit, blocked check, strict RLS, Storage bucket/RLS, rollback RPC & attachments check", async () => {
    await withEmbeddedPg("website-feedback-rls-", 54533, async (admin, connectionString) => {
      await admin.query(`
        CREATE ROLE anon NOLOGIN;
        CREATE ROLE authenticated NOLOGIN;
        CREATE ROLE service_role NOLOGIN BYPASSRLS;
        GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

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
        GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
        GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated, service_role;

        CREATE SCHEMA storage;
        CREATE TABLE storage.buckets (
          id text PRIMARY KEY,
          name text NOT NULL,
          public boolean NOT NULL DEFAULT false,
          file_size_limit bigint,
          allowed_mime_types text[]
        );
        CREATE TABLE storage.objects (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          bucket_id text NOT NULL REFERENCES storage.buckets(id) ON DELETE CASCADE,
          name text NOT NULL
        );
        ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
        CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
          SELECT string_to_array(name, '/');
        $$;
        GRANT USAGE ON SCHEMA storage TO anon, authenticated, service_role;
        GRANT SELECT ON storage.objects TO authenticated;
        GRANT EXECUTE ON FUNCTION storage.foldername(text) TO anon, authenticated, service_role;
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
        `INSERT INTO auth.users (id) VALUES ($1), ($2), ($3)`,
        [USER_A, USER_B, BLOCKED_USER],
      );
      await admin.query(
        `INSERT INTO auth.identities (user_id, provider, provider_id, identity_data) VALUES
          ($1, 'github', 'gh-fb-1', '{"user_name":"alice","name":"Alice"}'::jsonb),
          ($2, 'github', 'gh-fb-2', '{"user_name":"bob","name":"Bob"}'::jsonb),
          ($3, 'github', 'gh-fb-3', '{"user_name":"blocked","name":"Blocked"}'::jsonb)`,
        [USER_A, USER_B, BLOCKED_USER],
      );
      await admin.query(`UPDATE public.user_profiles SET trust_level = 'blocked' WHERE user_id = $1`, [
        BLOCKED_USER,
      ]);

      const payload = (title: string) =>
        JSON.stringify({
          schema_version: "feedback-ticket.v1",
          source: "studio",
          category: "bug",
          title,
          description: "repro details",
          error_code: "ERR_TEST",
          app_version: "0.4.2",
          os_platform: "darwin-arm64",
          hardware_label: "M4 Max",
          hardware_class: "m4-max",
          diagnostics: { exit_code: 1 },
        });

      // Blocked user rejected with 403 account_blocked
      const blockedRes = await runAs("service_role", null, (c) =>
        c.query("SELECT public.ingest_feedback_ticket($1, $2::jsonb, 2) AS r", [
          BLOCKED_USER,
          payload("Blocked ticket"),
        ]),
      );
      expect(blockedRes.rows[0].r).toMatchObject({
        outcome: "error",
        error: "account_blocked",
        http_status: 403,
      });

      // User A ingests 2 tickets within hourly limit=2, 3rd returns 429 rate_limit_exceeded
      const t1 = await runAs("service_role", null, (c) =>
        c.query("SELECT public.ingest_feedback_ticket($1, $2::jsonb, 2) AS r", [USER_A, payload("First bug")]),
      );
      expect(t1.rows[0].r).toMatchObject({ outcome: "created", status: "open", http_status: 201 });
      const id1 = t1.rows[0].r.ticket_id as number;

      const t2 = await runAs("service_role", null, (c) =>
        c.query("SELECT public.ingest_feedback_ticket($1, $2::jsonb, 2) AS r", [USER_A, payload("Second bug")]),
      );
      const id2 = t2.rows[0].r.ticket_id as number;

      const t3 = await runAs("service_role", null, (c) =>
        c.query("SELECT public.ingest_feedback_ticket($1, $2::jsonb, 2) AS r", [USER_A, payload("Third bug")]),
      );
      expect(t3.rows[0].r).toMatchObject({
        outcome: "error",
        error: "rate_limit_exceeded",
        limit_per_hour: 2,
        http_status: 429,
      });

      // Deleting a ticket removes it physically without resetting the hourly rate limit (limit=10)
      const userBIds: number[] = [];
      for (let i = 1; i <= 10; i++) {
        const res = await runAs("service_role", null, (c) =>
          c.query("SELECT public.ingest_feedback_ticket($1, $2::jsonb, 10) AS r", [
            USER_B,
            payload(i === 1 ? "测".repeat(139) + "\u{20000}" : `Bob bug #${i}`),
          ]),
        );
        expect(res.rows[0].r).toMatchObject({ outcome: "created", status: "open", http_status: 201 });
        userBIds.push(res.rows[0].r.ticket_id as number);
      }
      const idB = userBIds[0];

      const overLimitBeforeDel = await runAs("service_role", null, (c) =>
        c.query("SELECT public.ingest_feedback_ticket($1, $2::jsonb, 10) AS r", [
          USER_B,
          payload("Bob bug #11 before delete"),
        ]),
      );
      expect(overLimitBeforeDel.rows[0].r).toMatchObject({
        outcome: "error",
        error: "rate_limit_exceeded",
        limit_per_hour: 10,
        http_status: 429,
      });

      const delBobOwn = await runAs("authenticated", USER_B, (c) =>
        c.query("SELECT public.delete_my_feedback_ticket($1) AS ok", [userBIds[9]]),
      );
      expect(delBobOwn.rows[0].ok).toBe(true);

      const deletedRowCheck = await admin.query(
        "SELECT count(*)::int AS c FROM public.feedback_tickets WHERE id = $1",
        [userBIds[9]],
      );
      expect(deletedRowCheck.rows[0].c).toBe(0);

      const overLimitAfterDel = await runAs("service_role", null, (c) =>
        c.query("SELECT public.ingest_feedback_ticket($1, $2::jsonb, 10) AS r", [
          USER_B,
          payload("Bob bug #11 after delete"),
        ]),
      );
      expect(overLimitAfterDel.rows[0].r).toMatchObject({
        outcome: "error",
        error: "rate_limit_exceeded",
        limit_per_hour: 10,
        http_status: 429,
      });

      // anon has zero privileges on tables and functions
      for (const q of [
        ["SELECT * FROM public.feedback_tickets", []],
        ["SELECT * FROM public.feedback_rate_events", []],
        ["SELECT public.close_my_feedback_ticket($1)", [id1]],
        ["SELECT public.delete_my_feedback_ticket($1)", [id1]],
        ["SELECT public.rollback_feedback_ticket($1, $2)", [USER_A, id1]],
      ] as const) {
        await expect(runAs("anon", null, (c) => c.query(q[0], [...q[1]]))).rejects.toThrow(/permission denied/);
      }

      // authenticated sees only own rows and has zero write/admin/rollback privileges
      for (const q of [
        ["SELECT * FROM public.feedback_rate_events", []],
        ["DELETE FROM public.feedback_rate_events", []],
        ["UPDATE public.feedback_tickets SET admin_reply = 'spoof' WHERE id = $1", [id1]],
        ["DELETE FROM public.feedback_tickets WHERE id = $1", [id1]],
        ["INSERT INTO public.feedback_tickets (user_id, source, category, title) VALUES ($1, 'web', 'bug', 'direct')", [USER_A]],
        ["SELECT public.admin_feedback_counts()", []],
        ["SELECT public.rollback_feedback_ticket($1, $2)", [USER_A, id1]],
      ] as const) {
        await expect(runAs("authenticated", USER_A, (c) => c.query(q[0], [...q[1]]))).rejects.toThrow(/permission denied/);
      }
      const aRows = await runAs("authenticated", USER_A, (c) =>
        c.query("SELECT id::int, title FROM public.feedback_tickets ORDER BY id"),
      );
      expect(aRows.rows.map((r) => r.id)).toEqual([id1, id2]);

      // Cross-user close/delete blocked; owner close & delete succeed
      await expect(
        runAs("authenticated", USER_B, (c) => c.query("SELECT public.close_my_feedback_ticket($1)", [id1])),
      ).rejects.toThrow(/not_found_or_forbidden/);

      const closed = await runAs("authenticated", USER_A, (c) =>
        c.query("SELECT public.close_my_feedback_ticket($1) AS st", [id1]),
      );
      expect(closed.rows[0].st).toBe("closed");

      const delOther = await runAs("authenticated", USER_B, (c) =>
        c.query("SELECT public.delete_my_feedback_ticket($1) AS ok", [id2]),
      );
      expect(delOther.rows[0].ok).toBe(false);

      const delOwn = await runAs("authenticated", USER_A, (c) =>
        c.query("SELECT public.delete_my_feedback_ticket($1) AS ok", [id2]),
      );
      expect(delOwn.rows[0].ok).toBe(true);

      // service_role counts reflect 9 open (Bob, after deleting 1 of 10) and 1 closed (Alice #id1)
      const countsRes = await runAs("service_role", null, (c) =>
        c.query("SELECT public.admin_feedback_counts() AS counts"),
      );
      expect(countsRes.rows[0].counts).toEqual({
        open: 9,
        investigating: 0,
        resolved: 0,
        closed: 1,
      });

      // Expired rate events (> 1h old) are pruned automatically and allow fresh submissions
      await admin.query(
        "UPDATE public.feedback_rate_events SET created_at = now() - interval '2 hours' WHERE user_id = $1",
        [USER_A],
      );
      const afterWindow = await runAs("service_role", null, (c) =>
        c.query("SELECT public.ingest_feedback_ticket($1, $2::jsonb, 2) AS r", [
          USER_A,
          payload("After 1h window"),
        ]),
      );
      expect(afterWindow.rows[0].r).toMatchObject({ outcome: "created", status: "open", http_status: 201 });
      const rateEventsRemaining = await admin.query(
        "SELECT count(*)::int AS c FROM public.feedback_rate_events WHERE user_id = $1",
        [USER_A],
      );
      expect(rateEventsRemaining.rows[0].c).toBe(1);

      // 0012: private feedback-attachments bucket, owner-only Storage SELECT RLS, attachments CHECK & rollback RPC
      const bucketRow = await admin.query(
        "SELECT id, public, file_size_limit::int AS lim, allowed_mime_types FROM storage.buckets WHERE id = 'feedback-attachments'",
      );
      expect(bucketRow.rows[0]).toEqual({
        id: "feedback-attachments",
        public: false,
        lim: 5242880,
        allowed_mime_types: ["image/png", "image/jpeg", "image/webp"],
      });

      await admin.query(
        `INSERT INTO storage.objects (bucket_id, name) VALUES
          ('feedback-attachments', $1),
          ('feedback-attachments', $2)`,
        [`${USER_A}/${id1}/shot.png`, `${USER_B}/${idB}/shot.png`],
      );
      const userAStorage = await runAs("authenticated", USER_A, (c) =>
        c.query("SELECT name FROM storage.objects ORDER BY name"),
      );
      expect(userAStorage.rows.map((r) => r.name)).toEqual([`${USER_A}/${id1}/shot.png`]);

      // attachments default [] and CHECK constraint (must be array with length <= 3)
      const defaultAtt = await admin.query(
        "SELECT attachments FROM public.feedback_tickets WHERE id = $1",
        [id1],
      );
      expect(defaultAtt.rows[0].attachments).toEqual([]);
      await expect(
        admin.query("UPDATE public.feedback_tickets SET attachments = '{}'::jsonb WHERE id = $1", [id1]),
      ).rejects.toThrow(/feedback_tickets_attachments_array_check/);
      await expect(
        admin.query(
          "UPDATE public.feedback_tickets SET attachments = '[1,2,3,4]'::jsonb WHERE id = $1",
          [id1],
        ),
      ).rejects.toThrow(/feedback_tickets_attachments_array_check/);

      // legacy delete_my_feedback_ticket rejects tickets with attachments and leaves the row intact
      const sampleAtt = [{ path: `${USER_A}/${id1}/shot.png`, filename: "shot.png", content_type: "image/png", size_bytes: 123, width: 100, height: 100 }];
      await admin.query("UPDATE public.feedback_tickets SET attachments = $2::jsonb WHERE id = $1", [id1, JSON.stringify(sampleAtt)]);
      await expect(runAs("authenticated", USER_A, (c) => c.query("SELECT public.delete_my_feedback_ticket($1)", [id1]))).rejects.toThrow(/attachments_require_edge_delete/);
      const stillIntact = await admin.query("SELECT count(*)::int AS c FROM public.feedback_tickets WHERE id = $1", [id1]);
      expect(stillIntact.rows[0].c).toBe(1);

      // rollback_feedback_ticket is service_role-only and refunds ticket + latest rate event
      const wrongOwnerRollback = await runAs("service_role", null, (c) =>
        c.query("SELECT public.rollback_feedback_ticket($1, $2) AS ok", [USER_B, id1]),
      );
      expect(wrongOwnerRollback.rows[0].ok).toBe(false);

      const rbTicket = await runAs("service_role", null, (c) =>
        c.query("SELECT public.ingest_feedback_ticket($1, $2::jsonb, 2) AS r", [
          USER_A,
          payload("Will rollback"),
        ]),
      );
      const rbId = rbTicket.rows[0].r.ticket_id as number;
      const beforeRbRate = await admin.query(
        "SELECT count(*)::int AS c FROM public.feedback_rate_events WHERE user_id = $1",
        [USER_A],
      );
      const rolledBack = await runAs("service_role", null, (c) =>
        c.query("SELECT public.rollback_feedback_ticket($1, $2) AS ok", [USER_A, rbId]),
      );
      expect(rolledBack.rows[0].ok).toBe(true);
      const afterRbTicket = await admin.query(
        "SELECT count(*)::int AS c FROM public.feedback_tickets WHERE id = $1",
        [rbId],
      );
      const afterRbRate = await admin.query(
        "SELECT count(*)::int AS c FROM public.feedback_rate_events WHERE user_id = $1",
        [USER_A],
      );
      expect(afterRbTicket.rows[0].c).toBe(0);
      expect(afterRbRate.rows[0].c).toBe((beforeRbRate.rows[0].c as number) - 1);

      // Deleting auth user cascades feedback_tickets and feedback_rate_events
      await admin.query("DELETE FROM auth.users WHERE id = $1", [USER_B]);
      const bobLeft = await admin.query("SELECT count(*)::int AS c FROM public.feedback_tickets WHERE id = $1", [idB]);
      expect(bobLeft.rows[0].c).toBe(0);
      const bobRateLeft = await admin.query(
        "SELECT count(*)::int AS c FROM public.feedback_rate_events WHERE user_id = $1",
        [USER_B],
      );
      expect(bobRateLeft.rows[0].c).toBe(0);
    });
  }, 45_000);

  it("migrates cleanly on plain local embedded Postgres without Supabase roles or auth schema", async () => {
    await withEmbeddedPg("website-feedback-plain-", 54534, async (client, connectionString) => {
      await runMigrations(connectionString, path.resolve("drizzle"));
      const checkTable = await client.query(
        "SELECT to_regclass('public.feedback_tickets') AS tickets, to_regclass('public.feedback_rate_events') AS rate_events, to_regprocedure('public.rollback_feedback_ticket(uuid,bigint)') AS rb_fn",
      );
      expect(checkTable.rows[0].tickets).toBe("feedback_tickets");
      expect(checkTable.rows[0].rate_events).toBe("feedback_rate_events");
      expect(checkTable.rows[0].rb_fn).toContain("rollback_feedback_ticket");
    });
  }, 45_000);
});

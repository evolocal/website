import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { Client } from "pg";
import { describe, expect, it } from "vitest";

import { canonicalizeUrl as appCanonicalizeUrl, sha1 as appSha1 } from "@/modules/ingest/normalize";
import { toSearchField as appToSearchField } from "@/modules/search/tokenize";
import {
  canonicalizeUrl,
  sha1Hex,
  toSearchField,
  validateFeedItemEdit,
  validateSourceInput,
  validateToolInput,
} from "../supabase/functions/admin-api/helpers";
import {
  isWorkflowDispatchConfigured,
  triggerGitHubWorkflow,
} from "../supabase/functions/admin-api/workflows";

const ADMIN_USER_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const NORMAL_USER_ID = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

describe("admin-api helpers & workflow dispatch", () => {
  it("matches app tokenize, canonicalizeUrl, and sha1 behavior", async () => {
    const sampleText = "Ollama 本地大模型推理引擎 v0.9";
    expect(toSearchField(sampleText)).toBe(appToSearchField(sampleText));

    const urls = [
      "https://github.com/ollama/ollama/?utm_source=x&b=2&a=1#readme",
      "https://youtu.be/dQw4w9WgXcQ?si=abc",
      "http://arxiv.org/pdf/2501.01234v2",
    ];
    for (const u of urls) {
      expect(canonicalizeUrl(u)).toBe(appCanonicalizeUrl(u));
    }
    expect(await sha1Hex("https://example.com/a")).toBe(appSha1("https://example.com/a"));
  });

  it("validates tool, source, and feed item inputs with clear fieldErrors", () => {
    expect(validateToolInput({}).ok).toBe(false);
    const validTool = validateToolInput({
      slug: "ollama-test",
      name: "Ollama",
      tagline: "一行命令在本机跑开源模型",
      summary: "这是一个超过四十个字的本地大模型运行工具简介，用于在个人电脑上一键拉取并运行开源大模型。",
      bestFor: "想快速在本地跑模型的开发者",
      highlights: ["一行命令拉取模型", "内置兼容 API 服务", "跨平台开箱即用"],
      category: "inference",
      platforms: ["macos", "linux"],
      license: "MIT",
      isOpenSource: true,
      pricing: "open",
      hardware: "cpu",
      websiteUrl: "https://ollama.com",
      repoUrl: "https://github.com/ollama/ollama",
    });
    expect(validTool.ok).toBe(true);

    const querySourceMissingQuery = validateSourceInput({
      name: "HN Local AI",
      type: "hn_query",
      trust: "community",
    });
    expect(querySourceMissingQuery.ok).toBe(false);
    if (!querySourceMissingQuery.ok) {
      expect(querySourceMissingQuery.fieldErrors.query).toBeDefined();
    }

    const validFeedEdit = validateFeedItemEdit({
      titleZh: "中文标题",
      summaryZh: "中文导读",
      url: "https://example.com/post",
      itemType: "blog",
      isFeatured: true,
    });
    expect(validFeedEdit.ok).toBe(true);
  });

  it("dispatches deploy and ingest workflows on main only", async () => {
    expect(isWorkflowDispatchConfigured({})).toBe(false);
    expect(
      isWorkflowDispatchConfigured({
        GITHUB_DEPLOY_TOKEN: "ghp_test",
        GITHUB_DEPLOY_REPO: "sunny0826/local-ai",
      }),
    ).toBe(true);

    const rejected = await triggerGitHubWorkflow("deploy", {
      GITHUB_DEPLOY_TOKEN: "ghp_test",
      GITHUB_DEPLOY_REPO: "sunny0826/local-ai",
      GITHUB_DEPLOY_REF: "dev",
    });
    expect(rejected.ok).toBe(false);

    let capturedUrl = "";
    let capturedBody = "";
    const res = await triggerGitHubWorkflow(
      "ingest",
      {
        GITHUB_DEPLOY_TOKEN: "ghp_test",
        GITHUB_DEPLOY_REPO: "sunny0826/local-ai",
      },
      { forceDeploy: true },
      async (input, init) => {
        capturedUrl = String(input);
        capturedBody = String(init?.body ?? "");
        return new Response(null, { status: 204 });
      },
    );
    expect(res.ok).toBe(true);
    expect(capturedUrl).toContain("/workflows/ingest-and-deploy.yml/dispatches");
    expect(JSON.parse(capturedBody)).toEqual({ ref: "main", inputs: { force_deploy: "true" } });
  });
});

describe("0004_admin_github_auth migration, whitelist RLS & admin RPCs", () => {
  it("enforces admin_github_accounts isolation, am_i_admin(), and triage queue ordering", async () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "website-admin-auth-"));
    const port = 54531;
    const pg = new EmbeddedPostgres({
      databaseDir: dataDir,
      user: "postgres",
      password: "postgres",
      port,
      persistent: false,
    });

    await pg.initialise();
    await pg.start();
    const admin = new Client({ connectionString: `postgres://postgres:postgres@127.0.0.1:${port}/postgres` });
    await admin.connect();

    try {
      await admin.query(`
        CREATE ROLE anon NOLOGIN;
        CREATE ROLE authenticated NOLOGIN;
        CREATE ROLE service_role NOLOGIN BYPASSRLS;
        GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

        CREATE SCHEMA auth;
        CREATE TABLE auth.users (id uuid PRIMARY KEY);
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
      `);

      const migrations = fs
        .readdirSync(path.resolve("drizzle"))
        .filter((file) => file.endsWith(".sql"))
        .sort();
      const applyMigrationFile = async (file: string) => {
        const sqlText = fs.readFileSync(path.resolve("drizzle", file), "utf8");
        const statements = sqlText.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean);
        for (const stmt of statements) {
          await admin.query(stmt);
        }
      };

      for (const file of migrations) {
        if (file === "0014_remove_topics.sql") {
          // Seed pre-0014 sources to verify min_score adjusts by topic_hints length before dropping the column.
          await admin.query(`
            INSERT INTO public.sources (name, type, query, trust, topic_hints, min_score)
            VALUES
              ('Pre-0014 arXiv default', 'arxiv_query', 'abs:GGUF', 'community', '["inference-engines"]'::jsonb, 7),
              ('Pre-0014 custom multi-hint', 'arxiv_query', 'abs:quant', 'community', '["quantization-formats","hardware-guide"]'::jsonb, 9),
              ('Pre-0014 RSS no hints', 'rss', NULL, 'editorial', '[]'::jsonb, 4),
              ('Pre-0014 null threshold', 'hn_query', 'ollama', 'community', '["inference-engines"]'::jsonb, NULL)
          `);
        }
        await applyMigrationFile(file);
      }

      const migratedThresholds = await admin.query(`
        SELECT name, min_score FROM public.sources WHERE name LIKE 'Pre-0014 %' ORDER BY name
      `);
      expect(migratedThresholds.rows).toEqual([
        { name: "Pre-0014 RSS no hints", min_score: 4 },
        { name: "Pre-0014 arXiv default", min_score: 6 },
        { name: "Pre-0014 custom multi-hint", min_score: 7 },
        { name: "Pre-0014 null threshold", min_score: null },
      ]);
      await admin.query(`DELETE FROM public.sources WHERE name LIKE 'Pre-0014 %'`);

      // 0. Verify 0014_remove_topics removed topics table, RPC, and topic columns
      const removedChecks = await admin.query(`
        SELECT
          to_regclass('public.topics') AS topics_table,
          to_regprocedure('public.admin_next_topic_sort_order()') AS topic_sort_fn,
          (SELECT count(*)::int FROM information_schema.columns
            WHERE table_schema = 'public'
              AND (
                (table_name = 'tools' AND column_name = 'topic_slugs') OR
                (table_name = 'feed_items' AND column_name = 'topic_slugs') OR
                (table_name = 'sources' AND column_name = 'topic_hints')
              )) AS leftover_cols
      `);
      expect(removedChecks.rows[0]).toEqual({
        topics_table: null,
        topic_sort_fn: null,
        leftover_cols: 0,
      });

      // 1. Seeded sunny0826 admin exists
      const seeded = await admin.query(
        `SELECT github_id, github_login, enabled FROM public.admin_github_accounts WHERE github_id = '24563928'`,
      );
      expect(seeded.rows).toEqual([{ github_id: "24563928", github_login: "sunny0826", enabled: true }]);

      // 2. Create two GitHub users: sunny0826 (24563928) and regular user (99999999)
      await admin.query(`INSERT INTO auth.users (id) VALUES ($1), ($2)`, [ADMIN_USER_ID, NORMAL_USER_ID]);
      await admin.query(
        `INSERT INTO auth.identities (user_id, provider, provider_id, identity_data) VALUES
          ($1, 'github', '24563928', '{"user_name":"sunny0826","full_name":"Xudong Guo"}'::jsonb),
          ($2, 'github', '99999999', '{"user_name":"regular-dev","full_name":"Regular Dev"}'::jsonb)`,
        [ADMIN_USER_ID, NORMAL_USER_ID],
      );

      // 3. Authenticated cannot read admin_github_accounts or call admin_queue_counts()
      await admin.query(`BEGIN`);
      await admin.query(`SET LOCAL ROLE authenticated`);
      await admin.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [ADMIN_USER_ID]);
      await expect(admin.query(`SELECT * FROM public.admin_github_accounts`)).rejects.toThrow(/permission denied/);
      await admin.query(`ROLLBACK`);

      await admin.query(`BEGIN`);
      await admin.query(`SET LOCAL ROLE authenticated`);
      await admin.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [ADMIN_USER_ID]);
      await expect(admin.query(`SELECT public.admin_queue_counts()`)).rejects.toThrow(/permission denied/);
      await admin.query(`ROLLBACK`);

      // 4. am_i_admin() returns true for sunny0826, false for regular-dev, false for anon
      await admin.query(`BEGIN`);
      await admin.query(`SET LOCAL ROLE authenticated`);
      await admin.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [ADMIN_USER_ID]);
      const isAdminRes = await admin.query(`SELECT public.am_i_admin() AS ok`);
      expect(isAdminRes.rows[0].ok).toBe(true);
      await admin.query(`COMMIT`);

      await admin.query(`BEGIN`);
      await admin.query(`SET LOCAL ROLE authenticated`);
      await admin.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [NORMAL_USER_ID]);
      const isRegularRes = await admin.query(`SELECT public.am_i_admin() AS ok`);
      expect(isRegularRes.rows[0].ok).toBe(false);
      await admin.query(`COMMIT`);

      await admin.query(`BEGIN`);
      await admin.query(`SET LOCAL ROLE anon`);
      await expect(admin.query(`SELECT public.am_i_admin()`)).rejects.toThrow(/permission denied/);
      await admin.query(`ROLLBACK`);

      // 5. Verify triage ordering in admin_list_queue_items()
      const srcRes = await admin.query(
        `INSERT INTO public.sources (name, type, url, trust) VALUES ('Test RSS', 'rss', 'https://example.com/rss', 'official') RETURNING id`,
      );
      const sourceId = srcRes.rows[0].id as number;
      await admin.query(
        `INSERT INTO public.feed_items (source_id, external_id, url, canonical_url, dedupe_key, title, item_type, score, status, raw) VALUES
          ($1, 'e1', 'https://example.com/1', 'https://example.com/1', 'd1', 'Reject item', 'blog', 9, 'pending', '{"triage":{"verdict":"reject"}}'::jsonb),
          ($1, 'e2', 'https://example.com/2', 'https://example.com/2', 'd2', 'Untriaged item', 'blog', 8, 'pending', '{}'::jsonb),
          ($1, 'e3', 'https://example.com/3', 'https://example.com/3', 'd3', 'Maybe item', 'blog', 5, 'pending', '{"triage":{"verdict":"maybe"}}'::jsonb),
          ($1, 'e4', 'https://example.com/4', 'https://example.com/4', 'd4', 'Approve item', 'blog', 3, 'pending', '{"triage":{"verdict":"approve"}}'::jsonb)`,
        [sourceId],
      );

      const queueRes = await admin.query(`SELECT public.admin_list_queue_items('pending', 1, 20, NULL, NULL, NULL) AS res`);
      const items = queueRes.rows[0].res.items as Array<{ id: number; title: string }>;
      expect(items.map((r) => r.title)).toEqual(["Approve item", "Maybe item", "Untriaged item", "Reject item"]);
      expect(items[0]).not.toHaveProperty("topic_slugs");

      const itemRes = await admin.query(`SELECT public.admin_get_queue_item($1) AS item`, [items[0]!.id]);
      expect(itemRes.rows[0].item.title).toBe("Approve item");
      expect(itemRes.rows[0].item).not.toHaveProperty("topic_slugs");

      await admin.query(`BEGIN`);
      await admin.query(`SET LOCAL ROLE authenticated`);
      await expect(admin.query(`SELECT public.admin_list_queue_items('pending', 1, 20, NULL, NULL, NULL)`)).rejects.toThrow(/permission denied/);
      await admin.query(`ROLLBACK`);

      await admin.query(`BEGIN`);
      await admin.query(`SET LOCAL ROLE authenticated`);
      await expect(admin.query(`SELECT public.admin_get_queue_item($1)`, [items[0]!.id])).rejects.toThrow(/permission denied/);
      await admin.query(`ROLLBACK`);

      const countsRes = await admin.query(`SELECT public.admin_queue_counts() AS counts`);
      expect(countsRes.rows[0].counts).toEqual({ pending: 4, approved: 0, rejected: 0, archived: 0 });
    } finally {
      await admin.end();
      await pg.stop();
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  }, 60_000);
});

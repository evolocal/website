import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { count, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import EmbeddedPostgres from "embedded-postgres";
import { Pool, type PoolClient } from "pg";
import { describe, expect, it } from "vitest";

import * as schema from "@/db/schema";
import { runMigrations } from "@/db/migrate";
import { loadSeedBundle, parseSeedArgs, runSeed } from "@/modules/content/seed-runner";
import { renderSeedApplySql, renderSeedPreviewSql } from "@/modules/content/seed-sql";
import { importTools } from "../../scripts/import-drafts";

const SEED_DIR = path.join(process.cwd(), "content/seed");
const MIGRATIONS_DIR = path.join(process.cwd(), "drizzle");

describe("seed-runner CLI 参数与离线校验", () => {
  it("拒绝未知参数以防止拼错 --dry-run 误写库", () => {
    expect(parseSeedArgs(["--update", "--prune", "--dry-run"])).toEqual({
      update: true,
      prune: true,
      dryRun: true,
      emitSql: false,
      sqlOut: null,
      help: false,
    });
    expect(parseSeedArgs(["--update", "--prune", "--out=/tmp/seed-sync.sql"])).toEqual({
      update: true,
      prune: true,
      dryRun: false,
      emitSql: true,
      sqlOut: "/tmp/seed-sync.sql",
      help: false,
    });
    expect(() => parseSeedArgs(["--dryrun"])).toThrow(/未知参数/);
    expect(() => parseSeedArgs(["--update", "--force"])).toThrow(/未知参数/);
    expect(() => parseSeedArgs(["--out"])).toThrow(/必须跟/);
  });

  it("在开启数据库连接前校验全量种子内容", () => {
    const bundle = loadSeedBundle(SEED_DIR);
    expect(bundle.tools.length).toBe(88);
    expect(bundle.sources.length).toBe(31);
    expect(bundle.tools.some((tool) => tool.slug === "inferyard")).toBe(true);
  });

  it("重复导入已分片分类草稿时清理旧分片、自动分片并通过种子预演校验", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "website-draft-import-"));
    try {
      const seedCopy = path.join(tempRoot, "seed");
      const draftsDir = path.join(tempRoot, "drafts");
      fs.cpSync(SEED_DIR, seedCopy, { recursive: true });
      fs.mkdirSync(draftsDir, { recursive: true });

      const toolsOutDir = path.join(seedCopy, "tools");
      const readCategoryTools = (category: string) =>
        fs
          .readdirSync(toolsOutDir)
          .filter((name) => new RegExp(`^${category}(?:-\\d+)?\\.json$`).test(name))
          .sort()
          .flatMap((name) => (JSON.parse(fs.readFileSync(path.join(toolsOutDir, name), "utf8")) as { tools: unknown[] }).tools);

      const avTools = readCategoryTools("av");
      const resourceTools = readCategoryTools("resources");
      expect(avTools.length).toBeGreaterThan(8);
      expect(resourceTools.length).toBeGreaterThan(0);

      fs.writeFileSync(
        path.join(draftsDir, "tools.av.json"),
        `${JSON.stringify({ category: "av", tools: avTools }, null, 2)}\n`,
        "utf8",
      );
      fs.writeFileSync(
        path.join(draftsDir, "tools.resources.json"),
        `${JSON.stringify({ category: "resources", tools: resourceTools }, null, 2)}\n`,
        "utf8",
      );

      const result = importTools(draftsDir, toolsOutDir);
      expect(result.accepted).toBe(avTools.length + resourceTools.length);
      expect(result.rejected).toBe(0);
      expect(result.writtenFiles.length).toBeGreaterThanOrEqual(4);
      expect(fs.existsSync(path.join(toolsOutDir, "av.json"))).toBe(false);

      const bundle = loadSeedBundle(seedCopy);
      expect(bundle.tools.length).toBe(88);
      expect(bundle.tools.some((tool) => tool.category === "resources" && tool.slug === "inferyard")).toBe(true);
      expect(renderSeedPreviewSql(bundle, { prune: true })).toContain("seed_tools");
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("seed-sql 正确处理空工具列表预演，并拒绝非安全整数与 NUL 字节", () => {
    const emptyPreviewPrune = renderSeedPreviewSql({ sources: [], tools: [] }, { prune: true });
    expect(emptyPreviewPrune).toContain("SELECT NULL::text WHERE FALSE");
    expect(emptyPreviewPrune).not.toContain("VALUES\n)");

    const emptyPreviewNoPrune = renderSeedPreviewSql({ sources: [], tools: [] }, { prune: false });
    expect(emptyPreviewNoPrune).toContain("SELECT NULL::text WHERE FALSE");

    const baseSource = {
      name: "Valid Source",
      type: "rss" as const,
      url: "https://example.com/feed.xml",
      trust: "official" as const,
      autoApprove: false,
    };

    for (const badInt of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 12.5, 1e30]) {
      expect(() =>
        renderSeedApplySql(
          { sources: [{ ...baseSource, minScore: badInt }], tools: [] },
          { update: true, prune: false },
        ),
      ).toThrow(/整数字段非法/);
    }

    expect(() =>
      renderSeedApplySql(
        { sources: [{ ...baseSource, name: "Bad\u0000Name" }], tools: [] },
        { update: true, prune: false },
      ),
    ).toThrow(/NUL/);

    expect(() =>
      renderSeedPreviewSql(
        {
          sources: [],
          tools: [
            {
              slug: "bad\u0000slug",
              name: "Bad",
              tagline: "Tag",
              summary: "Summary",
              bestFor: "Test",
              highlights: [],
              category: "agent",
              platforms: ["linux"],
              license: "MIT",
              isOpenSource: true,
              pricing: "open",
              hardware: "cpu",
              websiteUrl: "https://example.com",
              featured: false,
              published: true,
              searchTitle: "",
              searchBody: "",
            },
          ],
        },
        { prune: false },
      ),
    ).toThrow(/NUL/);
  });
});

describe("seed-runner Postgres 事务同步、--dry-run 与 --prune 核验", () => {
  it(
    "dry-run 不落库，--update --prune 单事务原子清理旧工具并保留其他业务表数据",
    async () => {
      const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "website-seed-runner-"));
      const port = 55440 + Math.floor(Math.random() * 400);
      const pg = new EmbeddedPostgres({
        databaseDir: dataDir,
        user: "postgres",
        password: "postgres",
        port,
        persistent: false,
      });

      await pg.initialise();
      await pg.start();
      await pg.createDatabase("seed_test");
      const url = `postgres://postgres:postgres@127.0.0.1:${port}/seed_test`;
      // pg-pool.end() resolves before underlying client.end() sockets finish closing,
      // which races with pg.stop() and triggers an unhandled 57P01 error on idle clients.
      const pool = new Pool({ connectionString: url, max: 2 });
      const activeClients = new Set<PoolClient>();
      let notifyDrained: (() => void) | null = null;
      pool.on("connect", (client) => {
        activeClients.add(client);
      });
      pool.on("remove", (client) => {
        activeClients.delete(client);
        if (activeClients.size === 0) notifyDrained?.();
      });
      pool.on("error", (error) => {
        if (!pool.ending || (error as { code?: string }).code !== "57P01") throw error;
      });
      const db = drizzle({ client: pool, schema });

      try {
        await runMigrations(url, MIGRATIONS_DIR);

        const [source] = await db
          .insert(schema.sources)
          .values({
            name: "测试来源",
            type: "rss",
            url: "https://example.com/feed.xml",
            trust: "official",
          })
          .returning({ id: schema.sources.id });

        await db.insert(schema.feedItems).values({
          sourceId: source!.id,
          externalId: "ext-1",
          url: "https://example.com/post-1",
          canonicalUrl: "https://example.com/post-1",
          dedupeKey: "dedupe-1",
          title: "已有动态不应受 seed prune 影响",
          itemType: "blog",
          status: "approved",
        });

        await db.insert(schema.tools).values([
          {
            slug: "tabby",
            name: "Tabby (stale)",
            tagline: "已归档的旧条目",
            summary: "用于在测试中验证 --prune 能够精准清理不在当前种子目录中的旧条目。",
            bestFor: "测试",
            category: "agent",
            license: "Apache-2.0",
            isOpenSource: true,
            pricing: "open",
            hardware: "gpu",
            websiteUrl: "https://example.com/tabby",
          },
          {
            slug: "gguf",
            name: "GGUF (stale)",
            tagline: "已移除的文件格式条目",
            summary: "用于在测试中验证 --prune 能够精准清理不在当前种子目录中的旧条目。",
            bestFor: "测试",
            category: "models",
            license: "MIT",
            isOpenSource: true,
            pricing: "open",
            hardware: "none",
            websiteUrl: "https://example.com/gguf",
          },
        ]);

        const bundle = loadSeedBundle(SEED_DIR);

        const dryReport = await runSeed(db, bundle, { update: true, prune: true, dryRun: true });
        expect(dryReport.dryRun).toBe(true);
        expect(dryReport.verified).toBeNull();
        expect(dryReport.tools.pruned).toEqual(["gguf", "tabby"]);
        expect(dryReport.tools.added).toContain("inferyard");

        const [countAfterDryRun] = await db.select({ n: count() }).from(schema.tools);
        expect(countAfterDryRun?.n).toBe(2);

        const applyReport = await runSeed(db, bundle, { update: true, prune: true, dryRun: false });
        expect(applyReport.dryRun).toBe(false);
        expect(applyReport.tools.pruned).toEqual(["gguf", "tabby"]);
        expect(applyReport.tools.added).toContain("inferyard");
        expect(applyReport.verified?.toolCount).toBe(bundle.tools.length);

        const remainingTabby = await db
          .select({ slug: schema.tools.slug })
          .from(schema.tools)
          .where(eq(schema.tools.slug, "tabby"));
        expect(remainingTabby).toEqual([]);

        const inferyardRows = await db
          .select({ slug: schema.tools.slug, featured: schema.tools.featured })
          .from(schema.tools)
          .where(eq(schema.tools.slug, "inferyard"));
        expect(inferyardRows).toEqual([{ slug: "inferyard", featured: true }]);

        const [feedCount] = await db.select({ n: count() }).from(schema.feedItems);
        expect(feedCount?.n).toBe(1);

        // 验证通过 --out / --emit-sql 生成的只读预演 SQL 与单事务同步 SQL 在真实 Postgres 中完全可执行。
        await db.insert(schema.tools).values({
          slug: "legacy-tool",
          name: "Legacy Tool",
          tagline: "验证生成的 SQL 预演与清理",
          summary: "用于验证供 npx supabase db query 执行的预演 SQL 与单事务同步 SQL。",
          bestFor: "测试",
          category: "agent",
          license: "MIT",
          isOpenSource: true,
          pricing: "open",
          hardware: "cpu",
          websiteUrl: "https://example.com/legacy",
        });

        const previewSql = renderSeedPreviewSql(bundle, { prune: true });
        const previewRows = await pool.query<{ target: string; action: string; slug: string }>(previewSql);
        expect(previewRows.rows).toContainEqual({
          target: "tools",
          action: "prune",
          slug: "legacy-tool",
        });

        const applySql = renderSeedApplySql(bundle, { update: true, prune: true });
        await pool.query(applySql);

        const [afterSqlToolCount] = await db.select({ n: count() }).from(schema.tools);
        expect(afterSqlToolCount?.n).toBe(bundle.tools.length);
        const remainingLegacy = await db
          .select({ slug: schema.tools.slug })
          .from(schema.tools)
          .where(eq(schema.tools.slug, "legacy-tool"));
        expect(remainingLegacy).toEqual([]);

        const emptyPreviewSql = renderSeedPreviewSql({ sources: [], tools: [] }, { prune: true });
        const emptyPreviewRows = await pool.query<{ target: string; action: string; slug: string }>(emptyPreviewSql);
        expect(emptyPreviewRows.rows.length).toBe(bundle.tools.length);
        expect(emptyPreviewRows.rows.every((row) => row.action === "prune")).toBe(true);

        const emptyPreviewAddOnly = renderSeedPreviewSql({ sources: [], tools: [] }, { prune: false });
        const emptyAddRows = await pool.query(emptyPreviewAddOnly);
        expect(emptyAddRows.rows).toEqual([]);
      } finally {
        await pool.end();
        if (activeClients.size > 0) {
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, 2_000);
            notifyDrained = () => {
              clearTimeout(timer);
              resolve();
            };
          });
        }
        await pg.stop();
        fs.rmSync(dataDir, { recursive: true, force: true });
      }
    },
    30_000,
  );
});

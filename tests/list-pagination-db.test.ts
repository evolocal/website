import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const DRIZZLE_DIR = path.join(process.cwd(), "drizzle");

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close(() => reject(new Error("failed to allocate free port")));
        return;
      }
      const { port } = addr;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

describe("0020_list_pagination_and_stability migration on real PostgreSQL", () => {
  let tempDir = "";
  let postgres: EmbeddedPostgres | null = null;
  let pool: Pool | null = null;

  beforeAll(async () => {
    tempDir = mkdtempSync(path.join(tmpdir(), "evolocal-0020-db-"));
    const port = await findFreePort();
    postgres = new EmbeddedPostgres({
      databaseDir: path.join(tempDir, "pgdata"),
      port,
      user: "postgres",
      password: "postgres",
      persistent: false,
    });
    await postgres.initialise();
    await postgres.start();
    await postgres.createDatabase("list_paging_test");

    pool = new Pool({
      connectionString: `postgres://postgres:postgres@127.0.0.1:${port}/list_paging_test`,
    });
    await migrate(drizzle(pool), { migrationsFolder: DRIZZLE_DIR });
  }, 60_000);

  afterAll(async () => {
    if (pool) await pool.end();
    if (postgres) await postgres.stop();
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  }, 30_000);

  it("clamps out-of-range pages in admin_list_queue_items and executes admin_bulk_update_queue_items with exclude_ids", async () => {
    if (!pool) throw new Error("pool not initialized");
    const src = await pool.query<{ id: number }>(
      `INSERT INTO public.sources (name, type, url, trust, enabled) VALUES ('TestSrc', 'rss', 'https://example.com/rss', 'official', true) RETURNING id`,
    );
    const sourceId = src.rows[0]?.id;
    if (!sourceId) throw new Error("missing source id");

    const insertedIds: number[] = [];
    for (let i = 1; i <= 30; i += 1) {
      const row = await pool.query<{ id: number }>(
        `INSERT INTO public.feed_items (source_id, external_id, url, canonical_url, dedupe_key, title, item_type, score, status)
         VALUES ($1, $2, $3, $3, $4, $5, 'news', $6, 'pending') RETURNING id`,
        [sourceId, `ext-${i}`, `https://example.com/item/${i}`, `key-${i}`, `Pending Item ${i}`, i],
      );
      if (row.rows[0]) insertedIds.push(row.rows[0].id);
    }

    const clamped = await pool.query<{ res: { items: unknown[]; total: number; page: number; page_size: number } }>(
      `SELECT public.admin_list_queue_items('pending', 99, 25, NULL, NULL, NULL) AS res`,
    );
    expect(clamped.rows[0]?.res.total).toBe(30);
    expect(clamped.rows[0]?.res.page).toBe(2);
    expect(clamped.rows[0]?.res.page_size).toBe(25);
    expect(clamped.rows[0]?.res.items).toHaveLength(5);

    const excluded = insertedIds.slice(0, 2);
    const bulk = await pool.query<{ updated: number }>(
      `SELECT public.admin_bulk_update_queue_items('pending', 'approved', $1, NULL, NULL, $2::int[]) AS updated`,
      [sourceId, excluded],
    );
    expect(bulk.rows[0]?.updated).toBe(28);

    const remaining = await pool.query<{ res: { items: Array<{ id: number }>; total: number; page: number } }>(
      `SELECT public.admin_list_queue_items('pending', 5, 25, NULL, NULL, NULL) AS res`,
    );
    expect(remaining.rows[0]?.res.total).toBe(2);
    expect(remaining.rows[0]?.res.page).toBe(1);
    expect(remaining.rows[0]?.res.items.map((item) => item.id).sort((a, b) => a - b)).toEqual(
      excluded.sort((a, b) => a - b),
    );
  });

  it("paginates, filters, and clamps admin_list_benchmark_submissions_paged", async () => {
    if (!pool) throw new Error("pool not initialized");
    const uid = "22222222-2222-2222-2222-222222222222";
    await pool.query(
      `INSERT INTO public.user_profiles (user_id, github_id, github_login, display_name, trust_level)
       VALUES ($1, '7777', 'benchuser', 'Bench User', 'trusted')`,
      [uid],
    );
    for (let i = 1; i <= 28; i += 1) {
      const suite = i <= 26 ? "zh-core" : "zh-vision";
      const sha = String(i).padStart(64, "a");
      await pool.query(
        `INSERT INTO public.benchmark_submissions (
           user_id, source_manifest_sha256, schema_version, artifact_id, binding_confidence,
           engine, backend, suite, bundle_version, scorer_version, reasoning_mode,
           speed_metric, speed_tps, passed, total, pass_rate, hardware_label, hardware_class,
           visibility, status, payload
         ) VALUES (
           $1, $2, 'community-submission.v1', $3, 'catalog_matched',
           'llama-cpp', 'metal', $4, '3.1.0', 'phase2.v3', 'on',
           'decode_tps', 40.0, 90, 100, 0.9, 'Apple M4 Max 64GB', 'apple-m4-max-64gb',
           'public', 'approved', '{}'::jsonb
         )`,
        [uid, sha, `qwen3-${i}-q4`, suite],
      );
    }

    const page2 = await pool.query<{ res: { items: unknown[]; total: number; page: number; page_size: number } }>(
      `SELECT public.admin_list_benchmark_submissions_paged('approved', 99, 25, 'zh-core', 'qwen3') AS res`,
    );
    expect(page2.rows[0]?.res.total).toBe(26);
    expect(page2.rows[0]?.res.page).toBe(2);
    expect(page2.rows[0]?.res.items).toHaveLength(1);

    const vision = await pool.query<{ res: { items: unknown[]; total: number; page: number } }>(
      `SELECT public.admin_list_benchmark_submissions_paged('approved', 1, 25, 'zh-vision', NULL) AS res`,
    );
    expect(vision.rows[0]?.res.total).toBe(2);
    expect(vision.rows[0]?.res.page).toBe(1);
    expect(vision.rows[0]?.res.items).toHaveLength(2);
  });
});

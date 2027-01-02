import "./load-env";

import { spawn } from "node:child_process";
import path from "node:path";

import { closeDatabase, getDatabase } from "../src/db";
import { createLogger, serializeError } from "../src/lib/logger";
import { SITE_URL } from "../src/lib/site";
import { prepareStaticExport } from "../src/modules/static/export-data";

import { buildCloudflareOutput } from "./build-cf-worker";
import {
  persistStaticNextCache,
  resolveStaticNextCacheDir,
  restoreStaticNextCache,
} from "./static-next-cache";

const ROOT = process.cwd();
const PUBLIC_DIR = path.join(ROOT, "public");
const OUT_DIR = path.join(ROOT, "out");

export function shouldEnforceOfficialCatalog(
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (env.ALLOW_EMPTY_OFFICIAL_CATALOG === "1") return false;
  const bundleUrl = (env.INFERYARD_CATALOG_BUNDLE_URL ?? "").trim().toLowerCase();
  if (bundleUrl === "off" || bundleUrl === "disabled") return false;
  return true;
}

function runNextBuild(strictOfficialCatalog: boolean): Promise<void> {
  const nextBin = path.join(ROOT, "node_modules/next/dist/bin/next");
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [nextBin, "build"], {
      cwd: ROOT,
      stdio: "inherit",
      env: {
        ...process.env,
        STATIC_EXPORT: "1",
        ...(strictOfficialCatalog ? { STRICT_OFFICIAL_CATALOG: "1" } : {}),
      },
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`静态构建失败，退出码 ${code ?? "unknown"}`));
    });
  });
}

async function main() {
  const startedAt = Date.now();
  const runId = process.env.GITHUB_RUN_ID?.trim() || crypto.randomUUID();
  const strictOfficialCatalog = shouldEnforceOfficialCatalog(process.env);
  const log = createLogger("script:build-static", { run_id: runId });
  log.info("build_static_started", { strict_official_catalog: strictOfficialCatalog });
  const db = getDatabase();

  try {
    let stageStart = Date.now();
    const prepared = await prepareStaticExport(db, SITE_URL, { strictOfficialCatalog });
    await prepared.writeDataFiles(PUBLIC_DIR);
    await closeDatabase();
    log.info("build_static_stage_completed", {
      stage: "export_artifacts",
      elapsed_ms: Date.now() - stageStart,
      tools: prepared.meta.counts.tools,
      posts: prepared.meta.counts.posts,
      feed_items: prepared.meta.counts.feedItems,
      official_catalog_sha256: prepared.meta.officialCatalogSha256,
    });

    const staticNextCacheDir = resolveStaticNextCacheDir();
    if (staticNextCacheDir) {
      await restoreStaticNextCache(ROOT, staticNextCacheDir);
    }

    stageStart = Date.now();
    await runNextBuild(strictOfficialCatalog);
    log.info("build_static_stage_completed", {
      stage: "next_build",
      elapsed_ms: Date.now() - stageStart,
    });

    if (staticNextCacheDir) {
      await persistStaticNextCache(ROOT, staticNextCacheDir);
    }

    stageStart = Date.now();
    await prepared.writeFullArtifacts(OUT_DIR);
    await buildCloudflareOutput({ root: ROOT, assetsDir: OUT_DIR });
    log.info("build_static_stage_completed", {
      stage: "cloudflare_output",
      elapsed_ms: Date.now() - stageStart,
    });

    const elapsedMs = Date.now() - startedAt;
    const seconds = (elapsedMs / 1000).toFixed(1);
    log.info("build_static_completed", {
      elapsed_ms: elapsedMs,
      content_hash: prepared.meta.contentHash,
      official_catalog_sha256: prepared.meta.officialCatalogSha256,
      tools: prepared.meta.counts.tools,
      posts: prepared.meta.counts.posts,
      feed_items: prepared.meta.counts.feedItems,
    });
    console.log(
      [
        `静态导出与 Cloudflare Worker 构建完成，用时 ${seconds}s → out/ & .cloudflare/output/v1/`,
        `公开内容：${prepared.meta.counts.tools} 个工具、${prepared.meta.counts.posts} 篇博客、${prepared.meta.counts.feedItems} 条动态`,
        `公开指纹：${prepared.meta.contentHash}`,
      ].join("\n"),
    );
  } catch (error) {
    log.error("build_static_failed", {
      elapsed_ms: Date.now() - startedAt,
      error: serializeError(error),
    });
    throw error;
  } finally {
    await closeDatabase();
  }
}

const isDirectExecution =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);

if (isDirectExecution) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

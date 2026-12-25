import "./load-env";

import { spawn } from "node:child_process";
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { closeDatabase, getDatabase } from "../src/db";
import { createLogger, serializeError } from "../src/lib/logger";
import { SITE_URL } from "../src/lib/site";
import { exportStaticArtifacts } from "../src/modules/static/export-data";

import { buildCloudflareOutput } from "./build-cf-worker";
import {
  persistStaticNextCache,
  resolveStaticNextCacheDir,
  restoreStaticNextCache,
} from "./static-next-cache";

const ROOT = process.cwd();
const STAGE_DIR = path.join(ROOT, ".static-stage");
const OUT_DIR = path.join(ROOT, "out");

const EXCLUDED_STAGE_PATHS = [
  "src/app/api",
  "src/app/feed.xml",
  "src/app/blog/feed.xml",
  "src/app/zh/feed.xml",
  "src/app/zh/blog/feed.xml",
  "src/app/sitemap.ts",
  "src/app/robots.txt",
  "src/app/llms.txt",
  "src/app/llms-full.txt",
  "src/app/openapi.json",
  "src/app/.well-known",
  "src/app/mcp",
  "src/modules/agent-ready/dynamic-provider.ts",
  "src/proxy.ts",
  "src/instrumentation.ts",
  "src/instrumentation-node.ts",
  "src/modules/admin/queries.ts",
  "src/modules/admin-auth",
];

const ROOT_FILES_TO_COPY = ["package.json", "tsconfig.json", "next.config.ts"];

async function exists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

// output: "export" 会关闭 cacheComponents，需在临时舞台剥离 "use cache" 与缓存调用。
async function stripUseCacheDirectives(stageDir: string): Promise<void> {
  for (const relPath of ["src/modules/content/queries.ts", "src/modules/blog/posts.ts"]) {
    const filePath = path.join(stageDir, relPath);
    const source = await readFile(filePath, "utf8");
    const transformed = source
      .replace(/^import\s+\{[^}]*\}\s+from\s+"next\/cache";\r?\n/m, "")
      .replace(/^\s*"use cache";\r?\n/gm, "")
      .replace(/^\s*cacheLife\([^)]*\);\r?\n/gm, "")
      .replace(/^\s*cacheTag\([^)]*\);\r?\n/gm, "");
    await writeFile(filePath, transformed, "utf8");
  }
}

// output: "export" 遇空 generateStaticParams 会抛错，公开集合为空时移除对应动态路由目录。
async function configureDynamicDetailRoute(
  stageDir: string,
  routeDirRel: string,
  slugs: string[],
): Promise<boolean> {
  if (slugs.length === 0) {
    await rm(path.join(stageDir, routeDirRel), { recursive: true, force: true });
    return true;
  }
  const filePath = path.join(stageDir, routeDirRel, "page.tsx");
  const source = await readFile(filePath, "utf8");
  const serialized = JSON.stringify(slugs.map((slug) => ({ slug })));
  const injection = [
    "",
    "export const dynamicParams = false;",
    `export async function generateStaticParams() { return ${serialized}; }`,
    "",
  ].join("\n");
  await writeFile(filePath, `${source}${injection}`, "utf8");
  return false;
}

// 静态导出共用单 Root Layout（默认 lang="en"），导出后把中文 HTML 的 lang 改写为 zh-CN 供爬虫与读屏识别。
async function patchChineseHtmlLang(dir: string): Promise<void> {
  if (!(await exists(dir))) return;
  const entries = await readdir(dir, { withFileTypes: true });
  await Promise.all(
    entries.map(async (entry) => {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await patchChineseHtmlLang(fullPath);
        return;
      }
      if (entry.isFile() && entry.name.endsWith(".html")) {
        const html = await readFile(fullPath, "utf8");
        const updated = html.replace(/<html\s+lang="en"/i, '<html lang="zh-CN"');
        if (updated !== html) {
          await writeFile(fullPath, updated, "utf8");
        }
      }
    }),
  );
}

function runCommand(cmd: string, args: string[], cwd: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: "inherit" });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`命令 ${cmd} ${args.join(" ")} 失败，退出码 ${code ?? "unknown"}`));
    });
  });
}

// Turbopack 拒绝跨 root 软链 node_modules，改用 APFS CoW（macOS）或硬链接（Linux）克隆。
async function cloneNodeModules(stageDir: string): Promise<void> {
  const src = path.join(ROOT, "node_modules");
  const dest = path.join(stageDir, "node_modules");
  if (process.platform === "darwin") {
    await runCommand("cp", ["-Rc", src, dest], ROOT);
    return;
  }
  if (process.platform === "linux") {
    await runCommand("cp", ["-al", src, dest], ROOT);
    return;
  }
  await cp(src, dest, { recursive: true });
}

export function shouldEnforceOfficialCatalog(
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (env.ALLOW_EMPTY_OFFICIAL_CATALOG === "1") return false;
  const bundleUrl = (env.INFERYARD_CATALOG_BUNDLE_URL ?? "").trim().toLowerCase();
  if (bundleUrl === "off" || bundleUrl === "disabled") return false;
  return true;
}

function runNextBuild(
  stageDir: string,
  hasEmptyDynamicRoutes: boolean,
  strictOfficialCatalog: boolean,
): Promise<void> {
  const nextBin = path.join(stageDir, "node_modules/next/dist/bin/next");
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [nextBin, "build"], {
      cwd: stageDir,
      stdio: "inherit",
      env: {
        ...process.env,
        STATIC_EXPORT: "1",
        ...(strictOfficialCatalog ? { STRICT_OFFICIAL_CATALOG: "1" } : {}),
        ...(hasEmptyDynamicRoutes ? { STATIC_EMPTY_DYNAMIC_ROUTES: "1" } : {}),
      },
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`静态构建失败，退出码 ${code ?? "unknown"}`));
    });
  });
}

async function prepareStageDir(): Promise<void> {
  await rm(STAGE_DIR, { recursive: true, force: true });
  await mkdir(STAGE_DIR, { recursive: true });

  await cp(path.join(ROOT, "src"), path.join(STAGE_DIR, "src"), { recursive: true });
  if (await exists(path.join(ROOT, "content/blog"))) {
    await cp(path.join(ROOT, "content/blog"), path.join(STAGE_DIR, "content/blog"), { recursive: true });
  }
  if (await exists(path.join(ROOT, "content/i18n"))) {
    await cp(path.join(ROOT, "content/i18n"), path.join(STAGE_DIR, "content/i18n"), { recursive: true });
  }
  if (await exists(path.join(ROOT, "public"))) {
    await cp(path.join(ROOT, "public"), path.join(STAGE_DIR, "public"), { recursive: true });
  }
  for (const file of ROOT_FILES_TO_COPY) {
    const srcPath = path.join(ROOT, file);
    if (await exists(srcPath)) {
      await cp(srcPath, path.join(STAGE_DIR, file));
    }
  }
  await cloneNodeModules(STAGE_DIR);

  await Promise.all(
    EXCLUDED_STAGE_PATHS.map((rel) => rm(path.join(STAGE_DIR, rel), { recursive: true, force: true })),
  );

  await stripUseCacheDirectives(STAGE_DIR);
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
    await prepareStageDir();
    log.info("build_static_stage_completed", { stage: "prepare_stage", elapsed_ms: Date.now() - stageStart });

    stageStart = Date.now();
    const { meta, toolSlugs, blogSlugs } = await exportStaticArtifacts(
      db,
      path.join(STAGE_DIR, "public"),
      SITE_URL,
      { strictOfficialCatalog },
    );
    await closeDatabase();
    log.info("build_static_stage_completed", {
      stage: "export_artifacts",
      elapsed_ms: Date.now() - stageStart,
      tools: meta.counts.tools,
      posts: meta.counts.posts,
      feed_items: meta.counts.feedItems,
      official_catalog_sha256: meta.officialCatalogSha256,
    });

    const [enToolsEmpty, zhToolsEmpty] = await Promise.all([
      configureDynamicDetailRoute(STAGE_DIR, "src/app/(site)/tools/[slug]", toolSlugs),
      configureDynamicDetailRoute(STAGE_DIR, "src/app/zh/(site)/tools/[slug]", toolSlugs),
    ]);
    const toolsEmpty = enToolsEmpty || zhToolsEmpty;

    let blogEmpty = false;
    if (blogSlugs.length === 0) {
      await Promise.all([
        rm(path.join(STAGE_DIR, "src/app/(site)/blog/[slug]"), { recursive: true, force: true }),
        rm(path.join(STAGE_DIR, "src/app/zh/(site)/blog/[slug]"), { recursive: true, force: true }),
      ]);
      blogEmpty = true;
    }

    const staticNextCacheDir = resolveStaticNextCacheDir();
    if (staticNextCacheDir) {
      await restoreStaticNextCache(STAGE_DIR, staticNextCacheDir);
    }

    stageStart = Date.now();
    await runNextBuild(STAGE_DIR, toolsEmpty || blogEmpty, strictOfficialCatalog);
    log.info("build_static_stage_completed", { stage: "next_build", elapsed_ms: Date.now() - stageStart });

    if (staticNextCacheDir) {
      await persistStaticNextCache(STAGE_DIR, staticNextCacheDir);
    }

    stageStart = Date.now();
    const stageOut = path.join(STAGE_DIR, "out");
    await patchChineseHtmlLang(path.join(stageOut, "zh"));
    const zhRootHtml = path.join(stageOut, "zh.html");
    if (await exists(zhRootHtml)) {
      const html = await readFile(zhRootHtml, "utf8");
      const updated = html.replace(/<html\s+lang="en"/i, '<html lang="zh-CN"');
      if (updated !== html) {
        await writeFile(zhRootHtml, updated, "utf8");
      }
    }

    await rm(OUT_DIR, { recursive: true, force: true });
    await cp(stageOut, OUT_DIR, { recursive: true });
    await buildCloudflareOutput({ root: ROOT, assetsDir: OUT_DIR });
    log.info("build_static_stage_completed", { stage: "cloudflare_output", elapsed_ms: Date.now() - stageStart });

    const elapsedMs = Date.now() - startedAt;
    const seconds = (elapsedMs / 1000).toFixed(1);
    log.info("build_static_completed", {
      elapsed_ms: elapsedMs,
      content_hash: meta.contentHash,
      official_catalog_sha256: meta.officialCatalogSha256,
      tools: meta.counts.tools,
      posts: meta.counts.posts,
      feed_items: meta.counts.feedItems,
    });
    console.log(
      [
        `静态导出与 Cloudflare Worker 构建完成，用时 ${seconds}s → out/ & .cloudflare/output/v1/`,
        `公开内容：${meta.counts.tools} 个工具、${meta.counts.posts} 篇博客、${meta.counts.feedItems} 条动态`,
        `公开指纹：${meta.contentHash}`,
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
    if (process.env.KEEP_STATIC_STAGE !== "1") {
      await rm(STAGE_DIR, { recursive: true, force: true });
    }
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

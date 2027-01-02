import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

import { readBuildOutput } from "@cloudflare/build-output-utils";
import EmbeddedPostgres from "embedded-postgres";

import { runWorkerRuntimeSmoke } from "./lib/worker-smoke";

const ROOT = process.cwd();
const TSX_CLI = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
const OUT_DIR = path.join(ROOT, "out");
const CLOUDFLARE_DIR = path.join(ROOT, ".cloudflare");
const SHA256_RE = /^[0-9a-f]{64}$/i;

function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close(() => reject(new Error("无法分配临时 loopback 端口")));
        return;
      }
      const { port } = addr;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function runTsxScript(scriptRel: string, env: NodeJS.ProcessEnv): Promise<void> {
  const scriptPath = path.join(ROOT, scriptRel);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [TSX_CLI, scriptPath], {
      cwd: ROOT,
      env,
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`脚本 ${scriptRel} 失败，退出码 ${code ?? "unknown"}`));
    });
  });
}

async function assertNonEmptyFile(relPath: string): Promise<string> {
  const absPath = path.join(ROOT, relPath);
  const info = await stat(absPath);
  if (!info.isFile() || info.size === 0) {
    throw new Error(`期望产物存在且非空：${relPath}`);
  }
  return readFile(absPath, "utf8");
}

async function assertRouteHtml(candidates: string[], expectedLang?: string): Promise<string> {
  for (const candidate of candidates) {
    try {
      const html = await assertNonEmptyFile(candidate);
      if (expectedLang && !new RegExp(`<html\\s[^>]*lang="${expectedLang}"`, "i").test(html)) {
        throw new Error(`页面 ${candidate} 缺少预期的 lang="${expectedLang}" 属性`);
      }
      return candidate;
    } catch (error) {
      const code =
        typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
      if (code === "ENOENT") continue;
      throw error;
    }
  }
  throw new Error(`未找到导出的静态页面（尝试路径：${candidates.join(", ")}）`);
}

async function verifyExportedArtifacts(): Promise<void> {
  await assertRouteHtml(["out/index.html"], "en");
  await assertRouteHtml(["out/zh/index.html", "out/zh.html"], "zh-CN");
  await assertRouteHtml(["out/zh/404.html", "out/zh/404/index.html"], "zh-CN");
  await assertRouteHtml(["out/benchmarks/index.html", "out/benchmarks.html"], "en");
  await assertRouteHtml(["out/zh/benchmarks/index.html", "out/zh/benchmarks.html"], "zh-CN");

  const metaRaw = await assertNonEmptyFile("out/data/meta.json");
  const meta: unknown = JSON.parse(metaRaw);
  const contentHash =
    typeof meta === "object" && meta !== null && "contentHash" in meta ? meta.contentHash : undefined;
  if (typeof contentHash !== "string" || !SHA256_RE.test(contentHash)) {
    throw new Error("out/data/meta.json 缺少合法的 64 位 contentHash");
  }
  const counts =
    typeof meta === "object" && meta !== null && "counts" in meta ? meta.counts : undefined;
  const toolsCount =
    typeof counts === "object" && counts !== null && "tools" in counts ? counts.tools : undefined;
  if (typeof toolsCount !== "number" || toolsCount <= 0) {
    throw new Error(`out/data/meta.json 工具数异常：${String(toolsCount)}`);
  }

  const sitemap = await assertNonEmptyFile("out/sitemap.xml");
  if (!sitemap.includes("https://evolocal.ai/benchmarks")) {
    throw new Error("out/sitemap.xml 缺少 https://evolocal.ai/benchmarks 条目");
  }
  await assertNonEmptyFile("out/llms.txt");
  await assertNonEmptyFile(".cloudflare/output/v1/config.json");

  const cfOutput = await readBuildOutput(ROOT);
  const workerNames = Object.keys(cfOutput.workers);
  const firstWorkerName = workerNames[0];
  if (!firstWorkerName) {
    throw new Error(".cloudflare/output/v1/ 未包含任何 Worker 输出");
  }
  const primaryWorker = cfOutput.workers[firstWorkerName];
  if (!primaryWorker?.bundleDir) {
    throw new Error("Cloudflare Worker 输出缺少 bundleDir");
  }
  const bundleInfo = await stat(path.join(primaryWorker.bundleDir, "index.js"));
  if (!bundleInfo.isFile() || bundleInfo.size === 0) {
    throw new Error("Cloudflare Worker bundle index.js 为空或不存在");
  }
}

async function main(): Promise<void> {
  const startedAt = Date.now();
  const cleanAfter = process.argv.includes("--clean");
  const tempDir = await mkdtemp(path.join(tmpdir(), "evolocal-static-smoke-"));
  const port = await findFreePort();
  const postgres = new EmbeddedPostgres({
    databaseDir: path.join(tempDir, "pgdata"),
    port,
    user: "postgres",
    password: "postgres",
    persistent: false,
  });

  let pgStarted = false;
  try {
    await postgres.initialise();
    await postgres.start();
    pgStarted = true;
    await postgres.createDatabase("local_ai_hub");

    const databaseUrl = `postgres://postgres:postgres@127.0.0.1:${port}/local_ai_hub`;
    const smokeEnv: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: databaseUrl,
      SITE_URL: "https://evolocal.ai",
      INFERYARD_CATALOG_BUNDLE_URL: process.env.SMOKE_CATALOG_BUNDLE_URL ?? "off",
      INFERYARD_CATALOG_META_URL: process.env.SMOKE_CATALOG_META_URL ?? "off",
      NEXT_PUBLIC_SUPABASE_URL: "",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
    };

    for (const scriptRel of [
      "scripts/migrate.ts",
      "scripts/seed.ts",
      "scripts/build-static.ts",
      "scripts/check-search.ts",
    ]) {
      console.log(`[static-smoke] running ${scriptRel}`);
      await runTsxScript(scriptRel, smokeEnv);
    }

    await verifyExportedArtifacts();
    const workerSummary = await runWorkerRuntimeSmoke({
      root: ROOT,
      origin: "https://evolocal.ai",
    });
    console.log(
      `[static-smoke] worker runtime PASS (${workerSummary.checksPassed} checks, tools=${workerSummary.toolsCount}, mcpTools=${workerSummary.mcpTools.length})`,
    );
    const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
    console.log(`[static-smoke] PASS (${seconds}s)`);
  } finally {
    if (pgStarted) {
      await postgres.stop().catch((err) => {
        console.error("[static-smoke] 停止 EmbeddedPostgres 失败", err);
      });
    }
    await rm(tempDir, { recursive: true, force: true });
    if (cleanAfter) {
      await Promise.all([
        rm(OUT_DIR, { recursive: true, force: true }),
        rm(CLOUDFLARE_DIR, { recursive: true, force: true }),
      ]);
    }
  }
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

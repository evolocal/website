import { mkdir, stat } from "node:fs/promises";
import path from "node:path";

import {
  cleanBuildOutputDir,
  getWorkerBundleDir,
  readBuildOutput,
  writeAssets,
  writeRootConfig,
  writeWorkerConfig,
} from "@cloudflare/build-output-utils";
import { loadAndParseConfig, SettingsSchema } from "@cloudflare/config";
import { build as esbuild } from "esbuild";

const ROOT = process.cwd();
const DEFAULT_OUT_DIR = path.join(ROOT, "out");
const CONFIG_PATH = path.join(ROOT, "cloudflare.config.ts");

async function assertDirExists(dirPath: string): Promise<void> {
  const info = await stat(dirPath);
  if (!info.isDirectory()) {
    throw new Error(`Expected static assets directory at ${dirPath}`);
  }
}

export function resolveIsPreviewBuild(
  explicit?: boolean,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (explicit !== undefined) return explicit;
  if (env.CLOUDFLARE_PREVIEW_BUILD === "true" || env.CLOUDFLARE_PREVIEW_BUILD === "1") {
    return true;
  }
  if (env.CLOUDFLARE_PREVIEW_BUILD === "false" || env.CLOUDFLARE_PREVIEW_BUILD === "0") {
    return false;
  }
  if (env.WORKERS_CI === "1" || env.WORKERS_CI === "true") {
    const branch = env.WORKERS_CI_BRANCH?.trim();
    const prodBranch = (env.PRODUCTION_BRANCH ?? "main").trim();
    if (branch && branch !== prodBranch) {
      return true;
    }
  }
  return false;
}

interface BuildCloudflareOutputPaths {
  root?: string;
  outputRoot?: string;
  assetsDir?: string;
}

interface BuildCloudflareOutputOptions extends BuildCloudflareOutputPaths {
  isPreview?: boolean;
}

export async function buildCloudflareOutput(options?: BuildCloudflareOutputOptions): Promise<void> {
  const root = options?.root ?? ROOT;
  const outputRoot = options?.outputRoot ?? root;
  const assetsDir = options?.assetsDir ?? path.join(root, "out");
  const isPreview = resolveIsPreviewBuild(options?.isPreview);

  await assertDirExists(assetsDir);

  const { config } = await loadAndParseConfig(path.join(root, "cloudflare.config.ts"), {
    isPreview,
    mode: undefined,
  });

  if (!config.worker) {
    throw new Error(`cloudflare.config.ts at ${CONFIG_PATH} does not define a worker.`);
  }

  const entrypointRel = config.worker.entrypoint ?? "./worker/index.ts";
  const entrypointAbs = path.resolve(root, entrypointRel);

  await cleanBuildOutputDir(outputRoot);

  const bundleDir = getWorkerBundleDir(outputRoot);
  await mkdir(bundleDir, { recursive: true });

  await esbuild({
    entryPoints: [entrypointAbs],
    outfile: path.join(bundleDir, "index.js"),
    bundle: true,
    format: "esm",
    target: "es2024",
    platform: "neutral",
    mainFields: ["module", "main"],
    conditions: ["workerd", "worker", "browser"],
    tsconfig: path.join(root, "tsconfig.json"),
    define: {
      __EVOLOCAL_STATIC_NOINDEX__: JSON.stringify(process.env.STATIC_NOINDEX === "1" ? "1" : ""),
    },
    minify: true,
    sourcemap: "linked",
    logLevel: "warning",
  });

  const settings = SettingsSchema.parse(config);
  const { entrypoint: _entrypoint, ...workerConfigWithoutEntrypoint } = config.worker;

  await writeRootConfig({
    root: outputRoot,
    settings,
    buildContext: { isPreview, mode: undefined },
    producer: { name: "evolocal-static-worker", version: "1.0.0" },
  });

  await writeWorkerConfig({
    root: outputRoot,
    config: workerConfigWithoutEntrypoint,
    manifest: {
      type: "complete",
      mainModule: "index.js",
      modules: {
        "index.js": { type: "esm" },
        "index.js.map": { type: "sourcemap" },
      },
    },
  });

  await writeAssets({
    root: outputRoot,
    sourceDirectory: assetsDir,
  });

  await readBuildOutput(outputRoot);
}

const isDirectExecution =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);

if (isDirectExecution) {
  buildCloudflareOutput({ root: ROOT, assetsDir: DEFAULT_OUT_DIR }).then(
    () => {
      console.log("Cloudflare Build Output v1 generated at .cloudflare/output/v1/");
    },
    (error) => {
      console.error(error);
      process.exitCode = 1;
    },
  );
}

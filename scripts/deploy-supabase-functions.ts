import "./load-env";

import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import path from "node:path";

import {
  EDGE_FUNCTION_REGISTRY,
  detectSupabaseDeployScope,
  extractSupabaseProjectRef,
  isRegisteredEdgeFunctionSlug,
  type EdgeFunctionRegistryEntry,
  type EdgeFunctionSlug,
  type SupabaseDeployScope,
} from "./lib/supabase-sync";

const ALL_SLUGS: EdgeFunctionSlug[] = EDGE_FUNCTION_REGISTRY.map((entry) => entry.slug).sort();
const REGISTRY_BY_SLUG = new Map<EdgeFunctionSlug, EdgeFunctionRegistryEntry>(
  EDGE_FUNCTION_REGISTRY.map((entry) => [entry.slug, entry]),
);
const ZERO_SHA_RE = /^0+$/;

export type DeployCliOptions =
  | {
      readonly mode: "detect-scope";
      readonly before: string;
      readonly after: string;
      readonly githubOutput: boolean;
      readonly runMigrationsOverride: boolean | null;
      readonly functionsOverride: string | null;
      readonly syncSeedOverride: boolean | null;
    }
  | {
      readonly mode: "deploy";
      readonly target: string;
    };

export interface ScopeOverrides {
  readonly runMigrationsOverride: boolean | null;
  readonly functionsOverride: string | null;
  readonly syncSeedOverride: boolean | null;
}

function parseOptionalBool(raw: string, flag: string): boolean | null {
  const value = raw.trim().toLowerCase();
  if (!value) return null;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new Error(`${flag} expects "true" or "false", got "${raw}"`);
}

function readFlagValue(argv: readonly string[], index: number, flag: string): [string, number] {
  const current = argv[index];
  if (current === undefined) {
    throw new Error(`${flag} requires a value`);
  }
  const eqIndex = current.indexOf("=");
  if (eqIndex !== -1) {
    return [current.slice(eqIndex + 1), index];
  }
  const next = argv[index + 1];
  if (next === undefined || next.startsWith("--")) {
    throw new Error(`${flag} requires a value`);
  }
  return [next, index + 1];
}

export function resolveDeployTargets(rawTarget: string): EdgeFunctionSlug[] {
  const trimmed = rawTarget.trim();
  if (!trimmed) {
    throw new Error("--deploy requires 'all' or a comma-separated list of Edge Function slugs");
  }
  if (trimmed === "all") {
    return [...ALL_SLUGS];
  }

  const seen = new Set<EdgeFunctionSlug>();
  const resolved: EdgeFunctionSlug[] = [];
  for (const part of trimmed.split(",")) {
    const slug = part.trim();
    if (!slug) continue;
    if (!isRegisteredEdgeFunctionSlug(slug)) {
      throw new Error(
        `Unknown Edge Function slug "${slug}". Registered slugs: ${ALL_SLUGS.join(", ")}`,
      );
    }
    if (!seen.has(slug)) {
      seen.add(slug);
      resolved.push(slug);
    }
  }

  if (resolved.length === 0) {
    throw new Error("--deploy target did not contain any valid Edge Function slugs");
  }
  return resolved;
}

export function parseDeployArgs(argv: readonly string[]): DeployCliOptions {
  let detectScope = false;
  let deployTarget: string | null = null;
  let before = "";
  let after = "HEAD";
  let githubOutput = false;
  let runMigrationsOverride: boolean | null = null;
  let functionsOverride: string | null = null;
  let syncSeedOverride: boolean | null = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined || arg === "--") continue;
    if (arg === "--detect-scope") {
      detectScope = true;
    } else if (arg === "--github-output") {
      githubOutput = true;
    } else if (arg === "--before" || arg.startsWith("--before=")) {
      [before, i] = readFlagValue(argv, i, "--before");
    } else if (arg === "--after" || arg.startsWith("--after=")) {
      const [val, nextIdx] = readFlagValue(argv, i, "--after");
      after = val.trim() || "HEAD";
      i = nextIdx;
    } else if (arg === "--run-migrations" || arg.startsWith("--run-migrations=")) {
      const [val, nextIdx] = readFlagValue(argv, i, "--run-migrations");
      runMigrationsOverride = parseOptionalBool(val, "--run-migrations");
      i = nextIdx;
    } else if (arg === "--functions" || arg.startsWith("--functions=")) {
      const [val, nextIdx] = readFlagValue(argv, i, "--functions");
      functionsOverride = val.trim() || null;
      i = nextIdx;
    } else if (arg === "--sync-seed" || arg.startsWith("--sync-seed=")) {
      const [val, nextIdx] = readFlagValue(argv, i, "--sync-seed");
      syncSeedOverride = parseOptionalBool(val, "--sync-seed");
      i = nextIdx;
    } else if (arg === "--deploy" || arg.startsWith("--deploy=")) {
      [deployTarget, i] = readFlagValue(argv, i, "--deploy");
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (detectScope && deployTarget !== null) {
    throw new Error("Cannot combine --detect-scope and --deploy");
  }
  if (detectScope) {
    return {
      mode: "detect-scope",
      before: before.trim(),
      after,
      githubOutput,
      runMigrationsOverride,
      functionsOverride,
      syncSeedOverride,
    };
  }
  if (deployTarget !== null) {
    return { mode: "deploy", target: deployTarget };
  }
  throw new Error(
    "Usage: tsx scripts/deploy-supabase-functions.ts (--detect-scope --before <sha> --after <sha> [--github-output] | --deploy <all|slug1,slug2>)",
  );
}

export function fallbackDeployScope(): SupabaseDeployScope {
  return {
    runMigrations: true,
    functions: [...ALL_SLUGS],
    syncSeed: false,
  };
}

export function resolveScopeWithOverrides(
  detected: SupabaseDeployScope,
  overrides: ScopeOverrides,
): SupabaseDeployScope {
  let functions = [...detected.functions];
  if (overrides.functionsOverride !== null && overrides.functionsOverride !== "auto") {
    if (overrides.functionsOverride === "none") {
      functions = [];
    } else if (overrides.functionsOverride === "all") {
      functions = [...ALL_SLUGS];
    } else {
      functions = resolveDeployTargets(overrides.functionsOverride);
    }
  }

  return {
    runMigrations: overrides.runMigrationsOverride ?? detected.runMigrations,
    functions,
    syncSeed: overrides.syncSeedOverride ?? detected.syncSeed,
  };
}

function listChangedFiles(before: string, after: string): string[] | null {
  if (!before || ZERO_SHA_RE.test(before)) {
    return null;
  }
  try {
    execFileSync("git", ["cat-file", "-e", `${before}^{commit}`], { stdio: "ignore" });
    const stdout = execFileSync("git", ["diff", "--name-only", before, after], {
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
    });
    return stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  } catch {
    return null;
  }
}

function runDetectScope(options: Extract<DeployCliOptions, { mode: "detect-scope" }>): void {
  const changedFiles = listChangedFiles(options.before, options.after);
  const detected =
    changedFiles === null ? fallbackDeployScope() : detectSupabaseDeployScope(changedFiles);

  if (changedFiles === null) {
    console.log(
      "[deploy-supabase] Base commit unavailable or empty; using safe fallback scope before overrides.",
    );
  } else {
    console.log(`[deploy-supabase] Inspected ${changedFiles.length} changed file(s) from git diff.`);
  }

  const finalScope = resolveScopeWithOverrides(detected, {
    runMigrationsOverride: options.runMigrationsOverride,
    functionsOverride: options.functionsOverride,
    syncSeedOverride: options.syncSeedOverride,
  });

  const functionsCsv = finalScope.functions.join(",");
  console.log(
    `[deploy-supabase] Scope: run_migrations=${finalScope.runMigrations} functions_to_deploy=${functionsCsv || "(none)"} sync_seed=${finalScope.syncSeed}`,
  );

  if (options.githubOutput && process.env.GITHUB_OUTPUT) {
    const lines = [
      `run_migrations=${finalScope.runMigrations ? "true" : "false"}`,
      `functions_to_deploy=${functionsCsv}`,
      `sync_seed=${finalScope.syncSeed ? "true" : "false"}`,
    ];
    appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join("\n")}\n`, "utf8");
  }
}

export function buildSupabaseDeployArgs(
  entry: EdgeFunctionRegistryEntry,
  projectRef: string,
): string[] {
  const args = [
    "--yes",
    "supabase",
    "functions",
    "deploy",
    entry.slug,
    `--remote=${projectRef}`,
    "--use-api",
    "--yes",
  ];
  if (!entry.verifyJwt) {
    args.push("--no-verify-jwt");
  }
  return args;
}

function runDeploy(target: string): void {
  const slugs = resolveDeployTargets(target);
  const accessToken = process.env.SUPABASE_ACCESS_TOKEN?.trim();
  if (!accessToken) {
    throw new Error("Missing SUPABASE_ACCESS_TOKEN environment variable");
  }
  const projectRef = extractSupabaseProjectRef(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_PROJECT_REF,
  );

  for (const slug of slugs) {
    const entry = REGISTRY_BY_SLUG.get(slug);
    if (!entry) {
      throw new Error(`Unknown Edge Function slug "${slug}"`);
    }
    const args = buildSupabaseDeployArgs(entry, projectRef);
    console.log(`[deploy-supabase] Deploying ${slug} to project ${projectRef}...`);
    const result = spawnSync("npx", args, {
      stdio: "inherit",
      env: process.env,
    });
    if (result.error) {
      throw new Error(`Failed to execute npx supabase for "${slug}": ${result.error.message}`);
    }
    if (result.status !== 0) {
      throw new Error(
        `Supabase Edge Function deploy failed for "${slug}" (exit ${result.status ?? "unknown"})`,
      );
    }
  }
  console.log(`[deploy-supabase] OK deployed ${slugs.length} Edge Function(s): ${slugs.join(", ")}`);
}

function main(): void {
  const options = parseDeployArgs(process.argv.slice(2));
  if (options.mode === "detect-scope") {
    runDetectScope(options);
    return;
  }
  runDeploy(options.target);
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  try {
    main();
  } catch (error) {
    console.error(`[deploy-supabase] FAIL ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

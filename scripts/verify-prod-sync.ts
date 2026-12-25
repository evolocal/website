import "./load-env";

import { execFileSync } from "node:child_process";
import path from "node:path";
import { Client } from "pg";

import { createLogger, serializeError } from "../src/lib/logger";
import { loadSeedBundle } from "../src/modules/content/seed-runner";
import {
  AGGREGATE_PROJECTIONS,
  PUBLIC_SUBMISSION_PROJECTIONS,
} from "../supabase/functions/public-benchmarks/handler";
import {
  EDGE_FUNCTION_REGISTRY,
  evaluateEdgeFunctionDrift,
  evaluateMigrationDrift,
  evaluatePublicBenchmarksSmoke,
  evaluateSeedDrift,
  extractSupabaseProjectRef,
  parseProjectionColumns,
  verifyDrizzleJournalParity,
  verifyEdgeFunctionManifest,
  type DrizzleMigrationRecord,
} from "./lib/supabase-sync";
import {
  dbMigrationRowSchema,
  parseDbSourceRow,
  parseDbToolRow,
  parseRemoteEdgeFunctions,
} from "./lib/verify-prod-sync-schemas";

const HTTP_TIMEOUT_MS = 15_000;
const DB_CONNECTION_TIMEOUT_MS = 10_000;
const DB_STATEMENT_TIMEOUT_MS = 15_000;
const logger = createLogger("script:verify-prod-sync");

export interface VerifyProdSyncOptions {
  readonly checkManifest: boolean;
  readonly live: boolean;
  readonly requireSupabaseToken: boolean;
}

export function parseVerifyProdSyncArgs(argv: readonly string[]): VerifyProdSyncOptions {
  let checkManifest = false;
  let live = false;
  let requireSupabaseToken = false;

  for (const arg of argv) {
    if (arg === "--") continue;
    if (arg === "--check-manifest") {
      checkManifest = true;
    } else if (arg === "--live") {
      live = true;
    } else if (arg === "--require-supabase-token") {
      requireSupabaseToken = true;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!checkManifest && !live) {
    throw new Error(
      "Usage: tsx scripts/verify-prod-sync.ts [--check-manifest] [--live] [--require-supabase-token]",
    );
  }
  return { checkManifest, live, requireSupabaseToken };
}

function fetchWithTimeout(
  url: string,
  init: Omit<RequestInit, "signal">,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = HTTP_TIMEOUT_MS,
): Promise<Response> {
  return fetchImpl(url, {
    ...init,
    signal: AbortSignal.timeout(timeoutMs),
  });
}

function getLatestCommitMsBySlug(rootDir: string): Record<string, number> | undefined {
  let isShallow = "true";
  try {
    isShallow = execFileSync("git", ["rev-parse", "--is-shallow-repository"], {
      cwd: rootDir,
      encoding: "utf8",
    }).trim();
  } catch (error) {
    logger.warn("verify_git_metadata_unavailable", { error: serializeError(error) });
    console.log(
      "::warning title=Git metadata unavailable::Unable to inspect git history; skipping Edge Function commit-timestamp comparison.",
    );
    return undefined;
  }

  if (isShallow !== "false") {
    logger.warn("verify_git_shallow_repository");
    console.log(
      "::warning title=Shallow git repository::Skipping Edge Function commit-timestamp comparison (use fetch-depth: 0 to enable); existence, ACTIVE status, and verify_jwt are still checked.",
    );
    return undefined;
  }

  const timestamps: Record<string, number> = {};
  for (const entry of EDGE_FUNCTION_REGISTRY) {
    try {
      const stdout = execFileSync(
        "git",
        [
          "log",
          "-1",
          "--format=%ct",
          "--",
          `supabase/functions/${entry.slug}`,
          "supabase/functions/_shared",
        ],
        { cwd: rootDir, encoding: "utf8" },
      ).trim();
      const seconds = Number.parseInt(stdout, 10);
      if (Number.isFinite(seconds) && seconds > 0) {
        timestamps[entry.slug] = seconds * 1000;
      }
    } catch (error) {
      logger.warn("verify_git_commit_lookup_failed", {
        slug: entry.slug,
        error: serializeError(error),
      });
    }
  }
  return timestamps;
}

async function checkDatabaseParity(
  rootDir: string,
  expectedMigrations: readonly DrizzleMigrationRecord[],
  failures: string[],
): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    logger.error("verify_db_missing_url");
    failures.push("Missing DATABASE_URL for live database drift check");
    return;
  }

  // Load and validate local seed files before opening a DB connection to keep the transaction short.
  const localSeed = loadSeedBundle(path.join(rootDir, "content", "seed"));

  const client = new Client({
    connectionString: databaseUrl,
    connectionTimeoutMillis: DB_CONNECTION_TIMEOUT_MS,
    statement_timeout: DB_STATEMENT_TIMEOUT_MS,
  });

  await client.connect();
  try {
    await client.query("BEGIN TRANSACTION READ ONLY");
    try {
      const migRes = await client.query("SELECT hash FROM drizzle.__drizzle_migrations");
      const toolsRes = await client.query(
        "SELECT slug, name, tagline, summary, best_for, highlights, category, platforms, license, is_open_source, pricing, hardware, hardware_note, website_url, repo_url, repo_full_name, docs_url, featured, published, verified_at FROM public.tools",
      );
      const sourcesRes = await client.query("SELECT name, type, url, query FROM public.sources");

      const appliedHashes = migRes.rows.map((row) => dbMigrationRowSchema.parse(row).hash);
      const migrationReport = evaluateMigrationDrift(expectedMigrations, appliedHashes);
      if (!migrationReport.ok) {
        logger.error("verify_db_migrations_drift", {
          applied_count: migrationReport.appliedCount,
          expected_count: migrationReport.expectedCount,
          missing_tags: migrationReport.missingTags,
        });
        failures.push(
          `Database migrations out of date (applied=${migrationReport.appliedCount}, expected=${migrationReport.expectedCount}, missing: ${migrationReport.missingTags.join(", ")})`,
        );
      } else {
        console.log(
          `[verify:prod-sync] OK migrations: all ${migrationReport.expectedCount} Drizzle migrations applied`,
        );
      }

      const dbTools = toolsRes.rows.map(parseDbToolRow);
      const dbSources = sourcesRes.rows.map(parseDbSourceRow);
      const seedReport = evaluateSeedDrift(localSeed, dbTools, dbSources);

      if (seedReport.extraDbToolSlugs.length > 0) {
        console.log(
          `[verify:prod-sync] INFO extra DB tools not in local seed (allowed): ${seedReport.extraDbToolSlugs.join(", ")}`,
        );
      }
      if (!seedReport.ok) {
        logger.error("verify_db_seed_drift", {
          missing_tool_slugs: seedReport.missingToolSlugs,
          drifted_tools: seedReport.driftedTools,
          missing_source_keys: seedReport.missingSourceKeys,
        });
        if (seedReport.missingToolSlugs.length > 0) {
          failures.push(`Missing seed tools in DB: ${seedReport.missingToolSlugs.join(", ")}`);
        }
        if (seedReport.driftedTools.length > 0) {
          const detail = seedReport.driftedTools
            .map((diff) => `${diff.slug}(${diff.fields.join(",")})`)
            .join("; ");
          failures.push(`Drifted seed tools in DB: ${detail}`);
        }
        if (seedReport.missingSourceKeys.length > 0) {
          failures.push(`Missing seed sources in DB: ${seedReport.missingSourceKeys.join(", ")}`);
        }
      } else {
        console.log(
          `[verify:prod-sync] OK seed parity: ${seedReport.expectedToolCount} tools and ${seedReport.expectedSourceCount} sources matched (db tools=${seedReport.dbToolCount})`,
        );
      }
    } finally {
      await client.query("ROLLBACK").catch((error) => {
        logger.warn("verify_db_rollback_failed", { error: serializeError(error) });
      });
    }
  } finally {
    await client.end();
  }
}

async function checkEdgeFunctionManagementParity(
  rootDir: string,
  requireSupabaseToken: boolean,
  failures: string[],
): Promise<void> {
  const token = process.env.SUPABASE_ACCESS_TOKEN?.trim() ?? "";
  if (!token) {
    if (requireSupabaseToken) {
      logger.error("verify_management_token_missing", { required: true });
      failures.push("Missing SUPABASE_ACCESS_TOKEN (--require-supabase-token is enabled)");
    } else {
      logger.warn("verify_management_token_missing", { required: false });
      console.log(
        "::warning title=SUPABASE_ACCESS_TOKEN missing::Skipping Supabase Management API Edge Function parity check; DB, seed, and live HTTP smoke checks still run.",
      );
    }
    return;
  }

  const projectRef = extractSupabaseProjectRef(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_PROJECT_REF,
  );
  const url = `https://api.supabase.com/v1/projects/${projectRef}/functions`;
  const startedAt = Date.now();
  const response = await fetchWithTimeout(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });
  if (!response.ok) {
    logger.error("verify_management_api_failed", {
      url,
      status: response.status,
      elapsed_ms: Date.now() - startedAt,
    });
    failures.push(`Supabase Management API returned HTTP ${response.status} for ${url}`);
    return;
  }

  const remoteFunctions = parseRemoteEdgeFunctions(await response.json());
  const latestCommitMsBySlug = getLatestCommitMsBySlug(rootDir);
  const report = evaluateEdgeFunctionDrift(
    EDGE_FUNCTION_REGISTRY,
    remoteFunctions,
    latestCommitMsBySlug,
  );

  if (!report.ok) {
    logger.error("verify_edge_function_drift", {
      checked_count: report.checkedCount,
      issues: report.issues,
    });
    for (const issue of report.issues) {
      failures.push(`Edge Function "${issue.slug}" (${issue.reason}): ${issue.detail}`);
    }
  } else {
    const mode = latestCommitMsBySlug ? "status, verify_jwt, and commit freshness" : "status and verify_jwt";
    console.log(
      `[verify:prod-sync] OK Edge Functions (${mode}): ${report.checkedCount} functions verified`,
    );
  }
}

export async function checkLiveEdgeHttpSmoke(
  failures: string[],
  options?: { supabaseUrl?: string; fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<void> {
  const rawSupabaseUrl = (options?.supabaseUrl ?? process.env.NEXT_PUBLIC_SUPABASE_URL)?.trim() ?? "";
  if (!rawSupabaseUrl) {
    logger.error("verify_smoke_missing_supabase_url");
    failures.push("Missing NEXT_PUBLIC_SUPABASE_URL for live Edge Function HTTP smoke check");
    return;
  }
  const fetchImpl = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? HTTP_TIMEOUT_MS;
  const baseUrl = new URL(rawSupabaseUrl).toString().replace(/\/+$/, "");

  const benchmarksUrl = `${baseUrl}/functions/v1/public-benchmarks?_sync_check=${Date.now()}`;
  const benchStart = Date.now();
  const benchmarksRes = await fetchWithTimeout(
    benchmarksUrl,
    { method: "GET", headers: { Accept: "application/json", "Cache-Control": "no-cache" } },
    fetchImpl,
    timeoutMs,
  );
  if (benchmarksRes.status !== 200) {
    logger.error("verify_smoke_benchmarks_failed", {
      url: benchmarksUrl,
      status: benchmarksRes.status,
      elapsed_ms: Date.now() - benchStart,
    });
    failures.push(`Live public-benchmarks smoke returned HTTP ${benchmarksRes.status} (expected 200)`);
  } else {
    const payload: unknown = await benchmarksRes.json();
    const expectedAggCols = parseProjectionColumns(AGGREGATE_PROJECTIONS[0]);
    const expectedSubCols = parseProjectionColumns(PUBLIC_SUBMISSION_PROJECTIONS[0]);
    const smoke = evaluatePublicBenchmarksSmoke(payload, expectedAggCols, expectedSubCols);
    if (!smoke.ok) {
      logger.error("verify_smoke_benchmarks_schema_failed", {
        url: benchmarksUrl,
        status: benchmarksRes.status,
        elapsed_ms: Date.now() - benchStart,
        errors: smoke.errors,
      });
      failures.push(...smoke.errors);
    } else {
      console.log(
        `[verify:prod-sync] OK live smoke public-benchmarks: HTTP 200 (${smoke.aggregateCount} aggregates, ${smoke.submissionCount} submissions)`,
      );
    }
  }

  const submitUrl = `${baseUrl}/functions/v1/inferyard-submit`;
  const submitStart = Date.now();
  const submitRes = await fetchWithTimeout(
    submitUrl,
    { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: "{}" },
    fetchImpl,
    timeoutMs,
  );
  if (submitRes.status !== 401) {
    logger.error("verify_smoke_submit_failed", {
      url: submitUrl,
      status: submitRes.status,
      elapsed_ms: Date.now() - submitStart,
    });
    failures.push(
      `Live inferyard-submit unauthenticated smoke returned HTTP ${submitRes.status} (expected 401)`,
    );
  } else {
    const body: unknown = await submitRes.json().catch((error) => {
      logger.warn("verify_smoke_submit_invalid_json", {
        url: submitUrl,
        status: submitRes.status,
        elapsed_ms: Date.now() - submitStart,
        error: serializeError(error),
      });
      return null;
    });
    const errorCode =
      typeof body === "object" && body !== null && !Array.isArray(body)
        ? (body as Record<string, unknown>).error
        : null;
    if (errorCode !== "missing_bearer_token") {
      logger.error("verify_smoke_submit_unexpected_error_code", {
        url: submitUrl,
        status: submitRes.status,
        error_code: errorCode,
        elapsed_ms: Date.now() - submitStart,
      });
      failures.push(
        `Live inferyard-submit smoke returned error="${String(errorCode)}" (expected "missing_bearer_token")`,
      );
    } else {
      console.log(
        "[verify:prod-sync] OK live smoke inferyard-submit: HTTP 401 missing_bearer_token",
      );
    }
  }
}

async function main(): Promise<void> {
  const startedAt = Date.now();
  const options = parseVerifyProdSyncArgs(process.argv.slice(2));
  const rootDir = process.cwd();

  const manifest = verifyEdgeFunctionManifest(path.join(rootDir, "supabase", "functions"));
  console.log(
    `[verify:prod-sync] OK manifest: ${manifest.functions.length} Edge Functions (${manifest.checkedFiles} files, ${manifest.checkedImports} relative imports)`,
  );

  const { migrations } = verifyDrizzleJournalParity(path.join(rootDir, "drizzle"));
  console.log(
    `[verify:prod-sync] OK drizzle journal: ${migrations.length} migrations in parity with disk`,
  );

  if (!options.live) {
    return;
  }

  const failures: string[] = [];
  await checkDatabaseParity(rootDir, migrations, failures).catch((error) => {
    logger.error("verify_check_error", { check: "database_parity", error: serializeError(error) });
    failures.push(`Database check error: ${error instanceof Error ? error.message : String(error)}`);
  });
  await checkEdgeFunctionManagementParity(rootDir, options.requireSupabaseToken, failures).catch(
    (error) => {
      logger.error("verify_check_error", { check: "management_api", error: serializeError(error) });
      failures.push(
        `Management API check error: ${error instanceof Error ? error.message : String(error)}`,
      );
    },
  );
  await checkLiveEdgeHttpSmoke(failures).catch((error) => {
    logger.error("verify_check_error", { check: "live_http_smoke", error: serializeError(error) });
    failures.push(`Live HTTP smoke error: ${error instanceof Error ? error.message : String(error)}`);
  });

  if (failures.length > 0) {
    logger.error("verify_prod_sync_failed", {
      failure_count: failures.length,
      failures,
      elapsed_ms: Date.now() - startedAt,
    });
    for (const failure of failures) {
      console.error(`[verify:prod-sync] FAIL ${failure}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log("[verify:prod-sync] OK all live production sync checks passed");
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  main().catch((error) => {
    logger.error("verify_prod_sync_fatal", { error: serializeError(error) });
    console.error(`[verify:prod-sync] FAIL ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}

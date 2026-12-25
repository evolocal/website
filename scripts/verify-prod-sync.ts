import "./load-env";

import { execFileSync } from "node:child_process";
import path from "node:path";
import { Client } from "pg";
import { z } from "zod";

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
  type RemoteEdgeFunction,
  type SeedSourceComparable,
  type SeedToolComparable,
} from "./lib/supabase-sync";

const HTTP_TIMEOUT_MS = 15_000;
const DB_CONNECTION_TIMEOUT_MS = 10_000;
const DB_STATEMENT_TIMEOUT_MS = 15_000;

export interface VerifyProdSyncOptions {
  readonly checkManifest: boolean;
  readonly live: boolean;
  readonly requireSupabaseToken: boolean;
}

const remoteEdgeFunctionSchema = z.object({
  slug: z.string().min(1),
  status: z.string(),
  verify_jwt: z.boolean(),
  updated_at: z.union([z.number(), z.string()]),
  version: z.number().optional(),
});

const remoteEdgeFunctionsSchema = z.array(remoteEdgeFunctionSchema);

const dbMigrationRowSchema = z.object({
  hash: z.string(),
});

const dbToolRowSchema = z.object({
  slug: z.string(),
  name: z.string(),
  tagline: z.string(),
  summary: z.string(),
  best_for: z.string(),
  highlights: z.array(z.string()).nullable().optional(),
  category: z.string(),
  platforms: z.array(z.string()).nullable().optional(),
  license: z.string(),
  is_open_source: z.boolean(),
  pricing: z.string(),
  hardware: z.string(),
  hardware_note: z.string().nullable(),
  website_url: z.string(),
  repo_url: z.string().nullable(),
  repo_full_name: z.string().nullable(),
  docs_url: z.string().nullable(),
  featured: z.boolean(),
  published: z.boolean(),
  verified_at: z.union([z.date(), z.string(), z.null()]),
});

const dbSourceRowSchema = z.object({
  name: z.string().optional(),
  type: z.string(),
  url: z.string().nullable(),
  query: z.string().nullable(),
});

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

function normalizeRemoteTimestampMs(raw: number | string): number {
  if (typeof raw === "number") return raw;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function parseRemoteEdgeFunctions(raw: unknown): RemoteEdgeFunction[] {
  const parsed = remoteEdgeFunctionsSchema.safeParse(raw);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Unexpected Supabase Management API response shape: ${detail}`);
  }
  return parsed.data.map((fn) => ({
    slug: fn.slug,
    status: fn.status,
    verify_jwt: fn.verify_jwt,
    updated_at: normalizeRemoteTimestampMs(fn.updated_at),
    version: fn.version,
  }));
}

function getLatestCommitMsBySlug(rootDir: string): Record<string, number> | undefined {
  let isShallow = "true";
  try {
    isShallow = execFileSync("git", ["rev-parse", "--is-shallow-repository"], {
      cwd: rootDir,
      encoding: "utf8",
    }).trim();
  } catch {
    console.log(
      "::warning title=Git metadata unavailable::Unable to inspect git history; skipping Edge Function commit-timestamp comparison.",
    );
    return undefined;
  }

  if (isShallow !== "false") {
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
    } catch {
      // Skip timestamp check for this function if git log cannot resolve its path.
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
        failures.push(
          `Database migrations out of date (applied=${migrationReport.appliedCount}, expected=${migrationReport.expectedCount}, missing: ${migrationReport.missingTags.join(", ")})`,
        );
      } else {
        console.log(
          `[verify:prod-sync] OK migrations: all ${migrationReport.expectedCount} Drizzle migrations applied`,
        );
      }

      const dbTools: SeedToolComparable[] = toolsRes.rows.map((row) => {
        const parsed = dbToolRowSchema.parse(row);
        return {
          slug: parsed.slug,
          name: parsed.name,
          tagline: parsed.tagline,
          summary: parsed.summary,
          bestFor: parsed.best_for,
          highlights: parsed.highlights ?? [],
          category: parsed.category,
          platforms: parsed.platforms ?? [],
          license: parsed.license,
          isOpenSource: parsed.is_open_source,
          pricing: parsed.pricing,
          hardware: parsed.hardware,
          hardwareNote: parsed.hardware_note,
          websiteUrl: parsed.website_url,
          repoUrl: parsed.repo_url,
          repoFullName: parsed.repo_full_name,
          docsUrl: parsed.docs_url,
          featured: parsed.featured,
          published: parsed.published,
          verifiedAt: parsed.verified_at,
        };
      });

      const dbSources: SeedSourceComparable[] = sourcesRes.rows.map((row) =>
        dbSourceRowSchema.parse(row),
      );
      const seedReport = evaluateSeedDrift(localSeed, dbTools, dbSources);

      if (seedReport.extraDbToolSlugs.length > 0) {
        console.log(
          `[verify:prod-sync] INFO extra DB tools not in local seed (allowed): ${seedReport.extraDbToolSlugs.join(", ")}`,
        );
      }
      if (!seedReport.ok) {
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
      await client.query("ROLLBACK").catch(() => undefined);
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
      failures.push("Missing SUPABASE_ACCESS_TOKEN (--require-supabase-token is enabled)");
    } else {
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
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  if (!response.ok) {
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

async function checkLiveEdgeHttpSmoke(failures: string[]): Promise<void> {
  const rawSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  if (!rawSupabaseUrl) {
    failures.push("Missing NEXT_PUBLIC_SUPABASE_URL for live Edge Function HTTP smoke check");
    return;
  }
  const baseUrl = new URL(rawSupabaseUrl).toString().replace(/\/+$/, "");

  const benchmarksUrl = `${baseUrl}/functions/v1/public-benchmarks?_sync_check=${Date.now()}`;
  const benchmarksRes = await fetch(benchmarksUrl, {
    method: "GET",
    headers: {
      Accept: "application/json",
      "Cache-Control": "no-cache",
    },
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  if (benchmarksRes.status !== 200) {
    failures.push(`Live public-benchmarks smoke returned HTTP ${benchmarksRes.status} (expected 200)`);
  } else {
    const payload: unknown = await benchmarksRes.json();
    const expectedAggCols = parseProjectionColumns(AGGREGATE_PROJECTIONS[0]);
    const expectedSubCols = parseProjectionColumns(PUBLIC_SUBMISSION_PROJECTIONS[0]);
    const smoke = evaluatePublicBenchmarksSmoke(payload, expectedAggCols, expectedSubCols);
    if (!smoke.ok) {
      failures.push(...smoke.errors);
    } else {
      console.log(
        `[verify:prod-sync] OK live smoke public-benchmarks: HTTP 200 (${smoke.aggregateCount} aggregates, ${smoke.submissionCount} submissions)`,
      );
    }
  }

  const submitUrl = `${baseUrl}/functions/v1/inferyard-submit`;
  const submitRes = await fetch(submitUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: "{}",
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  });
  if (submitRes.status !== 401) {
    failures.push(
      `Live inferyard-submit unauthenticated smoke returned HTTP ${submitRes.status} (expected 401)`,
    );
  } else {
    const body: unknown = await submitRes.json().catch(() => null);
    const errorCode =
      typeof body === "object" && body !== null && !Array.isArray(body)
        ? (body as Record<string, unknown>).error
        : null;
    if (errorCode !== "missing_bearer_token") {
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
    failures.push(`Database check error: ${error instanceof Error ? error.message : String(error)}`);
  });
  await checkEdgeFunctionManagementParity(rootDir, options.requireSupabaseToken, failures).catch(
    (error) => {
      failures.push(
        `Management API check error: ${error instanceof Error ? error.message : String(error)}`,
      );
    },
  );
  await checkLiveEdgeHttpSmoke(failures).catch((error) => {
    failures.push(`Live HTTP smoke error: ${error instanceof Error ? error.message : String(error)}`);
  });

  if (failures.length > 0) {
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
    console.error(`[verify:prod-sync] FAIL ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}

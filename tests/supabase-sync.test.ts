import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadSeedBundle } from "@/modules/content/seed-runner";

import {
  buildSupabaseDeployArgs,
  fallbackDeployScope,
  parseDeployArgs,
  resolveDeployTargets,
  resolveScopeWithOverrides,
} from "../scripts/deploy-supabase-functions";
import {
  EDGE_FUNCTION_REGISTRY,
  detectSupabaseDeployScope,
  discoverEdgeFunctionDirs,
  evaluateEdgeFunctionDrift,
  evaluateMigrationDrift,
  evaluatePublicBenchmarksSmoke,
  evaluateSeedDrift,
  extractSupabaseProjectRef,
  parseProjectionColumns,
  readDrizzleJournalMigrations,
  selectChangedEdgeFunctions,
  verifyDrizzleJournalParity,
  verifyEdgeFunctionManifest,
  type RemoteEdgeFunction,
  type SeedBundleComparable,
  type SeedToolComparable,
} from "../scripts/lib/supabase-sync";
import { checkLiveEdgeHttpSmoke, parseVerifyProdSyncArgs } from "../scripts/verify-prod-sync";
import {
  AGGREGATE_PROJECTIONS,
  PUBLIC_SUBMISSION_PROJECTIONS,
} from "../supabase/functions/public-benchmarks/handler";

const ROOT = process.cwd();
const FUNCTIONS_DIR = path.join(ROOT, "supabase", "functions");
const DRIZZLE_DIR = path.join(ROOT, "drizzle");
const SEED_DIR = path.join(ROOT, "content", "seed");

function withTempDir<T>(prefix: string, run: (dir: string) => T): T {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  try {
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("Supabase Edge Function manifest and Drizzle journal parity", () => {
  it("passes manifest and Drizzle journal parity checks on the current repository", () => {
    const expectedSlugs = ["admin-api", "inferyard-feedback", "inferyard-submit", "public-benchmarks"];
    expect(discoverEdgeFunctionDirs(FUNCTIONS_DIR)).toEqual(expectedSlugs);

    const manifest = verifyEdgeFunctionManifest(FUNCTIONS_DIR);
    expect(manifest.functions).toEqual(expectedSlugs);
    expect(manifest.checkedFiles).toBeGreaterThanOrEqual(4);
    expect(manifest.checkedImports).toBeGreaterThan(0);

    const journal = JSON.parse(
      readFileSync(path.join(DRIZZLE_DIR, "meta", "_journal.json"), "utf8"),
    ) as { entries: Array<{ idx: number; tag: string }> };
    const diskSqlFiles = readdirSync(DRIZZLE_DIR)
      .filter((file) => file.endsWith(".sql"))
      .sort();

    const { migrations } = verifyDrizzleJournalParity(DRIZZLE_DIR);
    expect(migrations.length).toBeGreaterThan(0);
    expect(migrations).toHaveLength(journal.entries.length);
    expect(migrations.map((m) => m.fileName).sort()).toEqual(diskSqlFiles);
    expect(migrations.at(-1)?.tag).toBe(journal.entries.at(-1)?.tag);

    const drizzleHashes = readMigrationFiles({ migrationsFolder: DRIZZLE_DIR }).map((m) => m.hash);
    expect(migrations.map((m) => m.hash)).toEqual(drizzleHashes);
  });

  it("fails verifyEdgeFunctionManifest on unregistered directory or broken relative import", () => {
    withTempDir("supabase-manifest-unreg-", (dir) => {
      cpSync(FUNCTIONS_DIR, dir, { recursive: true });
      const extraDir = path.join(dir, "unregistered-fn");
      mkdirSync(extraDir, { recursive: true });
      writeFileSync(path.join(extraDir, "index.ts"), "export {};\n", "utf8");
      expect(() => verifyEdgeFunctionManifest(dir)).toThrow(/unregistered-fn/);
    });

    withTempDir("supabase-manifest-import-", (dir) => {
      cpSync(FUNCTIONS_DIR, dir, { recursive: true });
      writeFileSync(
        path.join(dir, "public-benchmarks", "index.ts"),
        'import { missing } from "./does-not-exist.ts";\nconsole.log(missing);\n',
        "utf8",
      );
      expect(() => verifyEdgeFunctionManifest(dir)).toThrow(/does-not-exist\.ts/);
    });
  });

  it("fails Drizzle parity checks on orphan .sql file or non-sequential idx", () => {
    withTempDir("drizzle-orphan-", (dir) => {
      cpSync(DRIZZLE_DIR, dir, { recursive: true });
      writeFileSync(path.join(dir, "0099_orphan_unregistered.sql"), "SELECT 1;\n", "utf8");
      expect(() => verifyDrizzleJournalParity(dir)).toThrow(/0099_orphan_unregistered\.sql/);
    });

    withTempDir("drizzle-nonseq-", (dir) => {
      mkdirSync(path.join(dir, "meta"), { recursive: true });
      writeFileSync(path.join(dir, "0000_init.sql"), "SELECT 1;\n", "utf8");
      writeFileSync(
        path.join(dir, "meta", "_journal.json"),
        JSON.stringify({
          version: "7",
          dialect: "postgresql",
          entries: [{ idx: 1, version: "7", when: 1700000000000, tag: "0000_init" }],
        }),
        "utf8",
      );
      expect(() => readDrizzleJournalMigrations(dir)).toThrow(/sequential/);
    });
  });
});

describe("extractSupabaseProjectRef", () => {
  it("parses valid explicit refs and Supabase URLs while rejecting malformed inputs", () => {
    expect(extractSupabaseProjectRef("https://ignored.supabase.co", "abcdefghijklmnopqrst")).toBe(
      "abcdefghijklmnopqrst",
    );
    expect(extractSupabaseProjectRef(undefined, "my-staging-ref")).toBe("my-staging-ref");
    expect(extractSupabaseProjectRef("https://abcdefghijklmnopqrst.supabase.co")).toBe(
      "abcdefghijklmnopqrst",
    );
    expect(extractSupabaseProjectRef("https://demo-proj.supabase.co/rest/v1")).toBe("demo-proj");

    expect(() => extractSupabaseProjectRef(undefined, undefined)).toThrow(/Missing Supabase/);
    expect(() => extractSupabaseProjectRef("https://valid.supabase.co", "INVALID_REF!")).toThrow(
      /Invalid Supabase project ref/,
    );
    expect(() => extractSupabaseProjectRef("http://abcdefghijklmnopqrst.supabase.co")).toThrow(
      /must use https/,
    );
    expect(() => extractSupabaseProjectRef("https://a.b.supabase.co")).toThrow(/Could not extract/);
    expect(() => extractSupabaseProjectRef("https://evolocal.ai")).toThrow(/Could not extract/);
    expect(() => extractSupabaseProjectRef("not-a-url")).toThrow(/Invalid NEXT_PUBLIC_SUPABASE_URL/);
  });
});

describe("deploy scope detection and CLI args", () => {
  it("selects single function, _shared/config fan-out, drizzle, seed, and ignores frontend files", () => {
    expect(detectSupabaseDeployScope(["supabase/functions/public-benchmarks/handler.ts"])).toEqual({
      runMigrations: false,
      functions: ["public-benchmarks"],
      syncSeed: false,
    });
    expect(selectChangedEdgeFunctions(["supabase/functions/_shared/edge-auth.ts"])).toEqual([
      "admin-api",
      "inferyard-feedback",
      "inferyard-submit",
      "public-benchmarks",
    ]);
    expect(selectChangedEdgeFunctions(["supabase/config.toml"])).toHaveLength(4);
    expect(selectChangedEdgeFunctions(["scripts/lib/supabase-sync.ts"])).toHaveLength(4);
    expect(detectSupabaseDeployScope(["drizzle/0017_community_agent_interaction.sql"])).toEqual({
      runMigrations: true,
      functions: [],
      syncSeed: false,
    });
    expect(detectSupabaseDeployScope(["content/seed/tools/resources.json"])).toEqual({
      runMigrations: false,
      functions: [],
      syncSeed: true,
    });
    expect(detectSupabaseDeployScope(["src/app/(en)/(site)/benchmarks/page.tsx", "README.md"])).toEqual({
      runMigrations: false,
      functions: [],
      syncSeed: false,
    });
  });

  it("parses deploy CLI arguments and resolves manual workflow_dispatch overrides", () => {
    const scopeArgs = parseDeployArgs([
      "--detect-scope",
      "--before",
      "",
      "--after",
      "abc123",
      "--run-migrations",
      "false",
      "--functions",
      "public-benchmarks,admin-api",
      "--sync-seed",
      "true",
      "--github-output",
    ]);
    expect(scopeArgs.mode).toBe("detect-scope");
    if (scopeArgs.mode === "detect-scope") {
      expect(resolveScopeWithOverrides(fallbackDeployScope(), scopeArgs)).toEqual({
        runMigrations: false,
        functions: ["public-benchmarks", "admin-api"],
        syncSeed: true,
      });
    }

    expect(
      resolveScopeWithOverrides(fallbackDeployScope(), {
        runMigrationsOverride: null,
        functionsOverride: "none",
        syncSeedOverride: null,
      }),
    ).toEqual({ runMigrations: true, functions: [], syncSeed: false });

    expect(resolveDeployTargets("all")).toHaveLength(4);
    expect(() => resolveDeployTargets("does-not-exist")).toThrow(/Unknown Edge Function slug/);
    expect(buildSupabaseDeployArgs(EDGE_FUNCTION_REGISTRY[0], "projref1234567890123")).toEqual([
      "--yes",
      "supabase",
      "functions",
      "deploy",
      "admin-api",
      "--remote=projref1234567890123",
      "--use-api",
      "--yes",
      "--no-verify-jwt",
    ]);
  });
});

describe("production drift evaluators", () => {
  it("fails evaluateMigrationDrift when the latest migration hash is missing and passes when all hashes are present", () => {
    const migrations = readDrizzleJournalMigrations(DRIZZLE_DIR);
    const diskSqlFiles = readdirSync(DRIZZLE_DIR)
      .filter((file) => file.endsWith(".sql"))
      .sort();
    expect(migrations.length).toBeGreaterThan(0);
    expect(migrations).toHaveLength(diskSqlFiles.length);

    const latest = migrations.at(-1)!;
    const appliedWithoutLatest = migrations
      .filter((m) => m.tag !== latest.tag)
      .map((m) => m.hash);

    expect(evaluateMigrationDrift(migrations, appliedWithoutLatest)).toEqual({
      ok: false,
      missingTags: [latest.tag],
      appliedCount: migrations.length - 1,
      expectedCount: migrations.length,
    });
    expect(
      evaluateMigrationDrift(
        migrations,
        migrations.map((m) => m.hash.toUpperCase()),
      ),
    ).toEqual({
      ok: true,
      missingTags: [],
      appliedCount: migrations.length,
      expectedCount: migrations.length,
    });
  });

  it("detects stale Edge Function deployment, verify_jwt mismatch, inactive status, and missing remote", () => {
    const commitMs = Date.parse("2026-12-25T10:00:00Z");
    const deployedAfter = Date.parse("2026-12-25T10:05:00Z");
    const deployedBefore = Date.parse("2026-12-24T12:00:00Z");

    const healthyRemote: RemoteEdgeFunction[] = EDGE_FUNCTION_REGISTRY.map((entry) => ({
      slug: entry.slug,
      status: "ACTIVE",
      verify_jwt: false,
      updated_at: deployedAfter,
      version: 5,
    }));
    const commitMap = Object.fromEntries(EDGE_FUNCTION_REGISTRY.map((e) => [e.slug, commitMs]));

    expect(evaluateEdgeFunctionDrift(EDGE_FUNCTION_REGISTRY, healthyRemote, commitMap)).toEqual({
      ok: true,
      issues: [],
      checkedCount: 4,
    });
    expect(evaluateEdgeFunctionDrift(EDGE_FUNCTION_REGISTRY, healthyRemote).ok).toBe(true);

    const staleRemote = healthyRemote.map((fn) =>
      fn.slug === "public-benchmarks" ? { ...fn, updated_at: deployedBefore } : fn,
    );
    const staleReport = evaluateEdgeFunctionDrift(EDGE_FUNCTION_REGISTRY, staleRemote, commitMap);
    expect(staleReport.ok).toBe(false);
    expect(staleReport.issues).toEqual([
      expect.objectContaining({ slug: "public-benchmarks", reason: "stale_deployment" }),
    ]);

    const badConfigRemote = healthyRemote.map((fn) => {
      if (fn.slug === "admin-api") return { ...fn, verify_jwt: true };
      if (fn.slug === "inferyard-submit") return { ...fn, status: "REMOVED" };
      return fn;
    });
    const badConfigReport = evaluateEdgeFunctionDrift(EDGE_FUNCTION_REGISTRY, badConfigRemote);
    expect(badConfigReport.ok).toBe(false);
    expect(badConfigReport.issues.map((i) => `${i.slug}:${i.reason}`).sort()).toEqual([
      "admin-api:verify_jwt_mismatch",
      "inferyard-submit:inactive_status",
    ]);

    const missingReport = evaluateEdgeFunctionDrift(
      EDGE_FUNCTION_REGISTRY,
      healthyRemote.filter((fn) => fn.slug !== "inferyard-feedback"),
    );
    expect(missingReport.ok).toBe(false);
    expect(missingReport.issues[0]?.reason).toBe("missing_remote");
  });

  it("fails evaluatePublicBenchmarksSmoke on legacy v2 rows missing agent columns and passes on full v3 rows", () => {
    const expectedAggCols = parseProjectionColumns(AGGREGATE_PROJECTIONS[0]);
    const expectedSubCols = parseProjectionColumns(PUBLIC_SUBMISSION_PROJECTIONS[0]);
    const fullAggRow = Object.fromEntries(expectedAggCols.map((col) => [col, null]));
    const fullSubRow = Object.fromEntries(expectedSubCols.map((col) => [col, null]));

    expect(
      evaluatePublicBenchmarksSmoke(
        { aggregates: [fullAggRow], submissions: [fullSubRow] },
        expectedAggCols,
        expectedSubCols,
      ),
    ).toEqual({ ok: true, errors: [], aggregateCount: 1, submissionCount: 1 });
    expect(
      evaluatePublicBenchmarksSmoke({ aggregates: [], submissions: [] }, expectedAggCols, expectedSubCols).ok,
    ).toBe(true);

    const legacyAggRow = { ...fullAggRow };
    delete legacyAggRow.agent_id;
    delete legacyAggRow.median_agent_metrics;
    const legacyReport = evaluatePublicBenchmarksSmoke(
      { aggregates: [legacyAggRow], submissions: [fullSubRow] },
      expectedAggCols,
      expectedSubCols,
    );
    expect(legacyReport.ok).toBe(false);
    expect(legacyReport.errors[0]).toContain("agent_id");
    expect(legacyReport.errors[0]).toContain("median_agent_metrics");
  });

  it("allows extra /admin DB tools in evaluateSeedDrift while failing on missing or drifted seed data", () => {
    const baseTool: SeedToolComparable = {
      slug: "inferyard",
      name: "InferYard",
      tagline: "Local LLM benchmark workbench",
      summary: "Deterministic local benchmark runner and desktop studio.",
      bestFor: "Developers measuring real local inference speed",
      highlights: ["One", "Two", "Three"],
      category: "resources",
      platforms: ["macos", "windows", "linux"],
      license: "MIT",
      isOpenSource: true,
      pricing: "open",
      hardware: "cpu",
      hardwareNote: undefined,
      websiteUrl: "https://github.com/evolocal/inferyard",
      repoUrl: "https://github.com/evolocal/inferyard",
      repoFullName: "evolocal/inferyard",
      docsUrl: null,
      featured: true,
      published: true,
      verifiedAt: new Date("2026-12-13T00:00:00Z"),
    };
    const localBundle: SeedBundleComparable = {
      tools: [baseTool],
      sources: [{ name: "Ollama", type: "rss", url: "https://ollama.com/blog/rss.xml" }],
    };
    const dbSources = [{ type: "rss", url: "https://ollama.com/blog/rss.xml", query: null }];

    const okReport = evaluateSeedDrift(
      localBundle,
      [
        { ...baseTool, name: " InferYard ", hardwareNote: null, docsUrl: "", verifiedAt: "2026-12-13T00:00:00+00:00" },
        { ...baseTool, slug: "manual-admin-only-tool", name: "Admin Tool" },
      ],
      dbSources,
    );
    expect(okReport.ok).toBe(true);
    expect(okReport.extraDbToolSlugs).toEqual(["manual-admin-only-tool"]);

    expect(evaluateSeedDrift(localBundle, [], dbSources)).toMatchObject({
      ok: false,
      missingToolSlugs: ["inferyard"],
    });
    expect(
      evaluateSeedDrift(localBundle, [{ ...baseTool, tagline: "Outdated tagline in prod" }], dbSources),
    ).toMatchObject({ ok: false, driftedTools: [{ slug: "inferyard", fields: ["tagline"] }] });
    expect(evaluateSeedDrift(localBundle, [baseTool], [])).toMatchObject({
      ok: false,
      missingSourceKeys: ["rss|https://ollama.com/blog/rss.xml|"],
    });

    const realBundle = loadSeedBundle(SEED_DIR);
    expect(evaluateSeedDrift(realBundle, realBundle.tools, realBundle.sources).ok).toBe(true);
  });
});

describe("verify-prod-sync CLI and workflow contracts", () => {
  it("parses verify-prod-sync CLI flags and validates workflow wiring", () => {
    expect(parseVerifyProdSyncArgs(["--check-manifest"])).toEqual({
      checkManifest: true,
      live: false,
      requireSupabaseToken: false,
    });
    expect(parseVerifyProdSyncArgs(["--live", "--require-supabase-token"])).toEqual({
      checkManifest: false,
      live: true,
      requireSupabaseToken: true,
    });
    expect(() => parseVerifyProdSyncArgs([])).toThrow(/Usage/);
    expect(() => parseVerifyProdSyncArgs(["--bogus"])).toThrow(/Unknown option/);

    const deployYml = readFileSync(path.join(ROOT, ".github", "workflows", "deploy-supabase.yml"), "utf8");
    expect(deployYml).toContain("group: supabase-prod-deploy");
    expect(deployYml).toContain("fetch-depth: 0");
    expect(deployYml).toContain("npm run db:migrate");
    expect(deployYml).toContain("scripts/deploy-supabase-functions.ts");
    expect(deployYml).toContain("npm run db:seed -- --update");
    expect(deployYml).toContain("npm run db:seed -- --update --prune --dry-run");
    expect(deployYml).toContain("if: github.event_name != 'workflow_dispatch' || inputs.verify_live");
    expect(deployYml).toContain("npm run verify:prod-sync -- --live --require-supabase-token");
    expect(deployYml).toContain("[Website Deploy] Supabase production sync failed");

    const ciYml = readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf8");
    expect(ciYml).toContain("supabase-manifest");
    expect(ciYml).toContain("npm run verify:prod-sync -- --check-manifest");

    const dailyYml = readFileSync(path.join(ROOT, ".github", "workflows", "ingest-and-deploy.yml"), "utf8");
    expect(dailyYml).toContain("fetch-depth: 0");
    expect(dailyYml).toContain("npm run verify:prod-sync -- --live");
  });

  it("applies explicit AbortSignal timeouts and structured failure diagnostics on live HTTP smoke checks", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const seenSignals: Array<AbortSignal | null | undefined> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      seenSignals.push(init?.signal);
      const url = String(input);
      if (url.includes("/functions/v1/public-benchmarks")) {
        return new Response("upstream error", { status: 502 });
      }
      return new Response(JSON.stringify({ error: "unexpected_error" }), { status: 401 });
    };

    const failures: string[] = [];
    await checkLiveEdgeHttpSmoke(failures, {
      supabaseUrl: "https://demo-proj.supabase.co",
      fetchImpl: mockFetch,
    });

    expect(seenSignals).toHaveLength(2);
    for (const signal of seenSignals) {
      expect(signal).toBeInstanceOf(AbortSignal);
    }
    expect(failures).toHaveLength(2);
    const logs = errSpy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
    expect(logs.map((entry) => entry.event)).toEqual([
      "verify_smoke_benchmarks_failed",
      "verify_smoke_submit_unexpected_error_code",
    ]);
    for (const entry of logs) {
      expect(entry.component).toBe("script:verify-prod-sync");
      expect(typeof entry.elapsed_ms).toBe("number");
    }
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

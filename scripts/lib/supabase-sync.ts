import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

export {
  evaluateEdgeFunctionDrift,
  evaluateMigrationDrift,
  evaluatePublicBenchmarksSmoke,
  evaluateSeedDrift,
  parseProjectionColumns,
  type EdgeFunctionDriftIssue,
  type EdgeFunctionDriftReport,
  type MigrationDriftReport,
  type PublicBenchmarksSmokeReport,
  type RemoteEdgeFunction,
  type SeedBundleComparable,
  type SeedDriftReport,
  type SeedSourceComparable,
  type SeedToolComparable,
  type SeedToolFieldDiff,
} from "./supabase-drift";

export interface EdgeFunctionRegistryEntry {
  readonly slug: "admin-api" | "inferyard-feedback" | "inferyard-submit" | "public-benchmarks";
  readonly verifyJwt: boolean;
  readonly entrypoint: "index.ts";
}

export const EDGE_FUNCTION_REGISTRY = [
  { slug: "admin-api", verifyJwt: false, entrypoint: "index.ts" },
  { slug: "inferyard-feedback", verifyJwt: false, entrypoint: "index.ts" },
  { slug: "inferyard-submit", verifyJwt: false, entrypoint: "index.ts" },
  { slug: "public-benchmarks", verifyJwt: false, entrypoint: "index.ts" },
] as const satisfies readonly EdgeFunctionRegistryEntry[];

export type EdgeFunctionSlug = (typeof EDGE_FUNCTION_REGISTRY)[number]["slug"];

const PROJECT_REF_RE = /^[a-z0-9]{20}$/;
const PROJECT_REF_FALLBACK_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SUPABASE_HOST_RE = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.supabase\.co$/;

const drizzleJournalSchema = z.object({
  entries: z.array(
    z.object({
      idx: z.number().int().nonnegative(),
      tag: z.string().min(1),
      when: z.number().int().nonnegative(),
    }),
  ),
});

export interface EdgeFunctionManifestResult {
  readonly functions: EdgeFunctionSlug[];
  readonly checkedFiles: number;
  readonly checkedImports: number;
}

export interface DrizzleMigrationRecord {
  readonly idx: number;
  readonly tag: string;
  readonly when: number;
  readonly fileName: string;
  readonly hash: string;
}

export interface SupabaseDeployScope {
  readonly runMigrations: boolean;
  readonly functions: EdgeFunctionSlug[];
  readonly syncSeed: boolean;
}

const REGISTERED_SLUGS = new Set<string>(EDGE_FUNCTION_REGISTRY.map((entry) => entry.slug));

const normalizeRepoPath = (filePath: string): string =>
  filePath.replaceAll("\\", "/").replace(/^\.\//, "");

export function isRegisteredEdgeFunctionSlug(value: string): value is EdgeFunctionSlug {
  return REGISTERED_SLUGS.has(value);
}

export function extractSupabaseProjectRef(supabaseUrl?: string, explicitRef?: string): string {
  const trimmedRef = explicitRef?.trim();
  if (trimmedRef) {
    if (PROJECT_REF_RE.test(trimmedRef) || PROJECT_REF_FALLBACK_RE.test(trimmedRef)) {
      return trimmedRef;
    }
    throw new Error(`Invalid Supabase project ref: "${trimmedRef}"`);
  }

  const trimmedUrl = supabaseUrl?.trim();
  if (!trimmedUrl) {
    throw new Error(
      "Missing Supabase project ref: set SUPABASE_PROJECT_REF or NEXT_PUBLIC_SUPABASE_URL",
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmedUrl);
  } catch {
    throw new Error(`Invalid NEXT_PUBLIC_SUPABASE_URL: "${trimmedUrl}"`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`NEXT_PUBLIC_SUPABASE_URL must use https: "${trimmedUrl}"`);
  }
  const match = SUPABASE_HOST_RE.exec(parsed.hostname);
  if (!match?.[1]) {
    throw new Error(
      `Could not extract Supabase project ref from "${trimmedUrl}" (expected https://<ref>.supabase.co)`,
    );
  }
  return match[1];
}

export function discoverEdgeFunctionDirs(functionsDir: string): string[] {
  if (!existsSync(functionsDir) || !statSync(functionsDir).isDirectory()) {
    throw new Error(`Edge functions directory not found: ${functionsDir}`);
  }
  return readdirSync(functionsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".") && entry.name !== "_shared")
    .map((entry) => entry.name)
    .sort();
}

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

const STATIC_FROM_IMPORT_RE =
  /(?:^|\n)[ \t]*(?:import|export)(?:\s+type)?\s+(?:\*(?:\s+as\s+[A-Za-z_$][\w$]*)?|\{[^;='"`]*\}|[A-Za-z_$][\w$]*(?:\s*,\s*(?:\*\s+as\s+[A-Za-z_$][\w$]*|\{[^;='"`]*\}))?)\s+from\s+["'](\.\.?\/[^"']+)["']/g;
const SIDE_EFFECT_IMPORT_RE = /(?:^|\n)[ \t]*import\s+["'](\.\.?\/[^"']+)["']/g;
const DYNAMIC_IMPORT_RE = /(?:^|\n)[ \t]*(?!\/\/|\*)[^\n]*?\bimport\s*\(\s*["'](\.\.?\/[^"']+)["']\s*\)/g;

function extractRelativeImportSpecifiers(source: string): string[] {
  const specifiers: string[] = [];
  for (const pattern of [STATIC_FROM_IMPORT_RE, SIDE_EFFECT_IMPORT_RE, DYNAMIC_IMPORT_RE]) {
    pattern.lastIndex = 0;
    for (const match of source.matchAll(pattern)) {
      if (match[1]) specifiers.push(match[1]);
    }
  }
  return specifiers;
}

export function verifyEdgeFunctionManifest(functionsDir: string): EdgeFunctionManifestResult {
  const discovered = discoverEdgeFunctionDirs(functionsDir);
  const expected = EDGE_FUNCTION_REGISTRY.map((entry) => entry.slug).sort();
  const discoveredSet = new Set(discovered);
  const expectedSet = new Set<string>(expected);

  const unregistered = discovered.filter((slug) => !expectedSet.has(slug));
  const missing = expected.filter((slug) => !discoveredSet.has(slug));
  if (unregistered.length > 0 || missing.length > 0) {
    const parts: string[] = [];
    if (unregistered.length > 0) parts.push(`unregistered directories: ${unregistered.join(", ")}`);
    if (missing.length > 0) parts.push(`missing registered directories: ${missing.join(", ")}`);
    throw new Error(
      `Edge Function manifest mismatch (${parts.join("; ")}). Update EDGE_FUNCTION_REGISTRY in scripts/lib/supabase-sync.ts.`,
    );
  }

  let checkedFiles = 0;
  let checkedImports = 0;
  const dirsToScan: string[] = [];

  for (const entry of EDGE_FUNCTION_REGISTRY) {
    const fnDir = path.join(functionsDir, entry.slug);
    const entrypointPath = path.join(fnDir, entry.entrypoint);
    if (!existsSync(entrypointPath) || !statSync(entrypointPath).isFile()) {
      throw new Error(`Edge Function "${entry.slug}" is missing entrypoint ${entry.entrypoint}`);
    }
    dirsToScan.push(fnDir);
  }

  const sharedDir = path.join(functionsDir, "_shared");
  if (existsSync(sharedDir) && statSync(sharedDir).isDirectory()) {
    dirsToScan.push(sharedDir);
  }

  for (const dir of dirsToScan) {
    for (const filePath of collectTsFiles(dir)) {
      checkedFiles += 1;
      const specifiers = extractRelativeImportSpecifiers(readFileSync(filePath, "utf8"));
      for (const spec of specifiers) {
        checkedImports += 1;
        const resolvedTarget = path.resolve(path.dirname(filePath), spec);
        if (!existsSync(resolvedTarget) || !statSync(resolvedTarget).isFile()) {
          const relFile = path.relative(functionsDir, filePath);
          throw new Error(
            `Broken relative import "${spec}" in supabase/functions/${relFile} (resolved to ${resolvedTarget})`,
          );
        }
      }
    }
  }

  return { functions: [...expected], checkedFiles, checkedImports };
}

export function resolveEdgeFunctionSourcePaths(
  repoRoot: string,
): Record<EdgeFunctionSlug, string[]> {
  const functionsDir = path.join(repoRoot, "supabase", "functions");
  const pathsBySlug: Record<string, string[]> = {};

  for (const entry of EDGE_FUNCTION_REGISTRY) {
    const fnDir = path.join(functionsDir, entry.slug);
    if (!existsSync(fnDir) || !statSync(fnDir).isDirectory()) {
      throw new Error(`Edge Function directory not found: supabase/functions/${entry.slug}`);
    }

    const visited = new Set<string>();
    const pending = collectTsFiles(fnDir).map((filePath) => path.resolve(filePath));

    while (pending.length > 0) {
      const current = pending.pop();
      if (current === undefined || visited.has(current)) continue;
      visited.add(current);
      if (!current.endsWith(".ts")) continue;

      for (const spec of extractRelativeImportSpecifiers(readFileSync(current, "utf8"))) {
        const resolvedTarget = path.resolve(path.dirname(current), spec);
        if (!existsSync(resolvedTarget) || !statSync(resolvedTarget).isFile()) {
          const relFile = normalizeRepoPath(path.relative(repoRoot, current));
          throw new Error(
            `Broken relative import "${spec}" in ${relFile} (resolved to ${resolvedTarget})`,
          );
        }
        pending.push(resolvedTarget);
      }
    }

    pathsBySlug[entry.slug] = [...visited]
      .map((filePath) => normalizeRepoPath(path.relative(repoRoot, filePath)))
      .sort();
  }

  return pathsBySlug;
}

export function readDrizzleJournalMigrations(drizzleDir: string): DrizzleMigrationRecord[] {
  const journalPath = path.join(drizzleDir, "meta", "_journal.json");
  if (!existsSync(journalPath)) {
    throw new Error(`Drizzle journal not found: ${journalPath}`);
  }

  let rawJson: unknown;
  try {
    rawJson = JSON.parse(readFileSync(journalPath, "utf8"));
  } catch (error) {
    throw new Error(
      `Failed to parse ${journalPath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const parsed = drizzleJournalSchema.safeParse(rawJson);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid Drizzle journal ${journalPath}: ${detail}`);
  }
  if (parsed.data.entries.length === 0) {
    throw new Error(`Drizzle journal has no migration entries: ${journalPath}`);
  }

  const seenTags = new Set<string>();
  const migrations: DrizzleMigrationRecord[] = [];
  for (const [i, entry] of parsed.data.entries.entries()) {
    if (entry.idx !== i) {
      throw new Error(
        `Drizzle journal idx must be sequential (expected ${i}, got ${entry.idx} for tag "${entry.tag}")`,
      );
    }
    if (seenTags.has(entry.tag)) {
      throw new Error(`Duplicate migration tag in Drizzle journal: "${entry.tag}"`);
    }
    seenTags.add(entry.tag);

    const fileName = `${entry.tag}.sql`;
    const sqlPath = path.join(drizzleDir, fileName);
    if (!existsSync(sqlPath) || !statSync(sqlPath).isFile()) {
      throw new Error(`Missing SQL migration file referenced by _journal.json: ${fileName}`);
    }
    const hash = createHash("sha256").update(readFileSync(sqlPath)).digest("hex");
    migrations.push({ idx: entry.idx, tag: entry.tag, when: entry.when, fileName, hash });
  }
  return migrations;
}

export function verifyDrizzleJournalParity(drizzleDir: string): {
  migrations: DrizzleMigrationRecord[];
} {
  const migrations = readDrizzleJournalMigrations(drizzleDir);
  const expectedFiles = new Set(migrations.map((m) => m.fileName));
  const diskSqlFiles = readdirSync(drizzleDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".sql"))
    .map((entry) => entry.name)
    .sort();

  const orphanFiles = diskSqlFiles.filter((file) => !expectedFiles.has(file));
  if (orphanFiles.length > 0) {
    throw new Error(
      `Orphan SQL migration file(s) not listed in drizzle/meta/_journal.json: ${orphanFiles.join(", ")}`,
    );
  }
  return { migrations };
}

export function selectChangedEdgeFunctions(changedFiles: readonly string[]): EdgeFunctionSlug[] {
  const normalized = changedFiles.map(normalizeRepoPath);
  const deployAll = normalized.some(
    (file) =>
      file.startsWith("supabase/functions/_shared/") ||
      file === "supabase/config.toml" ||
      file === "scripts/lib/supabase-sync.ts",
  );
  if (deployAll) {
    return EDGE_FUNCTION_REGISTRY.map((entry) => entry.slug).sort();
  }

  const matched = new Set<EdgeFunctionSlug>();
  for (const file of normalized) {
    if (!file.startsWith("supabase/functions/")) continue;
    const slug = file.slice("supabase/functions/".length).split("/")[0] ?? "";
    if (isRegisteredEdgeFunctionSlug(slug)) matched.add(slug);
  }
  return [...matched].sort();
}

export function detectSupabaseDeployScope(changedFiles: readonly string[]): SupabaseDeployScope {
  const normalized = changedFiles.map(normalizeRepoPath);
  return {
    runMigrations: normalized.some((file) => file.startsWith("drizzle/")),
    functions: selectChangedEdgeFunctions(normalized),
    syncSeed: normalized.some((file) => file.startsWith("content/seed/")),
  };
}

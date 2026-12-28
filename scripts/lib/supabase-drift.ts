export interface MigrationEntryLike {
  readonly tag: string;
  readonly hash: string;
}

export interface EdgeFunctionEntryLike {
  readonly slug: string;
  readonly verifyJwt: boolean;
}

export interface MigrationDriftReport {
  readonly ok: boolean;
  readonly missingTags: string[];
  readonly appliedCount: number;
  readonly expectedCount: number;
}

export interface RemoteEdgeFunction {
  readonly slug: string;
  readonly status: string;
  readonly verify_jwt: boolean;
  readonly updated_at: number;
  readonly version?: number;
}

export interface EdgeFunctionDriftIssue {
  readonly slug: string;
  readonly reason: "missing_remote" | "inactive_status" | "verify_jwt_mismatch" | "stale_deployment";
  readonly detail: string;
}

export interface EdgeFunctionDriftReport {
  readonly ok: boolean;
  readonly issues: EdgeFunctionDriftIssue[];
  readonly checkedCount: number;
}

export interface PublicBenchmarksSmokeReport {
  readonly ok: boolean;
  readonly errors: string[];
  readonly aggregateCount: number;
  readonly submissionCount: number;
}

interface SeedToolComparablePresentation {
  readonly highlights?: readonly string[];
  readonly platforms?: readonly string[];
  readonly hardwareNote?: string | null;
}

interface SeedToolComparableLinks {
  readonly repoUrl?: string | null;
  readonly repoFullName?: string | null;
  readonly docsUrl?: string | null;
}

interface SeedToolComparablePublishing {
  readonly featured?: boolean;
  readonly published?: boolean;
  readonly verifiedAt?: Date | string | null;
}

export interface SeedToolComparable
  extends SeedToolComparablePresentation,
    SeedToolComparableLinks,
    SeedToolComparablePublishing {
  readonly slug: string;
  readonly name: string;
  readonly tagline: string;
  readonly summary: string;
  readonly bestFor: string;
  readonly category: string;
  readonly license: string;
  readonly isOpenSource: boolean;
  readonly pricing: string;
  readonly hardware: string;
  readonly websiteUrl: string;
}

export interface SeedSourceComparable {
  readonly name?: string;
  readonly type: string;
  readonly url?: string | null;
  readonly query?: string | null;
}

export interface SeedBundleComparable {
  readonly tools: readonly SeedToolComparable[];
  readonly sources: readonly SeedSourceComparable[];
}

export interface SeedToolFieldDiff {
  readonly slug: string;
  readonly fields: string[];
}

export interface SeedDriftReport {
  readonly ok: boolean;
  readonly missingToolSlugs: string[];
  readonly driftedTools: SeedToolFieldDiff[];
  readonly extraDbToolSlugs: string[];
  readonly missingSourceKeys: string[];
  readonly expectedToolCount: number;
  readonly dbToolCount: number;
  readonly expectedSourceCount: number;
  readonly dbSourceCount: number;
}

export function evaluateMigrationDrift(
  expected: readonly MigrationEntryLike[],
  appliedHashes: Iterable<string>,
): MigrationDriftReport {
  const applied = new Set(Array.from(appliedHashes, (hash) => hash.trim().toLowerCase()));
  const missingTags = expected
    .filter((migration) => !applied.has(migration.hash.toLowerCase()))
    .map((migration) => migration.tag);
  return {
    ok: missingTags.length === 0,
    missingTags,
    appliedCount: applied.size,
    expectedCount: expected.length,
  };
}

export function evaluateEdgeFunctionDrift(
  registry: readonly EdgeFunctionEntryLike[],
  remoteFunctions: readonly RemoteEdgeFunction[],
  latestCommitMsBySlug?: Readonly<Record<string, number>>,
): EdgeFunctionDriftReport {
  const remoteBySlug = new Map(remoteFunctions.map((fn) => [fn.slug, fn]));
  const issues: EdgeFunctionDriftIssue[] = [];

  for (const entry of registry) {
    const remote = remoteBySlug.get(entry.slug);
    if (!remote) {
      issues.push({
        slug: entry.slug,
        reason: "missing_remote",
        detail: "Function is registered locally but missing in Supabase project",
      });
      continue;
    }
    if (remote.status !== "ACTIVE") {
      issues.push({
        slug: entry.slug,
        reason: "inactive_status",
        detail: `Expected status ACTIVE, got ${remote.status}`,
      });
    }
    if (remote.verify_jwt !== entry.verifyJwt) {
      issues.push({
        slug: entry.slug,
        reason: "verify_jwt_mismatch",
        detail: `Expected verify_jwt=${entry.verifyJwt}, got ${remote.verify_jwt}`,
      });
    }

    const commitMs = latestCommitMsBySlug?.[entry.slug];
    if (typeof commitMs === "number" && Number.isFinite(commitMs)) {
      if (!Number.isFinite(remote.updated_at) || remote.updated_at < commitMs) {
        const remoteIso = Number.isFinite(remote.updated_at)
          ? new Date(remote.updated_at).toISOString()
          : String(remote.updated_at);
        issues.push({
          slug: entry.slug,
          reason: "stale_deployment",
          detail: `Remote updated_at (${remoteIso}) is older than latest commit (${new Date(commitMs).toISOString()})`,
        });
      }
    }
  }

  return { ok: issues.length === 0, issues, checkedCount: registry.length };
}

export function parseProjectionColumns(projection: string): string[] {
  return projection
    .split(",")
    .map((col) => col.trim())
    .filter((col) => col.length > 0);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function checkSampleColumns(
  rows: readonly unknown[],
  label: string,
  expectedCols: readonly string[],
  errors: string[],
): void {
  if (rows.length === 0) return;
  const sample = rows[0];
  if (!isPlainRecord(sample)) {
    errors.push(`public-benchmarks ${label}[0] is not a JSON object`);
    return;
  }
  const missing = expectedCols.filter((col) => !Object.prototype.hasOwnProperty.call(sample, col));
  if (missing.length > 0) {
    errors.push(`public-benchmarks ${label}[0] missing columns: ${missing.join(", ")}`);
  }
}

export function evaluatePublicBenchmarksSmoke(
  payload: unknown,
  expectedAggregateCols: readonly string[],
  expectedSubmissionCols: readonly string[],
): PublicBenchmarksSmokeReport {
  if (!isPlainRecord(payload)) {
    return {
      ok: false,
      errors: ["public-benchmarks payload must be a JSON object"],
      aggregateCount: 0,
      submissionCount: 0,
    };
  }

  const errors: string[] = [];
  const { aggregates, submissions } = payload;
  if (!Array.isArray(aggregates)) errors.push("public-benchmarks payload missing aggregates array");
  if (!Array.isArray(submissions)) errors.push("public-benchmarks payload missing submissions array");
  if (!Array.isArray(aggregates) || !Array.isArray(submissions)) {
    return { ok: false, errors, aggregateCount: 0, submissionCount: 0 };
  }

  checkSampleColumns(aggregates, "aggregates", expectedAggregateCols, errors);
  checkSampleColumns(submissions, "submissions", expectedSubmissionCols, errors);
  return {
    ok: errors.length === 0,
    errors,
    aggregateCount: aggregates.length,
    submissionCount: submissions.length,
  };
}

const normStr = (value: string): string => value.trim();
const normNullable = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};
const normStrArray = (values: readonly string[] | undefined): string[] =>
  (values ?? []).map((item) => item.trim());
const arraysEqual = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((val, idx) => val === b[idx]);

function normUtcDate(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? trimmed : parsed.toISOString().slice(0, 10);
}

const seedSourceKey = (source: SeedSourceComparable): string =>
  `${source.type.trim()}|${(source.url ?? "").trim()}|${(source.query ?? "").trim()}`;

function diffSeedToolFields(local: SeedToolComparable, db: SeedToolComparable): string[] {
  const diffs: string[] = [];
  if (normStr(local.name) !== normStr(db.name)) diffs.push("name");
  if (normStr(local.tagline) !== normStr(db.tagline)) diffs.push("tagline");
  if (normStr(local.summary) !== normStr(db.summary)) diffs.push("summary");
  if (normStr(local.bestFor) !== normStr(db.bestFor)) diffs.push("bestFor");
  if (!arraysEqual(normStrArray(local.highlights), normStrArray(db.highlights))) diffs.push("highlights");
  if (normStr(local.category) !== normStr(db.category)) diffs.push("category");
  if (!arraysEqual(normStrArray(local.platforms), normStrArray(db.platforms))) diffs.push("platforms");
  if (normStr(local.license) !== normStr(db.license)) diffs.push("license");
  if (Boolean(local.isOpenSource) !== Boolean(db.isOpenSource)) diffs.push("isOpenSource");
  if (normStr(local.pricing) !== normStr(db.pricing)) diffs.push("pricing");
  if (normStr(local.hardware) !== normStr(db.hardware)) diffs.push("hardware");
  if (normNullable(local.hardwareNote) !== normNullable(db.hardwareNote)) diffs.push("hardwareNote");
  if (normStr(local.websiteUrl) !== normStr(db.websiteUrl)) diffs.push("websiteUrl");
  if (normNullable(local.repoUrl) !== normNullable(db.repoUrl)) diffs.push("repoUrl");
  if (normNullable(local.repoFullName) !== normNullable(db.repoFullName)) diffs.push("repoFullName");
  if (normNullable(local.docsUrl) !== normNullable(db.docsUrl)) diffs.push("docsUrl");
  if (Boolean(local.featured ?? false) !== Boolean(db.featured ?? false)) diffs.push("featured");
  if (Boolean(local.published ?? true) !== Boolean(db.published ?? true)) diffs.push("published");
  if (normUtcDate(local.verifiedAt) !== normUtcDate(db.verifiedAt)) diffs.push("verifiedAt");
  return diffs;
}

export function evaluateSeedDrift(
  localBundle: SeedBundleComparable,
  dbTools: readonly SeedToolComparable[],
  dbSources: readonly SeedSourceComparable[],
): SeedDriftReport {
  const dbToolBySlug = new Map(dbTools.map((tool) => [tool.slug, tool]));
  const localSlugs = new Set<string>();
  const missingToolSlugs: string[] = [];
  const driftedTools: SeedToolFieldDiff[] = [];

  for (const localTool of localBundle.tools) {
    localSlugs.add(localTool.slug);
    const dbTool = dbToolBySlug.get(localTool.slug);
    if (!dbTool) {
      missingToolSlugs.push(localTool.slug);
      continue;
    }
    const fields = diffSeedToolFields(localTool, dbTool);
    if (fields.length > 0) driftedTools.push({ slug: localTool.slug, fields });
  }

  const extraDbToolSlugs = dbTools
    .map((tool) => tool.slug)
    .filter((slug) => !localSlugs.has(slug))
    .sort();
  const dbSourceKeys = new Set(dbSources.map(seedSourceKey));
  const missingSourceKeys = [...new Set(localBundle.sources.map(seedSourceKey))]
    .filter((key) => !dbSourceKeys.has(key))
    .sort();

  missingToolSlugs.sort();
  driftedTools.sort((a, b) => a.slug.localeCompare(b.slug));

  return {
    ok: missingToolSlugs.length === 0 && driftedTools.length === 0 && missingSourceKeys.length === 0,
    missingToolSlugs,
    driftedTools,
    extraDbToolSlugs,
    missingSourceKeys,
    expectedToolCount: localBundle.tools.length,
    dbToolCount: dbTools.length,
    expectedSourceCount: localBundle.sources.length,
    dbSourceCount: dbSources.length,
  };
}

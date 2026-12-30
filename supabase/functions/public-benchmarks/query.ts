export type PublicBenchmarksScope = "all" | "aggregates" | "submissions";

interface PublicBenchmarksEntityFilters {
  suite: string | null;
  hardwareClass: string | null;
  artifactId: string | null;
}

interface PublicBenchmarksRuntimeFilters {
  engine: string | null;
}

interface PublicBenchmarksSnapshotFilters {
  before: string | null;
  q: string | null;
}

interface PublicBenchmarksPageFilters {
  page: number | null;
  pageSize: number | null;
}

export interface PublicBenchmarksQuery
  extends PublicBenchmarksEntityFilters,
    PublicBenchmarksRuntimeFilters,
    PublicBenchmarksSnapshotFilters,
    PublicBenchmarksPageFilters {
  scope: PublicBenchmarksScope;
  excludeSmoke: boolean;
  unsupportedSuite: boolean;
  rowCapOverride: number | null;
  offset: number;
}

const SAFE_SUITE_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const SAFE_HARDWARE_RE = /^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u;
const SAFE_ARTIFACT_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/;
const SAFE_ENGINE_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const SAFE_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;
const MAX_QUERY_OFFSET = 100_000;
const MAX_PAGE_SIZE = 100;
const MAX_PAGE_NUMBER = 10_000;
const SVG_SUITE = "zh-svg-pelican";
const SMOKE_SUITE = "zh-smoke";

function escapeIlike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

function quotePostgrestFilter(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export function parsePublicBenchmarksQuery(rawUrl: string, defaultCap: number): PublicBenchmarksQuery {
  let params: URLSearchParams;
  try {
    params = new URL(rawUrl).searchParams;
  } catch {
    return {
      suite: null,
      hardwareClass: null,
      artifactId: null,
      engine: null,
      before: null,
      q: null,
      page: null,
      pageSize: null,
      scope: "all",
      excludeSmoke: false,
      unsupportedSuite: false,
      rowCapOverride: null,
      offset: 0,
    };
  }

  const rawSuite = params.get("suite")?.trim().toLowerCase() ?? "";
  const unsupportedSuite = rawSuite === SVG_SUITE;
  const suite =
    rawSuite && !unsupportedSuite && SAFE_SUITE_RE.test(rawSuite) ? rawSuite : null;

  const rawHw = params.get("hardware")?.trim().toLowerCase() ?? "";
  const hardwareClass = rawHw && SAFE_HARDWARE_RE.test(rawHw) ? rawHw : null;

  const rawArtifact = params.get("artifact")?.trim() ?? "";
  const artifactId = rawArtifact && SAFE_ARTIFACT_RE.test(rawArtifact) ? rawArtifact : null;

  const rawEngine = params.get("engine")?.trim().toLowerCase() ?? "";
  const engine = rawEngine && SAFE_ENGINE_RE.test(rawEngine) ? rawEngine : null;

  const rawBefore = params.get("before")?.trim() ?? "";
  const before =
    rawBefore && SAFE_ISO_RE.test(rawBefore) && !Number.isNaN(Date.parse(rawBefore))
      ? rawBefore
      : null;

  const rawQ = params.get("q")?.trim().slice(0, 120) ?? "";
  const q = rawQ.length > 0 ? rawQ : null;

  const rawScope = params.get("scope")?.trim().toLowerCase() ?? "";
  const scope: PublicBenchmarksScope =
    rawScope === "aggregates" || rawScope === "submissions" ? rawScope : "all";

  const excludeSmoke = params.get("exclude_smoke") === "1";

  const rawPage = params.get("page")?.trim() ?? "";
  let page: number | null = null;
  if (/^[1-9]\d*$/.test(rawPage)) {
    const parsed = Number(rawPage);
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      page = Math.min(parsed, MAX_PAGE_NUMBER);
    }
  }

  const rawPageSize = params.get("page_size")?.trim() ?? "";
  let pageSize: number | null = null;
  if (/^[1-9]\d*$/.test(rawPageSize)) {
    const parsed = Number(rawPageSize);
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      pageSize = Math.min(parsed, MAX_PAGE_SIZE);
    }
  }

  const rawLimit = params.get("limit")?.trim() ?? "";
  let rowCapOverride: number | null = null;
  if (/^[1-9]\d*$/.test(rawLimit)) {
    const parsed = Number(rawLimit);
    if (Number.isInteger(parsed) && parsed > 0) {
      rowCapOverride = Math.min(parsed, defaultCap);
    }
  }

  const rawOffset = params.get("offset")?.trim() ?? "";
  let offset = 0;
  if (/^\d+$/.test(rawOffset)) {
    const parsed = Number(rawOffset);
    if (Number.isSafeInteger(parsed) && parsed >= 0) {
      offset = Math.min(parsed, MAX_QUERY_OFFSET);
    }
  }

  return {
    suite,
    hardwareClass,
    artifactId,
    engine,
    before,
    q,
    page,
    pageSize,
    scope,
    excludeSmoke,
    unsupportedSuite,
    rowCapOverride,
    offset,
  };
}

function projectionHasColumn(columns: string | undefined, name: string): boolean {
  if (columns === undefined) return true;
  return columns.split(",").some((col) => col.trim() === name);
}

export function applyPostgrestFilters(
  url: URL,
  query: PublicBenchmarksQuery,
  view: "public_community_aggregates" | "public_benchmark_submissions" = "public_community_aggregates",
  columns?: string,
): void {
  if (query.unsupportedSuite) {
    url.searchParams.set("suite", "eq.__unsupported__");
  } else if (query.suite) {
    url.searchParams.set("suite", `eq.${query.suite}`);
  } else if (query.excludeSmoke) {
    url.searchParams.set("suite", `not.in.(${SVG_SUITE},${SMOKE_SUITE})`);
  } else {
    url.searchParams.set("suite", `neq.${SVG_SUITE}`);
  }
  if (query.hardwareClass) {
    url.searchParams.set("hardware_class", `eq.${query.hardwareClass}`);
  }
  if (query.artifactId) {
    url.searchParams.set("artifact_id", `eq.${query.artifactId}`);
  }
  if (query.engine) {
    url.searchParams.set("engine", `eq.${query.engine}`);
  }
  if (view === "public_benchmark_submissions") {
    if (query.before) {
      url.searchParams.set("verified_at", `lte.${query.before}`);
    }
    if (query.q) {
      const pattern = quotePostgrestFilter(`%${escapeIlike(query.q)}%`);
      const clauses = [
        ...(projectionHasColumn(columns, "model_title") ? [`model_title.ilike.${pattern}`] : []),
        `artifact_id.ilike.${pattern}`,
        `hardware_label.ilike.${pattern}`,
        `engine.ilike.${pattern}`,
        `submitter_login.ilike.${pattern}`,
      ];
      url.searchParams.set("or", `(${clauses.join(",")})`);
    }
  }
}

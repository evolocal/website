export type PublicBenchmarksScope = "all" | "aggregates" | "submissions";

interface PublicBenchmarksEntityFilters {
  suite: string | null;
  hardwareClass: string | null;
  artifactId: string | null;
}

interface PublicBenchmarksRuntimeFilters {
  engine: string | null;
}

export interface PublicBenchmarksQuery
  extends PublicBenchmarksEntityFilters,
    PublicBenchmarksRuntimeFilters {
  scope: PublicBenchmarksScope;
  excludeSmoke: boolean;
  rowCapOverride: number | null;
  offset: number;
}

const SAFE_SUITE_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const SAFE_HARDWARE_RE = /^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u;
const SAFE_ARTIFACT_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,159}$/;
const SAFE_ENGINE_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const MAX_QUERY_OFFSET = 100_000;
const SVG_SUITE = "zh-svg-pelican";
const SMOKE_SUITE = "zh-smoke";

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
      scope: "all",
      excludeSmoke: false,
      rowCapOverride: null,
      offset: 0,
    };
  }

  const rawSuite = params.get("suite")?.trim().toLowerCase() ?? "";
  const suite =
    rawSuite && rawSuite !== SVG_SUITE && SAFE_SUITE_RE.test(rawSuite) ? rawSuite : null;

  const rawHw = params.get("hardware")?.trim().toLowerCase() ?? "";
  const hardwareClass = rawHw && SAFE_HARDWARE_RE.test(rawHw) ? rawHw : null;

  const rawArtifact = params.get("artifact")?.trim() ?? "";
  const artifactId = rawArtifact && SAFE_ARTIFACT_RE.test(rawArtifact) ? rawArtifact : null;

  const rawEngine = params.get("engine")?.trim().toLowerCase() ?? "";
  const engine = rawEngine && SAFE_ENGINE_RE.test(rawEngine) ? rawEngine : null;

  const rawScope = params.get("scope")?.trim().toLowerCase() ?? "";
  const scope: PublicBenchmarksScope =
    rawScope === "aggregates" || rawScope === "submissions" ? rawScope : "all";

  const excludeSmoke = params.get("exclude_smoke") === "1";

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
    scope,
    excludeSmoke,
    rowCapOverride,
    offset,
  };
}

export function applyPostgrestFilters(url: URL, query: PublicBenchmarksQuery): void {
  if (query.suite) {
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
}

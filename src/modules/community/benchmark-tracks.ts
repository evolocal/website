import { AGENT_INTERACTION_SUITE, AGENT_SORT_KEYS } from "@/modules/community/agent-interaction";
import type { SortKey } from "@/modules/community/benchmark-types";
import { OS_OPS_KEYS, OS_OPS_SUITE } from "@/modules/community/os-ops";
import { SVG_SUITE, VISION_SUITE } from "@/modules/community/suites";

export const CORE_SUITE = "zh-core" as const;
export const SMOKE_SUITE = "zh-smoke" as const;

export const CORE_CATEGORY_KEYS = [
  "instruction",
  "extraction",
  "qa",
  "math",
  "classification",
  "structured",
] as const;
export type CoreCategoryKey = (typeof CORE_CATEGORY_KEYS)[number];

export const VISION_CATEGORY_KEYS = [
  "vision_ocr",
  "vision_chart",
  "vision_struct",
  "vision_spatial",
  "vision_dev_multi",
] as const;
export type VisionCategoryKey = (typeof VISION_CATEGORY_KEYS)[number];

export const TRACK_SLUGS = ["core", "vision", "os-ops", "agent", "pelican"] as const;
export type TrackSlug = (typeof TRACK_SLUGS)[number];

export const SCORED_TRACK_SLUGS = ["core", "vision", "os-ops", "agent"] as const;
export type ScoredTrackSlug = (typeof SCORED_TRACK_SLUGS)[number];

export const PROVENANCE_SCOPES = ["unified", "official", "community"] as const;
export type ProvenanceScope = (typeof PROVENANCE_SCOPES)[number];

export const TRACK_VIEW_MODES = ["table", "pareto", "matrix"] as const;
export type TrackViewMode = (typeof TRACK_VIEW_MODES)[number];

export type TrackExtraFacet = "agent" | "contextTier" | "scenario" | "reasoning";

export interface BenchmarkTrackSpec {
  readonly slug: TrackSlug;
  readonly suiteId: string;
  readonly kind: "scored_table" | "visual_gallery";
  readonly routePath: string;
  readonly supportedViews: readonly TrackViewMode[];
  readonly defaultSort: SortKey;
  readonly sortKeys: readonly SortKey[];
  readonly subScoreKeys: readonly string[];
  readonly extraFacets: readonly TrackExtraFacet[];
  readonly bundleVersionHint: string;
}

export const BENCHMARK_TRACK_SPECS: Readonly<Record<TrackSlug, BenchmarkTrackSpec>> = {
  core: {
    slug: "core",
    suiteId: CORE_SUITE,
    kind: "scored_table",
    routePath: "/benchmarks/core",
    supportedViews: ["table", "pareto", "matrix"],
    defaultSort: "pass_rate",
    sortKeys: ["pass_rate", "speed", "tuning_gain", "memory", "latency", "date"],
    subScoreKeys: CORE_CATEGORY_KEYS,
    extraFacets: ["reasoning"],
    bundleVersionHint: "v3",
  },
  vision: {
    slug: "vision",
    suiteId: VISION_SUITE,
    kind: "scored_table",
    routePath: "/benchmarks/vision",
    supportedViews: ["table", "pareto", "matrix"],
    defaultSort: "pass_rate",
    sortKeys: [
      "pass_rate",
      ...VISION_CATEGORY_KEYS,
      "speed",
      "tuning_gain",
      "memory",
      "latency",
      "date",
    ],
    subScoreKeys: VISION_CATEGORY_KEYS,
    extraFacets: ["reasoning"],
    bundleVersionHint: "v1",
  },
  "os-ops": {
    slug: "os-ops",
    suiteId: OS_OPS_SUITE,
    kind: "scored_table",
    routePath: "/benchmarks/os-ops",
    supportedViews: ["table", "pareto", "matrix"],
    defaultSort: "pass_rate",
    sortKeys: [
      "pass_rate",
      ...OS_OPS_KEYS,
      "speed",
      "tuning_gain",
      "memory",
      "latency",
      "date",
    ],
    subScoreKeys: OS_OPS_KEYS,
    extraFacets: ["reasoning"],
    bundleVersionHint: "v1",
  },
  agent: {
    slug: "agent",
    suiteId: AGENT_INTERACTION_SUITE,
    kind: "scored_table",
    routePath: "/benchmarks/agent",
    supportedViews: ["table", "pareto"],
    defaultSort: "pass_rate",
    sortKeys: [
      ...AGENT_SORT_KEYS,
      "speed",
      "tuning_gain",
      "memory",
      "date",
    ],
    subScoreKeys: [],
    extraFacets: ["agent", "contextTier", "scenario", "reasoning"],
    bundleVersionHint: "v1",
  },
  pelican: {
    slug: "pelican",
    suiteId: SVG_SUITE,
    kind: "visual_gallery",
    routePath: "/benchmarks/pelican",
    supportedViews: ["table"],
    defaultSort: "date",
    sortKeys: ["date"],
    subScoreKeys: [],
    extraFacets: ["reasoning"],
    bundleVersionHint: "v1",
  },
};

const SUITE_TO_TRACK = new Map<string, TrackSlug>(
  TRACK_SLUGS.map((slug) => [BENCHMARK_TRACK_SPECS[slug].suiteId, slug]),
);

const VISION_KEY_SET: ReadonlySet<string> = new Set(VISION_CATEGORY_KEYS);

export function isTrackSlug(value: string): value is TrackSlug {
  return TRACK_SLUGS.some((slug) => slug === value);
}

export function isScoredTrackSlug(value: string): value is ScoredTrackSlug {
  return SCORED_TRACK_SLUGS.some((slug) => slug === value);
}

export function getTrackSpec(slug: TrackSlug): BenchmarkTrackSpec {
  return BENCHMARK_TRACK_SPECS[slug];
}

export function trackForSuite(suite: string | null | undefined): TrackSlug | null {
  if (!suite) return null;
  return SUITE_TO_TRACK.get(suite.trim().toLowerCase()) ?? null;
}

export function scoredTrackForSuite(suite: string | null | undefined): ScoredTrackSlug | null {
  const slug = trackForSuite(suite);
  return slug && isScoredTrackSlug(slug) ? slug : null;
}

export function isSmokeSuite(suite: string | null | undefined): boolean {
  return (suite ?? "").trim().toLowerCase() === SMOKE_SUITE;
}

export function isVisionSortKey(key: string): key is VisionCategoryKey {
  return VISION_KEY_SET.has(key);
}

export function visionPassRate(
  scores: Partial<Record<string, { passRate: number }>> | null | undefined,
  key: VisionCategoryKey,
): number | null {
  const rate = scores?.[key]?.passRate;
  return typeof rate === "number" && Number.isFinite(rate) && rate >= 0 && rate <= 1 ? rate : null;
}

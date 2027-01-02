import { AGENT_INTERACTION_SUITE } from "@/modules/community/agent-interaction";
import type { ClassifiedHardware } from "@/modules/community/benchmark-hardware-taxonomy";
import { filterQualityFloorRows } from "@/modules/community/benchmark-quality-floor";
import { modelLabel, sortRows, type BenchmarkRow } from "@/modules/community/benchmark-rows";
import {
  normalizeModelFamilyKey,
  selectParetoRecommendations,
  type ParetoRecommendation,
} from "@/modules/community/benchmark-recommendations";
import {
  SCORED_TRACK_SLUGS,
  type ProvenanceScope,
  type ScoredTrackSlug,
} from "@/modules/community/benchmark-tracks";
import {
  rowsForScope,
  type UnifiedBenchmarkDataset,
  type UnifiedBenchmarkRow,
} from "@/modules/community/benchmark-unified";
import type { CatalogArtifactMeta } from "@/modules/community/official-catalog";

export interface EngineShowdownItem {
  engine: string;
  backend: string;
  row: UnifiedBenchmarkRow;
  speed: number;
  passRate: number | null;
  isFastest: boolean;
}

interface HardwareProfileLeaders {
  bestQuality: UnifiedBenchmarkRow | null;
  bestSpeed: UnifiedBenchmarkRow | null;
  bestTuning: UnifiedBenchmarkRow | null;
}

interface HardwareProfileShowdown {
  engineShowdownModel: string | null;
  engineShowdown: EngineShowdownItem[];
}

export interface HardwareProfileSummary extends HardwareProfileLeaders, HardwareProfileShowdown {
  key: string;
  label: string;
  classified: ClassifiedHardware;
  totalRows: number;
  modelCount: number;
  tracks: ScoredTrackSlug[];
  rows: UnifiedBenchmarkRow[];
  paretoFrontier: readonly ParetoRecommendation[];
}

export interface ModelCrossTrackProfile {
  artifactId: string;
  title: string;
  meta: CatalogArtifactMeta | undefined;
  tracks: Partial<Record<ScoredTrackSlug, UnifiedBenchmarkRow[]>>;
  allRows: UnifiedBenchmarkRow[];
  hardwareKeys: string[];
  bestTuning: UnifiedBenchmarkRow | null;
}

export interface TrackOverviewPodium {
  track: ScoredTrackSlug;
  totalRows: number;
  officialCount: number;
  communityCount: number;
  modelCount: number;
  topRows: UnifiedBenchmarkRow[];
}

export interface BenchmarkOverviewData {
  podiums: TrackOverviewPodium[];
  tuningHighlights: UnifiedBenchmarkRow[];
  topHardware: HardwareProfileSummary[];
  recentSubmissions: BenchmarkRow[];
  officialTotal: number;
  communityTotal: number;
  modelTotal: number;
}

function bestBy(
  rows: readonly UnifiedBenchmarkRow[],
  score: (row: UnifiedBenchmarkRow) => number | null,
): UnifiedBenchmarkRow | null {
  let best: UnifiedBenchmarkRow | null = null;
  let bestVal = -Infinity;
  for (const row of rows) {
    const val = score(row);
    if (val === null || !Number.isFinite(val)) continue;
    if (val > bestVal) {
      bestVal = val;
      best = row;
    }
  }
  return best;
}

export function buildHardwareProfiles(
  dataset: UnifiedBenchmarkDataset,
  scope: ProvenanceScope = "unified",
): HardwareProfileSummary[] {
  const allRows = SCORED_TRACK_SLUGS.flatMap((slug) => rowsForScope(dataset, slug, scope));
  const byHw = new Map<string, UnifiedBenchmarkRow[]>();
  for (const row of allRows) {
    if (row.hardwareProfile.unknown) continue;
    const list = byHw.get(row.hardwareKey);
    if (list) list.push(row);
    else byHw.set(row.hardwareKey, [row]);
  }

  const profiles: HardwareProfileSummary[] = [];
  for (const [key, hwRows] of byHw.entries()) {
    const sample = hwRows[0];
    if (!sample) continue;
    const models = new Set(hwRows.map((r) => r.artifactId));
    const trackSet = new Set(hwRows.map((r) => r.track));
    const sortedQuality = sortRows(hwRows, {
      key: "pass_rate",
      dir: "desc",
    });
    const qualifiedHwRows = filterQualityFloorRows(hwRows).rows;
    const bestQuality = sortedQuality.find((r) => r.passRate !== null) ?? null;
    const bestSpeed = bestBy(qualifiedHwRows, (r) => r.speed);
    const bestTuning = bestBy(qualifiedHwRows, (r) => r.launchConfig?.tuning?.gain_pct ?? null);

    const byShowdownCohort = new Map<string, Map<string, UnifiedBenchmarkRow>>();
    for (const row of qualifiedHwRows) {
      if (row.speed === null || !Number.isFinite(row.speed) || row.speed <= 0) continue;
      const engKey = row.engine.trim().toLowerCase();
      if (!engKey) continue;
      const effectiveContext = row.agentMetrics?.context_tier ?? row.contextSize;
      if (row.provenance === "community" && effectiveContext === null) continue;
      const cohortKey = [
        row.artifactId,
        row.suite.trim().toLowerCase(),
        effectiveContext !== null ? String(effectiveContext) : "",
        row.reasoningMode,
        row.speedMetric.trim().toLowerCase(),
        (row.agentId ?? "").trim().toLowerCase(),
        row.suite.trim().toLowerCase() === AGENT_INTERACTION_SUITE
          ? (row.agentMetrics?.scenario_id ?? "").trim().toLowerCase()
          : "",
      ].join("|");
      let engMap = byShowdownCohort.get(cohortKey);
      if (!engMap) {
        engMap = new Map();
        byShowdownCohort.set(cohortKey, engMap);
      }
      const prev = engMap.get(engKey);
      const isBetterEngineRow =
        !prev ||
        row.speed > (prev.speed ?? 0) ||
        (row.speed === (prev.speed ?? 0) &&
          ((row.passRate ?? -1) > (prev.passRate ?? -1) ||
            ((row.passRate ?? -1) === (prev.passRate ?? -1) &&
              row.key.localeCompare(prev.key) < 0)));
      if (isBetterEngineRow) {
        engMap.set(engKey, row);
      }
    }

    let showdownModel: string | null = null;
    let showdownKey = "";
    let showdownRows: UnifiedBenchmarkRow[] = [];
    for (const [cohortKey, engMap] of byShowdownCohort.entries()) {
      const list = [...engMap.values()];
      const firstRow = list[0];
      if (!firstRow || list.length < 2) continue;
      const currentFirst = showdownRows[0];
      const firstIsDecode = firstRow.speedMetric.trim().toLowerCase() === "decode_tps";
      const currentIsDecode =
        currentFirst !== undefined &&
        currentFirst.speedMetric.trim().toLowerCase() === "decode_tps";
      const better =
        list.length > showdownRows.length ||
        (list.length === showdownRows.length &&
          currentFirst !== undefined &&
          ((firstRow.track === "core") !== (currentFirst.track === "core")
            ? firstRow.track === "core"
            : firstIsDecode !== currentIsDecode
              ? firstIsDecode
              : firstRow.artifactId !== currentFirst.artifactId
                ? firstRow.artifactId.localeCompare(currentFirst.artifactId) < 0
                : cohortKey.localeCompare(showdownKey) < 0));
      if (better) {
        showdownRows = list;
        showdownModel = modelLabel(firstRow);
        showdownKey = cohortKey;
      }
    }
    showdownRows.sort(
      (a, b) => (b.speed ?? 0) - (a.speed ?? 0) || a.key.localeCompare(b.key),
    );
    const maxShowdownSpeed = showdownRows[0]?.speed ?? 0;
    const engineShowdown: EngineShowdownItem[] =
      showdownRows.length >= 2
        ? showdownRows.map((row) => ({
            engine: row.engine,
            backend: row.backend,
            row,
            speed: row.speed ?? 0,
            passRate: row.passRate,
            isFastest: Math.abs((row.speed ?? 0) - maxShowdownSpeed) < 1e-6,
          }))
        : [];

    const coreQualified = qualifiedHwRows.filter((r) => r.track === "core");
    const paretoFrontier = selectParetoRecommendations(
      coreQualified.length > 0 ? coreQualified : qualifiedHwRows,
    ).frontier;

    profiles.push({
      key,
      label: sample.hardwareLabel,
      classified: sample.hardwareProfile,
      totalRows: hwRows.length,
      modelCount: models.size,
      tracks: SCORED_TRACK_SLUGS.filter((slug) => trackSet.has(slug)),
      bestQuality,
      bestSpeed,
      bestTuning,
      rows: sortedQuality,
      paretoFrontier,
      engineShowdownModel: engineShowdown.length >= 2 ? showdownModel : null,
      engineShowdown,
    });
  }

  return profiles.sort((a, b) => b.totalRows - a.totalRows || a.label.localeCompare(b.label));
}

export function buildModelProfile(
  dataset: UnifiedBenchmarkDataset,
  artifactId: string,
  meta?: CatalogArtifactMeta,
): ModelCrossTrackProfile | null {
  const matched = dataset.allUnified.filter((row) => row.artifactId === artifactId);
  const first = matched[0];
  if (!first) return null;
  const tracks: Partial<Record<ScoredTrackSlug, UnifiedBenchmarkRow[]>> = {};
  for (const slug of SCORED_TRACK_SLUGS) {
    const trackRows = matched.filter((row) => row.track === slug);
    if (trackRows.length > 0) {
      tracks[slug] = sortRows(trackRows, {
        key: "pass_rate",
        dir: "desc",
      });
    }
  }
  const sortedAll = sortRows(matched, { key: "pass_rate", dir: "desc" });
  const hardwareKeys = [...new Set(sortedAll.map((row) => row.hardwareKey))].sort((a, b) =>
    a.localeCompare(b),
  );
  const bestTuning = bestBy(sortedAll, (row) => row.launchConfig?.tuning?.gain_pct ?? null);
  return {
    artifactId,
    title: meta?.title || modelLabel(first),
    meta: meta ?? first.meta,
    tracks,
    allRows: sortedAll,
    hardwareKeys,
    bestTuning,
  };
}

export function buildBenchmarkOverview(dataset: UnifiedBenchmarkDataset): BenchmarkOverviewData {
  const podiums: TrackOverviewPodium[] = SCORED_TRACK_SLUGS.map((track) => {
    const unified = dataset.unifiedByTrack[track];
    const sorted = sortRows(unified, { key: "pass_rate", dir: "desc" });
    const seenModels = new Set<string>();
    const seenFamilies = new Set<string>();
    const topRows: UnifiedBenchmarkRow[] = [];
    for (const row of sorted) {
      const famKey = normalizeModelFamilyKey(row);
      if (seenModels.has(row.artifactId) || seenFamilies.has(famKey)) continue;
      seenModels.add(row.artifactId);
      seenFamilies.add(famKey);
      topRows.push(row);
      if (topRows.length >= 3) break;
    }
    if (topRows.length < 3) {
      for (const row of sorted) {
        if (seenModels.has(row.artifactId)) continue;
        seenModels.add(row.artifactId);
        topRows.push(row);
        if (topRows.length >= 3) break;
      }
    }
    const orderedTopRows = sortRows(topRows, { key: "pass_rate", dir: "desc" });
    const allModels = new Set(unified.map((r) => r.artifactId));
    return {
      track,
      totalRows: unified.length,
      officialCount: dataset.officialByTrack[track].length,
      communityCount: dataset.communityByTrack[track].length,
      modelCount: allModels.size,
      topRows: orderedTopRows,
    };
  });

  const tunedCandidates = dataset.allUnified
    .filter(
      (row) =>
        typeof row.launchConfig?.tuning?.gain_pct === "number" &&
        row.launchConfig.tuning.gain_pct > 0,
    )
    .sort(
      (a, b) =>
        (b.launchConfig?.tuning?.gain_pct ?? 0) - (a.launchConfig?.tuning?.gain_pct ?? 0) ||
        a.key.localeCompare(b.key),
    );

  const seenTuned = new Set<string>();
  const tuningHighlights: UnifiedBenchmarkRow[] = [];
  for (const row of tunedCandidates) {
    const sig = `${row.artifactId}|${row.engine.toLowerCase()}`;
    if (seenTuned.has(sig)) continue;
    seenTuned.add(sig);
    tuningHighlights.push(row);
    if (tuningHighlights.length >= 3) break;
  }

  const topHardware = buildHardwareProfiles(dataset, "unified").slice(0, 6);
  const recentSubmissions = [...dataset.submissions]
    .sort((a, b) => b.date.localeCompare(a.date) || b.key.localeCompare(a.key))
    .slice(0, 6);
  const modelSet = new Set(dataset.allUnified.map((row) => row.artifactId));

  return {
    podiums,
    tuningHighlights,
    topHardware,
    recentSubmissions,
    officialTotal: dataset.officialTotalCount,
    communityTotal: dataset.communityTotalCount,
    modelTotal: modelSet.size,
  };
}

import { AGENT_INTERACTION_SUITE } from "@/modules/community/agent-interaction";
import {
  buildHardwareIndex,
  filterAggregateRows,
  filterRows,
  officialToRow,
  sortRows,
  submissionToRow,
  type BenchmarkRow,
  type BenchmarkSort,
  type HardwareIndex,
} from "@/modules/community/benchmark-rows";
import {
  classifyHardware,
  matchesMemoryBucket,
  type ClassifiedHardware,
  type HardwareMemoryBucket,
} from "@/modules/community/benchmark-hardware-taxonomy";
import {
  SCORED_TRACK_SLUGS,
  isSmokeSuite,
  scoredTrackForSuite,
  type ProvenanceScope,
  type ScoredTrackSlug,
} from "@/modules/community/benchmark-tracks";
import type { TrackViewState } from "@/modules/community/benchmark-track-url";
import type {
  PublicBenchmarkSubmission,
  PublicCommunityAggregate,
} from "@/modules/community/contracts";
import {
  matchBlockedRowAdvisory,
  type ModelSecurityPolicy,
  type SecurityAdvisory,
} from "@/modules/community/model-security";
import type {
  CatalogArtifactMeta,
  OfficialBenchmarkEntry,
} from "@/modules/community/official-catalog";
import { isDisallowedAgentInteractionRecord } from "@/modules/community/suites";

export type RowProvenance = "official" | "community";

export interface UnifiedBenchmarkRow extends BenchmarkRow {
  provenance: RowProvenance;
  track: ScoredTrackSlug;
  bucketKey: string;
  companionCommunity: BenchmarkRow | null;
  hardwareProfile: ClassifiedHardware;
}

export interface RankedTrackEntry {
  rank: number;
  row: UnifiedBenchmarkRow;
  otherConfigs: UnifiedBenchmarkRow[];
  hardwareCount: number;
}

export interface BlockedBenchmarkRecord {
  row: BenchmarkRow;
  advisory: SecurityAdvisory;
}

export interface UnifiedBenchmarkDataset {
  hwIndex: HardwareIndex;
  officialByTrack: Record<ScoredTrackSlug, UnifiedBenchmarkRow[]>;
  communityByTrack: Record<ScoredTrackSlug, UnifiedBenchmarkRow[]>;
  unifiedByTrack: Record<ScoredTrackSlug, UnifiedBenchmarkRow[]>;
  allUnified: UnifiedBenchmarkRow[];
  rowsByKey: ReadonlyMap<string, UnifiedBenchmarkRow>;
  submissions: BenchmarkRow[];
  smokeSubmissions: BenchmarkRow[];
  blocked: BlockedBenchmarkRecord[];
  officialTotalCount: number;
  communityTotalCount: number;
}

function makeBucketKey(row: BenchmarkRow): string {
  const ctx = row.agentMetrics?.context_tier ?? (row.agentId ? row.contextSize : null);
  const scenario =
    row.suite.trim().toLowerCase() === AGENT_INTERACTION_SUITE
      ? (row.agentMetrics?.scenario_id ?? "").trim().toLowerCase()
      : "";
  return [
    row.artifactId,
    row.hardwareKey,
    row.engine.trim().toLowerCase(),
    row.backend.trim().toLowerCase(),
    row.suite.trim().toLowerCase(),
    row.bundleVersion.trim().toLowerCase(),
    (row.scorerVersion ?? "").trim().toLowerCase(),
    row.reasoningMode,
    row.speedMetric.trim().toLowerCase(),
    (row.agentId ?? "").trim().toLowerCase(),
    ctx !== null && ctx !== undefined ? String(ctx) : "",
    scenario,
  ].join("|");
}

function emptyTrackMap(): Record<ScoredTrackSlug, UnifiedBenchmarkRow[]> {
  return { core: [], vision: [], "os-ops": [], agent: [] };
}

function toUnifiedRow(
  row: BenchmarkRow,
  provenance: RowProvenance,
  track: ScoredTrackSlug,
): UnifiedBenchmarkRow {
  return {
    ...row,
    provenance,
    track,
    bucketKey: makeBucketKey(row),
    companionCommunity: null,
    hardwareProfile: classifyHardware(row.hardwareKey, row.hardwareLabel, row.hardwareSpec),
  };
}

function mergeOfficialAndCommunity(
  officialRows: readonly UnifiedBenchmarkRow[],
  communityRows: readonly UnifiedBenchmarkRow[],
): UnifiedBenchmarkRow[] {
  const communityByBucket = new Map<string, UnifiedBenchmarkRow>();
  for (const row of communityRows) {
    const existing = communityByBucket.get(row.bucketKey);
    if (!existing || (row.sampleCount ?? 0) > (existing.sampleCount ?? 0)) {
      communityByBucket.set(row.bucketKey, row);
    }
  }

  const usedCommunityKeys = new Set<string>();
  const merged: UnifiedBenchmarkRow[] = [];

  for (const off of officialRows) {
    const companion = communityByBucket.get(off.bucketKey) ?? null;
    if (companion) {
      usedCommunityKeys.add(companion.key);
    }
    merged.push({
      ...off,
      companionCommunity: companion,
    });
  }

  for (const comm of communityRows) {
    if (!usedCommunityKeys.has(comm.key)) {
      merged.push(comm);
    }
  }

  return merged;
}

export function buildUnifiedDataset(params: {
  official: readonly OfficialBenchmarkEntry[];
  aggregates: readonly PublicCommunityAggregate[];
  submissions: readonly PublicBenchmarkSubmission[];
  artifactMeta: Readonly<Record<string, CatalogArtifactMeta | undefined>>;
  securityPolicy?: ModelSecurityPolicy | null;
}): UnifiedBenchmarkDataset {
  const { official, aggregates, submissions, artifactMeta, securityPolicy = null } = params;
  const activeOfficial = official.filter(
    (entry) =>
      !isDisallowedAgentInteractionRecord({
        suite: entry.suite,
        bundleVersion: entry.bundle_version,
        scenarioId: entry.agent_metrics?.scenario_id,
        completionStatus: entry.agent_metrics?.completion_status,
        passed: entry.passed,
        total: entry.total,
        passRate: entry.pass_rate,
      }),
  );
  const activeAggregates = aggregates.filter(
    (entry) =>
      !isDisallowedAgentInteractionRecord({
        suite: entry.suite,
        bundleVersion: entry.bundle_version,
        scenarioId: entry.scenario_id,
        completionStatus: entry.median_agent_metrics?.completion_status,
        passRate: entry.median_pass_rate,
        isAggregate: true,
      }) &&
      !isDisallowedAgentInteractionRecord({
        suite: entry.suite,
        bundleVersion: entry.bundle_version,
        scenarioId: entry.median_agent_metrics?.scenario_id,
        completionStatus: entry.median_agent_metrics?.completion_status,
        passRate: entry.median_pass_rate,
        isAggregate: true,
      }),
  );
  const activeSubmissions = submissions.filter(
    (entry) =>
      !isDisallowedAgentInteractionRecord({
        suite: entry.suite,
        bundleVersion: entry.bundle_version,
        scenarioId: entry.agent_metrics?.scenario_id,
        completionStatus: entry.agent_metrics?.completion_status,
        passed: entry.passed,
        total: entry.total,
        passRate: entry.pass_rate,
      }),
  );
  const hwIndex = buildHardwareIndex(activeOfficial, activeSubmissions, activeAggregates);
  const officialByTrack = emptyTrackMap();
  const communityByTrack = emptyTrackMap();
  const unifiedByTrack = emptyTrackMap();
  const blocked: BlockedBenchmarkRecord[] = [];
  const publicSubmissions: BenchmarkRow[] = [];
  const smokeSubmissions: BenchmarkRow[] = [];

  for (const entry of activeOfficial) {
    const row = officialToRow(entry, hwIndex, artifactMeta[entry.artifact_id]);
    const advisory = matchBlockedRowAdvisory(row, securityPolicy);
    if (advisory) {
      blocked.push({ row, advisory });
      continue;
    }
    const track = scoredTrackForSuite(row.suite);
    if (!track) continue;
    officialByTrack[track].push(toUnifiedRow(row, "official", track));
  }

  const filteredAggs = filterAggregateRows(activeAggregates, artifactMeta, hwIndex);
  for (const row of filteredAggs) {
    const advisory = matchBlockedRowAdvisory(row, securityPolicy);
    if (advisory) {
      blocked.push({ row, advisory });
      continue;
    }
    const track = scoredTrackForSuite(row.suite);
    if (!track) continue;
    communityByTrack[track].push(toUnifiedRow(row, "community", track));
  }

  for (const entry of activeSubmissions) {
    const row = submissionToRow(entry, artifactMeta[entry.artifact_id], hwIndex);
    const advisory = matchBlockedRowAdvisory(row, securityPolicy);
    if (advisory) {
      blocked.push({ row, advisory });
      continue;
    }
    if (isSmokeSuite(row.suite)) {
      smokeSubmissions.push(row);
    } else {
      publicSubmissions.push(row);
    }
  }

  const allUnified: UnifiedBenchmarkRow[] = [];
  const rowsByKey = new Map<string, UnifiedBenchmarkRow>();
  let officialTotalCount = 0;
  let communityTotalCount = 0;
  for (const slug of SCORED_TRACK_SLUGS) {
    officialTotalCount += officialByTrack[slug].length;
    communityTotalCount += communityByTrack[slug].length;
    const merged = mergeOfficialAndCommunity(officialByTrack[slug], communityByTrack[slug]);
    unifiedByTrack[slug] = merged;
    allUnified.push(...merged);
  }
  for (const row of allUnified) {
    rowsByKey.set(row.key, row);
  }
  for (const slug of SCORED_TRACK_SLUGS) {
    for (const row of officialByTrack[slug]) {
      if (!rowsByKey.has(row.key)) rowsByKey.set(row.key, row);
    }
    for (const row of communityByTrack[slug]) {
      if (!rowsByKey.has(row.key)) rowsByKey.set(row.key, row);
    }
  }

  return {
    hwIndex,
    officialByTrack,
    communityByTrack,
    unifiedByTrack,
    allUnified,
    rowsByKey,
    submissions: publicSubmissions,
    smokeSubmissions,
    blocked,
    officialTotalCount,
    communityTotalCount,
  };
}

export function rowsForScope(
  dataset: UnifiedBenchmarkDataset,
  track: ScoredTrackSlug,
  scope: ProvenanceScope,
): UnifiedBenchmarkRow[] {
  if (scope === "official") return dataset.officialByTrack[track];
  if (scope === "community") return dataset.communityByTrack[track];
  return dataset.unifiedByTrack[track];
}

export function selectTrackEntries(
  dataset: UnifiedBenchmarkDataset,
  track: ScoredTrackSlug,
  state: TrackViewState,
): {
  entries: RankedTrackEntry[];
  flatRows: UnifiedBenchmarkRow[];
  isCapabilityMode: boolean;
} {
  const sourceRows = rowsForScope(dataset, track, state.source);
  const preMemory = filterRows(sourceRows, {
    query: state.query,
    hardware: state.hardware,
    platform: state.platform,
    reasoning: state.reasoning,
    tuning: state.tuning,
    engine: state.engine,
    quant: state.quant,
    suite: "all",
    agent: state.agent,
    contextTier: state.contextTier,
    scenario: state.scenario,
  });

  const filtered = preMemory.filter((row) =>
    matchesMemoryBucket(
      row.hardwareProfile,
      row.peakMemBytes,
      row.peakGpuMemBytes,
      state.memoryBucket,
      row.meta,
    ),
  );

  const sort: BenchmarkSort = { key: state.sort, dir: state.dir };
  const sorted = sortRows(filtered, sort);
  const isCapabilityMode = state.hardware === "all" && state.memoryBucket === "all";

  if (!isCapabilityMode) {
    return {
      entries: sorted.map((row, idx) => ({
        rank: idx + 1,
        row,
        otherConfigs: [],
        hardwareCount: 1,
      })),
      flatRows: sorted,
      isCapabilityMode: false,
    };
  }

  const byModel = new Map<string, UnifiedBenchmarkRow[]>();
  for (const row of sorted) {
    const groupKey =
      track === "agent"
        ? `${row.artifactId}|${(row.agentId ?? "").toLowerCase()}|${(row.agentMetrics?.scenario_id ?? "").trim().toLowerCase()}`
        : row.artifactId;
    const list = byModel.get(groupKey);
    if (list) list.push(row);
    else byModel.set(groupKey, [row]);
  }

  const entries: RankedTrackEntry[] = [];
  let rank = 1;
  for (const group of byModel.values()) {
    const lead = group[0];
    if (!lead) continue;
    const rest = group.slice(1);
    const hwSet = new Set(group.map((r) => r.hardwareKey));
    entries.push({
      rank,
      row: lead,
      otherConfigs: rest,
      hardwareCount: hwSet.size,
    });
    rank += 1;
  }

  return { entries, flatRows: sorted, isCapabilityMode: true };
}

export function submissionRowToUnified(row: BenchmarkRow): UnifiedBenchmarkRow {
  const track = scoredTrackForSuite(row.suite) ?? "core";
  return toUnifiedRow(row, "community", track);
}

export function lookupRowByKey(
  dataset: UnifiedBenchmarkDataset,
  key: string | null,
): UnifiedBenchmarkRow | null {
  if (!key) return null;
  return dataset.rowsByKey.get(key) ?? null;
}

export type { HardwareMemoryBucket };

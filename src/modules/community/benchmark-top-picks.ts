import { effectiveModelFootprintGb } from "@/modules/community/benchmark-hardware-taxonomy";
import { MIN_FRONTIER_PASS_RATE } from "@/modules/community/benchmark-quality-floor";
import type { UnifiedBenchmarkRow } from "@/modules/community/benchmark-unified";

export const TOP_PICKS_WEIGHTS = {
  passRate: 0.4,
  speed: 0.35,
  memory: 0.25,
} as const;

const MISSING_SPEED_SCORE = 0;
const MISSING_MEMORY_SCORE = 0.35;
const NEUTRAL_SCORE = 0.5;
const MAINSTREAM_LOW_GB = 14;
const MAINSTREAM_PEAK_GB = 22;
const MAINSTREAM_HIGH_GB = 34;

export interface TopPickScoreBreakdown {
  readonly composite: number;
  readonly passRateScore: number;
  readonly speedScore: number;
  readonly memoryScore: number;
  readonly confidence: number;
  readonly footprintGb: number | null;
}

export interface RankedTopPick {
  readonly row: UnifiedBenchmarkRow;
  readonly score: TopPickScoreBreakdown;
}

export interface RankTopPicksDedupeOptions {
  readonly dedupeByArtifact?: boolean;
  readonly dedupeByFamily?: boolean;
}

export interface RankTopPicksContextOptions extends RankTopPicksDedupeOptions {
  readonly evidencePool?: readonly UnifiedBenchmarkRow[];
  readonly minPassRate?: number;
}

export interface RankTopPicksOptions extends RankTopPicksContextOptions {
  readonly limit?: number;
  readonly targetMemoryGb?: number | null;
}

interface ModelEvidenceCoverage {
  readonly engines: Set<string>;
  readonly hardwares: Set<string>;
  runs: number;
  readonly otherTrackPass: Map<string, number>;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function normalizePassRate(passRate: number | null, floor: number): number {
  if (passRate === null || !Number.isFinite(passRate)) return 0;
  const span = Math.max(1e-6, 1 - floor);
  return clamp01((passRate - floor) / span);
}

function normalizeLogSpeed(
  speed: number | null,
  minLog: number | null,
  maxLog: number | null,
): number {
  if (minLog === null || maxLog === null) return NEUTRAL_SCORE;
  if (speed === null || !Number.isFinite(speed) || speed <= 0) return MISSING_SPEED_SCORE;
  const span = maxLog - minLog;
  if (span <= 1e-6) return 1;
  return clamp01((Math.log1p(speed) - minLog) / span);
}

function scoreMainstreamMemory(footprintGb: number | null): number {
  if (footprintGb === null || !Number.isFinite(footprintGb) || footprintGb <= 0) {
    return MISSING_MEMORY_SCORE;
  }
  if (footprintGb >= MAINSTREAM_LOW_GB && footprintGb <= MAINSTREAM_HIGH_GB) {
    return clamp01(1.0 - Math.abs(Math.log(footprintGb / MAINSTREAM_PEAK_GB)) * 0.12);
  }
  if (footprintGb < MAINSTREAM_LOW_GB) {
    return clamp01(0.2 + 0.75 * (footprintGb / MAINSTREAM_LOW_GB));
  }
  return clamp01(Math.max(0.18, 0.95 - Math.log(footprintGb / MAINSTREAM_HIGH_GB) * 0.85));
}

function scoreTargetMemoryUtilization(
  footprintGb: number | null,
  targetMemoryGb: number,
): number {
  if (footprintGb === null || !Number.isFinite(footprintGb) || footprintGb <= 0) {
    return MISSING_MEMORY_SCORE;
  }
  const u = footprintGb / targetMemoryGb;
  if (u > 1.0) {
    return clamp01(Math.max(0.15, 0.72 - (u - 1.0) * 0.9));
  }
  if (u > 0.96) {
    return clamp01(0.92 - ((u - 0.96) / 0.04) * 0.14);
  }
  if (u >= 0.42) {
    return clamp01(1.0 - Math.abs(u - 0.72) * 0.25);
  }
  return clamp01(0.15 + 0.77 * Math.pow(u / 0.42, 1.35));
}

function normalizeModelCoverageKey(row: UnifiedBenchmarkRow): string {
  const raw = (row.meta?.title || row.artifactId).trim().toLowerCase();
  const slug = raw.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug || row.artifactId;
}

function buildEvidenceCoverage(
  evidencePool: readonly UnifiedBenchmarkRow[],
): Map<string, ModelEvidenceCoverage> {
  const map = new Map<string, ModelEvidenceCoverage>();
  for (const row of evidencePool) {
    const key = normalizeModelCoverageKey(row);
    let cov = map.get(key);
    if (!cov) {
      cov = {
        engines: new Set<string>(),
        hardwares: new Set<string>(),
        runs: 0,
        otherTrackPass: new Map<string, number>(),
      };
      map.set(key, cov);
    }
    if (row.engine) cov.engines.add(row.engine.trim().toLowerCase());
    if (row.hardwareKey) cov.hardwares.add(row.hardwareKey);
    const samples =
      typeof row.sampleCount === "number" && Number.isFinite(row.sampleCount) && row.sampleCount > 0
        ? row.sampleCount
        : 1;
    cov.runs += samples;
    if (row.track !== "core" && row.passRate !== null && Number.isFinite(row.passRate)) {
      const prev = cov.otherTrackPass.get(row.track) ?? -1;
      if (row.passRate > prev) cov.otherTrackPass.set(row.track, row.passRate);
    }
  }
  return map;
}

function computeEvidenceConfidence(
  row: UnifiedBenchmarkRow,
  coverage: Map<string, ModelEvidenceCoverage>,
  hasMultiTrackContext: boolean,
): number {
  const cov = coverage.get(normalizeModelCoverageKey(row));
  if (!cov) return 0.84;
  const eng = cov.engines.size;
  const hw = cov.hardwares.size;
  const runs = cov.runs;
  const breadth =
    eng >= 2
      ? clamp01(0.95 + 0.025 * Math.min(eng - 2, 1) + 0.025 * Math.min(hw - 1, 1))
      : clamp01(0.84 + 0.015 * Math.min(Math.max(0, runs - 1), 4) + 0.03 * Math.min(Math.max(0, hw - 1), 1));
  if (!hasMultiTrackContext) return breadth;
  let crossFactor = 0.94;
  if (cov.otherTrackPass.size > 0) {
    let sum = 0;
    for (const rate of cov.otherTrackPass.values()) sum += rate;
    const avg = sum / cov.otherTrackPass.size;
    crossFactor = clamp01(0.8 + 0.2 * clamp01((avg - 0.5) / 0.45));
  }
  return clamp01(breadth * crossFactor);
}

export function normalizeTopPickFamilyKey(row: UnifiedBenchmarkRow): string {
  const raw = (row.meta?.base_model || row.meta?.title || row.artifactId).trim().toLowerCase();
  const slug = raw.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug || row.artifactId;
}

function compareDescNullsLast(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (Math.abs(a - b) <= 1e-9) return 0;
  return b - a;
}

function compareAscNullsLast(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (Math.abs(a - b) <= 1e-9) return 0;
  return a - b;
}

export function rankTopPicks(
  rows: readonly UnifiedBenchmarkRow[],
  options: RankTopPicksOptions = {},
): RankedTopPick[] {
  const limit = options.limit ?? 3;
  const dedupeByArtifact = options.dedupeByArtifact ?? false;
  const dedupeByFamily = options.dedupeByFamily ?? false;
  const targetMemoryGb =
    typeof options.targetMemoryGb === "number" &&
    Number.isFinite(options.targetMemoryGb) &&
    options.targetMemoryGb > 0
      ? options.targetMemoryGb
      : null;
  const floor = options.minPassRate ?? MIN_FRONTIER_PASS_RATE;
  const evidencePool = options.evidencePool && options.evidencePool.length > 0 ? options.evidencePool : rows;

  if (rows.length === 0 || limit <= 0) return [];

  const coverage = buildEvidenceCoverage(evidencePool);
  const hasMultiTrackContext = evidencePool.some((row) => row.track !== "core");
  const speedLogs: number[] = [];
  const rawSpeeds: number[] = [];
  const footprints = new Map<string, number | null>();

  for (const row of rows) {
    if (row.speed !== null && Number.isFinite(row.speed) && row.speed > 0) {
      rawSpeeds.push(row.speed);
      speedLogs.push(Math.log1p(row.speed));
    }
    const gb = effectiveModelFootprintGb(
      row.peakMemBytes,
      row.peakGpuMemBytes,
      row.hardwareProfile.accelerator,
      row.meta,
    );
    footprints.set(row.key, gb);
  }

  const rawMinSpeedLog = speedLogs.length > 0 ? Math.min(...speedLogs) : null;
  const maxSpeedLog = speedLogs.length > 0 ? Math.max(...speedLogs) : null;
  const maxSpeed = rawSpeeds.length > 0 ? Math.max(...rawSpeeds) : null;
  const minSpeedLog =
    targetMemoryGb !== null && rawMinSpeedLog !== null && maxSpeed !== null
      ? Math.min(rawMinSpeedLog, Math.log1p(Math.min(15, maxSpeed * 0.35)))
      : rawMinSpeedLog;

  const scored: RankedTopPick[] = rows.map((row) => {
    const footprintGb = footprints.get(row.key) ?? null;
    const passRateScore = normalizePassRate(row.passRate, floor);
    const speedScore = normalizeLogSpeed(row.speed, minSpeedLog, maxSpeedLog);
    const memoryScore =
      targetMemoryGb !== null
        ? scoreTargetMemoryUtilization(footprintGb, targetMemoryGb)
        : scoreMainstreamMemory(footprintGb);
    const confidence = computeEvidenceConfidence(row, coverage, hasMultiTrackContext);
    const rawComposite =
      (passRateScore * TOP_PICKS_WEIGHTS.passRate +
        speedScore * TOP_PICKS_WEIGHTS.speed +
        memoryScore * TOP_PICKS_WEIGHTS.memory) *
      100;
    const composite = rawComposite * confidence;
    return {
      row,
      score: {
        composite,
        passRateScore,
        speedScore,
        memoryScore,
        confidence,
        footprintGb,
      },
    };
  });

  scored.sort(
    (a, b) =>
      compareDescNullsLast(a.score.composite, b.score.composite) ||
      compareDescNullsLast(a.row.passRate, b.row.passRate) ||
      compareDescNullsLast(a.row.speed, b.row.speed) ||
      compareDescNullsLast(a.score.memoryScore, b.score.memoryScore) ||
      compareAscNullsLast(a.score.footprintGb, b.score.footprintGb) ||
      a.row.key.localeCompare(b.row.key),
  );

  const seenArtifacts = new Set<string>();
  const seenFamilies = new Set<string>();
  const pickedKeys = new Set<string>();
  const out: RankedTopPick[] = [];
  for (const item of scored) {
    if (dedupeByArtifact && seenArtifacts.has(item.row.artifactId)) continue;
    const famKey = normalizeTopPickFamilyKey(item.row);
    if (dedupeByFamily && seenFamilies.has(famKey)) continue;
    seenArtifacts.add(item.row.artifactId);
    seenFamilies.add(famKey);
    pickedKeys.add(item.row.key);
    out.push(item);
    if (out.length >= limit) break;
  }

  if (dedupeByFamily && out.length < limit) {
    for (const item of scored) {
      if (pickedKeys.has(item.row.key)) continue;
      if (dedupeByArtifact && seenArtifacts.has(item.row.artifactId)) continue;
      seenArtifacts.add(item.row.artifactId);
      pickedKeys.add(item.row.key);
      out.push(item);
      if (out.length >= limit) break;
    }
    out.sort(
      (a, b) =>
        compareDescNullsLast(a.score.composite, b.score.composite) ||
        compareDescNullsLast(a.row.passRate, b.row.passRate) ||
        compareDescNullsLast(a.row.speed, b.row.speed) ||
        a.row.key.localeCompare(b.row.key),
    );
  }
  return out;
}

import { rowMeasuredFootprintGb } from "@/modules/community/benchmark-hardware-taxonomy";
import { MIN_FRONTIER_PASS_RATE } from "@/modules/community/benchmark-quality-floor";
import type { UnifiedBenchmarkRow } from "@/modules/community/benchmark-unified";

export const TOP_PICKS_WEIGHTS = {
  passRate: 0.55,
  speed: 0.25,
  memory: 0.2,
} as const;

const MISSING_SPEED_SCORE = 0;
const MISSING_MEMORY_SCORE = 0.35;
const NEUTRAL_SCORE = 0.5;

export interface TopPickScoreBreakdown {
  readonly composite: number;
  readonly passRateScore: number;
  readonly speedScore: number;
  readonly memoryScore: number;
  readonly footprintGb: number | null;
}

export interface RankedTopPick {
  readonly row: UnifiedBenchmarkRow;
  readonly score: TopPickScoreBreakdown;
}

export interface RankTopPicksOptions {
  readonly limit?: number;
  readonly dedupeByArtifact?: boolean;
  readonly minPassRate?: number;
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

function normalizeInverseLogMemory(
  footprintGb: number | null,
  minLog: number | null,
  maxLog: number | null,
): number {
  if (minLog === null || maxLog === null) return NEUTRAL_SCORE;
  if (footprintGb === null || !Number.isFinite(footprintGb) || footprintGb <= 0) {
    return MISSING_MEMORY_SCORE;
  }
  const span = maxLog - minLog;
  if (span <= 1e-6) return 1;
  return clamp01((maxLog - Math.log(footprintGb)) / span);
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
  const floor = options.minPassRate ?? MIN_FRONTIER_PASS_RATE;

  if (rows.length === 0 || limit <= 0) return [];

  const speedLogs: number[] = [];
  const memoryLogs: number[] = [];
  const footprints = new Map<string, number | null>();

  for (const row of rows) {
    if (row.speed !== null && Number.isFinite(row.speed) && row.speed > 0) {
      speedLogs.push(Math.log1p(row.speed));
    }
    const gb = rowMeasuredFootprintGb(
      row.peakMemBytes,
      row.peakGpuMemBytes,
      row.hardwareProfile.accelerator,
    );
    footprints.set(row.key, gb);
    if (gb !== null && gb > 0) {
      memoryLogs.push(Math.log(gb));
    }
  }

  const minSpeedLog = speedLogs.length > 0 ? Math.min(...speedLogs) : null;
  const maxSpeedLog = speedLogs.length > 0 ? Math.max(...speedLogs) : null;
  const minMemLog = memoryLogs.length > 0 ? Math.min(...memoryLogs) : null;
  const maxMemLog = memoryLogs.length > 0 ? Math.max(...memoryLogs) : null;

  const scored: RankedTopPick[] = rows.map((row) => {
    const footprintGb = footprints.get(row.key) ?? null;
    const passRateScore = normalizePassRate(row.passRate, floor);
    const speedScore = normalizeLogSpeed(row.speed, minSpeedLog, maxSpeedLog);
    const memoryScore = normalizeInverseLogMemory(footprintGb, minMemLog, maxMemLog);
    const composite =
      (passRateScore * TOP_PICKS_WEIGHTS.passRate +
        speedScore * TOP_PICKS_WEIGHTS.speed +
        memoryScore * TOP_PICKS_WEIGHTS.memory) *
      100;
    return {
      row,
      score: {
        composite,
        passRateScore,
        speedScore,
        memoryScore,
        footprintGb,
      },
    };
  });

  scored.sort(
    (a, b) =>
      compareDescNullsLast(a.score.composite, b.score.composite) ||
      compareDescNullsLast(a.row.passRate, b.row.passRate) ||
      compareDescNullsLast(a.row.speed, b.row.speed) ||
      compareAscNullsLast(a.score.footprintGb, b.score.footprintGb) ||
      a.row.key.localeCompare(b.row.key),
  );

  const seenArtifacts = new Set<string>();
  const out: RankedTopPick[] = [];
  for (const item of scored) {
    if (dedupeByArtifact && seenArtifacts.has(item.row.artifactId)) continue;
    seenArtifacts.add(item.row.artifactId);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

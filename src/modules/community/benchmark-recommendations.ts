import { effectiveModelFootprintGb } from "@/modules/community/benchmark-hardware-taxonomy";
import {
  computeParetoFrontier3D,
  type Pareto3DInputPoint,
  type Pareto3DRole,
} from "@/modules/community/benchmark-pareto";
import { MIN_FRONTIER_PASS_RATE } from "@/modules/community/benchmark-quality-floor";
import { modelLabel } from "@/modules/community/benchmark-rows";
import type { UnifiedBenchmarkRow } from "@/modules/community/benchmark-unified";

export interface ParetoRecommendation {
  readonly row: UnifiedBenchmarkRow;
  readonly passRate: number;
  readonly speed: number;
  readonly footprintGb: number | null;
  readonly roles: readonly Pareto3DRole[];
}

export interface SelectParetoRecommendationsOptions {
  readonly minPassRate?: number;
  readonly limit?: number;
}

export interface ParetoRecommendationResult {
  readonly qualityFloor: number;
  readonly qualifiedCount: number;
  readonly belowFloorCount: number;
  readonly frontier: readonly ParetoRecommendation[];
}

function resolveQualityFloor(raw: number | undefined): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return MIN_FRONTIER_PASS_RATE;
  }
  return Math.max(0, Math.min(1, raw));
}

export function normalizeModelFamilyKey(row: UnifiedBenchmarkRow): string {
  const raw = (row.meta?.base_model || row.meta?.title || row.artifactId).trim().toLowerCase();
  const slug = raw.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return slug || row.artifactId;
}

export function selectParetoRecommendations(
  rows: readonly UnifiedBenchmarkRow[],
  options: SelectParetoRecommendationsOptions = {},
): ParetoRecommendationResult {
  const qualityFloor = resolveQualityFloor(options.minPassRate);
  if (rows.length === 0) {
    return { qualityFloor, qualifiedCount: 0, belowFloorCount: 0, frontier: [] };
  }

  let belowFloorCount = 0;
  const inputs: Pareto3DInputPoint<UnifiedBenchmarkRow>[] = [];

  for (const row of rows) {
    if (row.passRate === null || !Number.isFinite(row.passRate) || row.passRate + 1e-9 < qualityFloor) {
      belowFloorCount += 1;
      continue;
    }
    if (row.speed === null || !Number.isFinite(row.speed) || row.speed <= 0) {
      continue;
    }
    const footprintGb = effectiveModelFootprintGb(
      row.peakMemBytes,
      row.peakGpuMemBytes,
      row.hardwareProfile.accelerator,
      row.meta,
    );
    inputs.push({
      id: row.key,
      label: modelLabel(row),
      quality: row.passRate,
      speed: row.speed,
      memory: footprintGb,
      payload: row,
    });
  }

  const computed = computeParetoFrontier3D(inputs);
  const fullFrontier: ParetoRecommendation[] = computed.frontier.map((pt) => ({
    row: pt.payload,
    passRate: pt.quality,
    speed: pt.speed,
    footprintGb: pt.memory,
    roles: pt.roles,
  }));

  const limit =
    typeof options.limit === "number" && Number.isFinite(options.limit) && options.limit > 0
      ? Math.floor(options.limit)
      : null;

  return {
    qualityFloor,
    qualifiedCount: inputs.length,
    belowFloorCount,
    frontier: limit !== null ? fullFrontier.slice(0, limit) : fullFrontier,
  };
}

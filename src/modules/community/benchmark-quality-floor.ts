import type { UnifiedBenchmarkRow } from "@/modules/community/benchmark-unified";

export const MIN_FRONTIER_PASS_RATE = 0.7;

export function filterQualityFloorRows(
  rows: readonly UnifiedBenchmarkRow[],
  minPassRate = MIN_FRONTIER_PASS_RATE,
): {
  rows: UnifiedBenchmarkRow[];
  hiddenCount: number;
  applied: boolean;
} {
  const qualified = rows.filter(
    (row) => row.passRate !== null && Number.isFinite(row.passRate) && row.passRate >= minPassRate,
  );
  if (qualified.length >= 2) {
    return {
      rows: qualified,
      hiddenCount: rows.length - qualified.length,
      applied: true,
    };
  }
  return {
    rows: [...rows],
    hiddenCount: 0,
    applied: false,
  };
}

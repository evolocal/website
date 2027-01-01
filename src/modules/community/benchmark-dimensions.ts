import type { BenchmarkRow } from "@/modules/community/benchmark-rows";

type FacetDimension = "engine" | "quant" | "suite";
type GroupByMode = "auto" | "none";
type GroupByDimension = "model" | "hardware" | "engine" | "quant";
export type GroupBy = GroupByMode | GroupByDimension;

const UNLABELED_QUANT = "unlabeled";

export interface FacetOption {
  key: string;
  label: string;
  count: number;
}

export function dimensionKey(row: BenchmarkRow, dim: FacetDimension | "hardware" | "model"): string {
  if (dim === "engine") return row.engine.trim().toLowerCase() || "unknown";
  if (dim === "quant") return row.meta?.quantization?.trim().toLowerCase() || UNLABELED_QUANT;
  if (dim === "suite") return row.suite.trim().toLowerCase() || "unknown";
  if (dim === "hardware") return row.hardwareKey;
  return row.artifactId;
}

function dimensionLabel(row: BenchmarkRow, dim: FacetDimension | "hardware" | "model"): string {
  if (dim === "engine") return row.engine || "unknown";
  if (dim === "quant") return row.meta?.quantization || "未标注量化";
  if (dim === "suite") return row.suite || "unknown";
  if (dim === "hardware") return row.hardwareLabel;
  return row.meta?.title || row.artifactId;
}

export function facetOptions(rows: readonly BenchmarkRow[], dim: FacetDimension): FacetOption[] {
  const options = new Map<string, FacetOption>();
  for (const row of rows) {
    const key = dimensionKey(row, dim);
    const existing = options.get(key);
    if (existing) existing.count += 1;
    else options.set(key, { key, label: dimensionLabel(row, dim), count: 1 });
  }
  return Array.from(options.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

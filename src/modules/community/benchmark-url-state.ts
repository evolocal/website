import type { BenchmarkTab } from "@/modules/community/benchmark-rows";

const TABS: readonly BenchmarkTab[] = ["official", "aggregates", "submissions"];

export function parseHashTab(hash?: string): BenchmarkTab | null {
  if (!hash) return null;
  const cleaned = hash.replace(/^#/, "").trim().toLowerCase();
  if (!cleaned) return null;
  const tabValue = cleaned.startsWith("tab=") ? (cleaned.slice(4).split("&")[0] ?? "") : cleaned;
  const stripped = tabValue.replace(/^benchmarks-(?:tab|panel)-/, "");
  return TABS.find((item) => item === stripped) ?? null;
}

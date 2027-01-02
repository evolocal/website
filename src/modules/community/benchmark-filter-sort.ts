import {
  agentSortMetricValue,
  formatScenarioName,
  isAgentSortKey,
} from "@/modules/community/agent-interaction";
import { dimensionKey } from "@/modules/community/benchmark-dimensions";
import {
  classifyHardware,
  selectPrimaryMemoryBytes,
} from "@/modules/community/benchmark-hardware-taxonomy";
import { isVisionSortKey, visionPassRate } from "@/modules/community/benchmark-tracks";
import type {
  BenchmarkFilters,
  BenchmarkRow,
  BenchmarkSort,
  SortDir,
  SortKey,
} from "@/modules/community/benchmark-types";
import { hasModelPlatform, matchesArtifactSearch } from "@/modules/community/catalog-sources";
import { isOsOpsSortKey, osOpsPassRate } from "@/modules/community/os-ops";

export function filterRows<T extends BenchmarkRow>(rows: readonly T[], filters: BenchmarkFilters): T[] {
  const q = filters.query.trim().toLowerCase();
  return rows.filter((row) => {
    if (filters.reasoning !== "all" && row.reasoningMode !== filters.reasoning) return false;
    if (filters.tuning === "tuned" && !row.launchConfig?.tuning) return false;
    if (filters.tuning === "exact" && row.launchConfig?.tuning?.answer_class !== "exact") {
      return false;
    }
    if (filters.platform !== "all" && !hasModelPlatform(row.meta?.sources, filters.platform)) {
      return false;
    }
    if (filters.hardware !== "all" && row.hardwareKey !== filters.hardware) return false;
    if (filters.engine !== "all" && dimensionKey(row, "engine") !== filters.engine) return false;
    if (filters.quant !== "all" && dimensionKey(row, "quant") !== filters.quant) return false;
    if (filters.suite !== "all" && dimensionKey(row, "suite") !== filters.suite) return false;
    if (filters.agent !== "all" && (row.agentId ?? "").toLowerCase() !== filters.agent.toLowerCase()) {
      return false;
    }
    if (filters.contextTier !== "all") {
      const tier = row.agentMetrics?.context_tier ?? row.contextSize;
      if (String(tier ?? "") !== filters.contextTier) return false;
    }
    if (filters.scenario !== "all") {
      const scenarioId = (row.agentMetrics?.scenario_id ?? "").trim().toLowerCase();
      if (scenarioId !== filters.scenario.trim().toLowerCase()) return false;
    }
    if (!q) return true;
    if (matchesArtifactSearch(q, row.artifactId, row.meta)) return true;
    const rawScenario = row.agentMetrics?.scenario_id ?? "";
    return [
      row.hardwareLabel,
      row.hardwareKey,
      row.engine,
      row.backend,
      row.suite,
      row.submitter ?? "",
      row.agentId ?? "",
      rawScenario,
      rawScenario ? formatScenarioName(rawScenario, "en") : "",
      rawScenario ? formatScenarioName(rawScenario, "zh") : "",
      row.agentMetrics?.protocol_mode ?? "",
    ].some((field) => field.toLowerCase().includes(q));
  });
}

function normalizeSortableNumber(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function compareNullsLast(
  rawA: number | null | undefined,
  rawB: number | null | undefined,
  dir: SortDir,
): number {
  const a = normalizeSortableNumber(rawA);
  const b = normalizeSortableNumber(rawB);
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (a === b || Math.abs(a - b) < 1e-9) return 0;
  return a < b ? (dir === "asc" ? -1 : 1) : (dir === "asc" ? 1 : -1);
}

function dateValue(iso: string): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

export function memoryFootprint(row: BenchmarkRow): number | null {
  const hw = classifyHardware(row.hardwareKey, row.hardwareLabel, row.hardwareSpec);
  return (
    selectPrimaryMemoryBytes(row.peakMemBytes, row.peakGpuMemBytes, hw.accelerator, {
      allowZero: true,
    })?.bytes ?? null
  );
}

function tuningGainValue(row: BenchmarkRow): number | null {
  const gain = row.launchConfig?.tuning?.gain_pct;
  return typeof gain === "number" && Number.isFinite(gain) ? gain : null;
}

function tuningPresenceRank(row: BenchmarkRow): number {
  return row.launchConfig?.tuning ? 0 : 1;
}

function sortValue(row: BenchmarkRow, key: SortKey): number | null {
  if (key === "pass_rate") return row.passRate;
  if (key === "speed") return row.speed;
  if (key === "tuning_gain") return tuningGainValue(row);
  if (key === "memory") return memoryFootprint(row);
  if (key === "latency") return row.latencyP50Ms;
  if (isOsOpsSortKey(key)) return osOpsPassRate(row.categoryScores, key);
  if (isVisionSortKey(key)) return visionPassRate(row.categoryScores, key);
  if (isAgentSortKey(key)) return agentSortMetricValue(row.agentMetrics, key);
  return dateValue(row.date);
}

export const ASCENDING_FIRST: ReadonlySet<SortKey> = new Set(["memory", "latency", "warm_ttft"]);

export function compareRows(sort: BenchmarkSort) {
  return (a: BenchmarkRow, b: BenchmarkRow): number =>
    compareNullsLast(sortValue(a, sort.key), sortValue(b, sort.key), sort.dir) ||
    (sort.key === "tuning_gain" ? tuningPresenceRank(a) - tuningPresenceRank(b) : 0) ||
    compareNullsLast(a.passRate, b.passRate, "desc") ||
    compareNullsLast(a.speed, b.speed, "desc") ||
    a.key.localeCompare(b.key);
}

export function sortRows<T extends BenchmarkRow>(rows: readonly T[], sort: BenchmarkSort): T[] {
  return [...rows].sort(compareRows(sort));
}

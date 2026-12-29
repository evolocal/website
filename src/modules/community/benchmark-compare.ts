import { memoryFootprint } from "@/modules/community/benchmark-filter-sort";
import type { UnifiedBenchmarkRow } from "@/modules/community/benchmark-unified";

export const MAX_COMPARE_ITEMS = 4;
export const COMPARE_STORAGE_KEY = "evolocal:benchmark-compare-keys:v1";

export function encodeCompareKeys(keys: readonly string[]): string {
  return keys
    .map((k) => k.trim())
    .filter(Boolean)
    .slice(0, MAX_COMPARE_ITEMS)
    .map((k) => encodeURIComponent(k))
    .join(",");
}

export function decodeCompareKeys(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(",")) {
    let decoded = part.trim();
    try {
      decoded = decodeURIComponent(decoded).trim();
    } catch {
      decoded = part.trim();
    }
    if (!decoded || seen.has(decoded)) continue;
    seen.add(decoded);
    out.push(decoded);
    if (out.length >= MAX_COMPARE_ITEMS) break;
  }
  return out;
}

export function readStoredCompareKeys(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(COMPARE_STORAGE_KEY);
    return decodeCompareKeys(raw);
  } catch {
    return [];
  }
}

export function writeStoredCompareKeys(keys: readonly string[]): void {
  if (typeof window === "undefined") return;
  try {
    const serialized = encodeCompareKeys(keys);
    if (serialized) window.localStorage.setItem(COMPARE_STORAGE_KEY, serialized);
    else window.localStorage.removeItem(COMPARE_STORAGE_KEY);
  } catch {
  }
}

interface CompareCoreHighlights {
  bestPassKey: string | null;
  bestSpeedKey: string | null;
  bestGainKey: string | null;
}

interface CompareResourceHighlights {
  lowestMemoryKey: string | null;
  lowestLatencyKey: string | null;
}

export interface CompareHighlights extends CompareCoreHighlights, CompareResourceHighlights {}

function findWinner(
  rows: readonly UnifiedBenchmarkRow[],
  getter: (row: UnifiedBenchmarkRow) => number | null,
  mode: "max" | "min",
): string | null {
  let winner: string | null = null;
  let best = mode === "max" ? -Infinity : Infinity;
  let countValid = 0;
  for (const row of rows) {
    const val = getter(row);
    if (val === null || !Number.isFinite(val)) continue;
    countValid += 1;
    if (mode === "max" ? val > best : val < best) {
      best = val;
      winner = row.key;
    }
  }
  return countValid >= 2 ? winner : null;
}

export function isCompareWinner(
  rows: readonly UnifiedBenchmarkRow[],
  rowKey: string,
  getter: (row: UnifiedBenchmarkRow) => number | null,
  mode: "max" | "min",
): boolean {
  let best = mode === "max" ? -Infinity : Infinity;
  let countValid = 0;
  let targetVal: number | null = null;
  for (const row of rows) {
    const val = getter(row);
    if (val === null || !Number.isFinite(val)) continue;
    countValid += 1;
    if (row.key === rowKey) targetVal = val;
    if (mode === "max" ? val > best : val < best) {
      best = val;
    }
  }
  return countValid >= 2 && targetVal !== null && Math.abs(targetVal - best) < 1e-9;
}

export function computeCompareHighlights(
  rows: readonly UnifiedBenchmarkRow[],
): CompareHighlights {
  return {
    bestPassKey: findWinner(rows, (r) => r.passRate, "max"),
    bestSpeedKey: findWinner(rows, (r) => r.speed, "max"),
    lowestMemoryKey: findWinner(rows, (r) => memoryFootprint(r), "min"),
    lowestLatencyKey: findWinner(rows, (r) => r.latencyP50Ms, "min"),
    bestGainKey: findWinner(rows, (r) => r.launchConfig?.tuning?.gain_pct ?? null, "max"),
  };
}

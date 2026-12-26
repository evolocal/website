import type {
  BenchmarkRow,
  HardwareIndex,
  HardwareOption,
} from "@/modules/community/benchmark-types";
import type {
  PublicBenchmarkSubmission,
  PublicCommunityAggregate,
} from "@/modules/community/contracts";
import type { OfficialBenchmarkEntry } from "@/modules/community/official-catalog";

const UNKNOWN_HARDWARE_KEYS: ReadonlySet<string> = new Set([
  "",
  "unknown",
  "unknown-hardware",
]);

function normalizeHardwareToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

export function normalizeHardwareKey(label: string): string {
  return normalizeHardwareToken(label) || "unknown";
}

export function isUnknownHardware(
  hardwareKey: string,
  hardwareLabel?: string | null,
): boolean {
  if (UNKNOWN_HARDWARE_KEYS.has(normalizeHardwareToken(hardwareKey))) {
    return true;
  }
  if (hardwareLabel != null) {
    const trimmedLabel = hardwareLabel.trim();
    if (trimmedLabel !== "" && UNKNOWN_HARDWARE_KEYS.has(normalizeHardwareToken(trimmedLabel))) {
      return true;
    }
  }
  return false;
}

export function formatHardwareFallback(hardwareClass: string): string {
  return hardwareClass
    .split("-")
    .filter(Boolean)
    .map((part) => {
      if (/^\d+(gb|g)$/i.test(part)) return part.toUpperCase();
      if (/^(m\d+|rtx|gtx|rx|cpu|gpu)$/i.test(part)) return part.toUpperCase();
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(" ");
}

export function buildHardwareIndex(
  official: readonly OfficialBenchmarkEntry[],
  submissions: readonly PublicBenchmarkSubmission[],
  aggregates: readonly PublicCommunityAggregate[],
): HardwareIndex {
  const aliasToCanonical = new Map<string, string>();
  const unknownAlias = new Map<string, string>();
  const labels = new Map<string, string>();

  for (const row of official) {
    if (!row.hardware_label) continue;
    const key = normalizeHardwareKey(row.hardware_label);
    if (!labels.has(key)) labels.set(key, row.hardware_label);
  }
  for (const row of submissions) {
    if (isUnknownHardware(row.hardware_class, row.hardware_label)) {
      if (row.hardware_class && isUnknownHardware(row.hardware_class)) {
        unknownAlias.set(row.hardware_class, "unknown-hardware");
        unknownAlias.set(normalizeHardwareKey(row.hardware_class), "unknown-hardware");
      }
      continue;
    }
    const source = row.hardware_label || row.hardware_class;
    if (!source) continue;
    const canonical = normalizeHardwareKey(source);
    if (row.hardware_class) {
      aliasToCanonical.set(row.hardware_class, canonical);
      aliasToCanonical.set(normalizeHardwareKey(row.hardware_class), canonical);
    }
    if (!labels.has(canonical)) {
      labels.set(canonical, row.hardware_label || formatHardwareFallback(row.hardware_class));
    }
  }

  const resolve = (raw: string): string => {
    const normalized = normalizeHardwareKey(raw);
    return (
      aliasToCanonical.get(raw) ??
      aliasToCanonical.get(normalized) ??
      unknownAlias.get(raw) ??
      unknownAlias.get(normalized) ??
      normalized
    );
  };

  for (const row of aggregates) {
    if (!row.hardware_class) continue;
    const canonical = resolve(row.hardware_class);
    if (!labels.has(canonical)) labels.set(canonical, formatHardwareFallback(row.hardware_class));
  }

  return { resolve, label: (key) => labels.get(key) ?? key };
}

export function hardwareOptions(
  rows: readonly BenchmarkRow[],
  hw: HardwareIndex,
  fallbackRows: readonly BenchmarkRow[] = [],
): HardwareOption[] {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.hardwareKey, (counts.get(row.hardwareKey) ?? 0) + 1);
  const fallbackCounts = new Map<string, number>();
  for (const row of fallbackRows) {
    if (counts.has(row.hardwareKey)) continue;
    fallbackCounts.set(row.hardwareKey, (fallbackCounts.get(row.hardwareKey) ?? 0) + 1);
  }
  return [...counts.entries(), ...fallbackCounts.entries()]
    .map(([key, count]) => ({ key, label: hw.label(key), count }))
    .sort((a, b) => {
      const aUnknown = isUnknownHardware(a.key, a.label);
      const bUnknown = isUnknownHardware(b.key, b.label);
      if (aUnknown !== bUnknown) return aUnknown ? 1 : -1;
      return a.label.localeCompare(b.label);
    });
}

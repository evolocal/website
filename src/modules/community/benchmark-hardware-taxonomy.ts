import { isUnknownHardware } from "@/modules/community/benchmark-hardware";
import {
  HARDWARE_ACCELERATORS,
  HARDWARE_VENDORS,
  MAX_HARDWARE_MEM_GB,
  normalizeHardwareChipFamily,
  parseHardwareSpec,
  parseStrictHardwareSpec,
  type HardwareAccelerator,
  type HardwareSpec,
  type HardwareVendor,
} from "../../../supabase/functions/_shared/contracts/hardware-spec.ts";

export {
  HARDWARE_ACCELERATORS,
  HARDWARE_VENDORS,
  normalizeHardwareChipFamily,
  parseHardwareSpec,
  parseStrictHardwareSpec,
  type HardwareAccelerator,
  type HardwareSpec,
  type HardwareVendor,
};

export const MEMORY_BUCKETS = ["all", "le8", "le16", "le24", "le48", "le64", "gt64"] as const;
export type HardwareMemoryBucket = (typeof MEMORY_BUCKETS)[number];

export interface ClassifiedHardware {
  key: string;
  label: string;
  unknown: boolean;
  vendor: HardwareVendor;
  accelerator: HardwareAccelerator;
  chipFamily: string;
  ramGb: number | null;
  vramGb: number | null;
  budgetGb: number | null;
}

const BYTES_PER_GIB = 1024 ** 3;
const MAX_MEM_GB = MAX_HARDWARE_MEM_GB;
export const RECOMMENDED_VRAM_UTILIZATION_RATIO = 0.9;
export const RECOMMENDED_HOST_UTILIZATION_RATIO = 0.75;
const MEMORY_HEADROOM_EPSILON = 1e-9;

function parseSizeGb(matchNum: string, unit: string): number | null {
  const num = Number(matchNum);
  if (!Number.isFinite(num) || num <= 0 || num > MAX_MEM_GB) return null;
  if (unit.toLowerCase().startsWith("t")) return Math.round(num * 1024);
  return Math.round(num * 10) / 10;
}

const NVIDIA_GPU_RE =
  /\b(?:nvidia|rtx|gtx|geforce|tesla|quadro|a100|a6000|h100|h200|l40s?|b200|dgx|jetson)\b/;
const AMD_GPU_RE = /\b(?:radeon|rx\s*\d{3,4}(?:\s*(?:xtx|xt|x|m))?|mi\d{2,4}x?|instinct)\b/;
const AMD_UNIFIED_RE = /\bryzen\s+ai\s+max\b|\bstrix\s+halo\b/;
const AMD_VENDOR_RE =
  /\b(?:amd|radeon|rx\s*\d{3,4}(?:\s*(?:xtx|xt|x|m))?|instinct|mi\d{2,4}x?|ryzen|epyc|strix)\b/;
const INTEL_GPU_RE = /\barc\s*[ab]\d{3}m?\b/;
const INTEL_VENDOR_RE = /\b(?:intel|core\s*i\d|core\s*ultra|xeon|arc\s*[ab]\d{3}m?)\b/;
const RAM_TOKEN_RE = /(\d+(?:\.\d+)?)\s*(g|gb|gib|tb|tib)\s*(?:ram|system\s*ram|memory|unified)\b/i;
const VRAM_TOKEN_RE = /(\d+(?:\.\d+)?)\s*(g|gb|gib|tb|tib)\s*vram\b/i;
const STANDALONE_MEM_RE = /^\s*(\d+(?:\.\d+)?)\s*(gb|gib|tb|tib)\s*$/i;
const SIZE_TOKEN_RE = /(\d+(?:\.\d+)?)\s*(gb|gib|tb|tib)\b/i;

function detectVendorAndAccelerator(lower: string): {
  vendor: HardwareVendor;
  accelerator: HardwareAccelerator;
} {
  if (/\b(?:apple|m[1-9](?:[\s-]*(?:pro|max|ultra))?)\b/.test(lower)) {
    return { vendor: "apple", accelerator: "unified" };
  }
  if (NVIDIA_GPU_RE.test(lower)) return { vendor: "nvidia", accelerator: "gpu" };
  if (AMD_UNIFIED_RE.test(lower)) return { vendor: "amd", accelerator: "unified" };
  if (AMD_GPU_RE.test(lower)) return { vendor: "amd", accelerator: "gpu" };
  if (INTEL_GPU_RE.test(lower)) return { vendor: "intel", accelerator: "gpu" };
  if (AMD_VENDOR_RE.test(lower)) return { vendor: "amd", accelerator: "cpu" };
  if (INTEL_VENDOR_RE.test(lower)) return { vendor: "intel", accelerator: "cpu" };
  return { vendor: "other", accelerator: "cpu" };
}

function detectChipFamily(lower: string, vendor: HardwareVendor): string {
  const apple = /\b(m[1-9](?:[\s-]+(?:pro|max|ultra))?)\b/i.exec(lower);
  if (vendor === "apple" && apple?.[1]) {
    return `Apple ${apple[1].replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}`;
  }
  const nvidia = /\b((?:rtx|gtx)\s*\d{3,4}(?:\s*(?:ti|super|laptop|mobile))?|[ahbl]\d{2,3}s?)\b/i.exec(lower);
  if (vendor === "nvidia" && nvidia?.[1]) {
    return nvidia[1].toUpperCase().replace(/\s+/g, " ");
  }
  const amd = /\b((?:rx|mi)\s*\d{3,4}(?:\s*(?:xtx|xt|x|m))?|ryzen\s+ai\s+max\+?\s*\d{3})\b/i.exec(lower);
  if (vendor === "amd" && amd?.[1]) {
    return amd[1].toUpperCase().replace(/\s+/g, " ");
  }
  if (vendor === "intel") {
    const arc = /\b(arc\s*[ab]\d{3}m?)\b/i.exec(lower);
    if (arc?.[1]) return `Intel ${arc[1].toUpperCase()}`;
    return "Intel CPU";
  }
  return vendor === "other" ? "Other" : vendor.toUpperCase();
}

function matchToGb(match: RegExpMatchArray | null): number | null {
  const num = match?.[1];
  const unit = match?.[2];
  if (!num || !unit) return null;
  return parseSizeGb(num, unit);
}

function isDiscreteGpuSegment(segment: string): boolean {
  return NVIDIA_GPU_RE.test(segment) || AMD_GPU_RE.test(segment) || INTEL_GPU_RE.test(segment);
}

function extractMemory(
  primary: string,
  accelerator: HardwareAccelerator,
): {
  ramGb: number | null;
  vramGb: number | null;
} {
  let ramGb = matchToGb(RAM_TOKEN_RE.exec(primary));
  let vramGb = matchToGb(VRAM_TOKEN_RE.exec(primary));

  if (accelerator === "gpu") {
    for (const rawSegment of primary.split(/[·+,]/)) {
      const seg = rawSegment.trim();
      if (!seg) continue;
      const standalone = STANDALONE_MEM_RE.exec(seg);
      if (standalone) {
        if (ramGb === null) ramGb = matchToGb(standalone);
        continue;
      }
      if (vramGb === null && isDiscreteGpuSegment(seg)) {
        const stripped = seg.replace(new RegExp(RAM_TOKEN_RE.source, "gi"), "");
        const matched = SIZE_TOKEN_RE.exec(stripped);
        if (matched) vramGb = matchToGb(matched);
      }
    }
    return { ramGb, vramGb };
  }

  if (ramGb === null) {
    ramGb = matchToGb(SIZE_TOKEN_RE.exec(primary));
  }
  return { ramGb, vramGb: null };
}

export function classifyHardware(
  hardwareKey: string,
  hardwareLabel: string,
  spec?: HardwareSpec | null,
): ClassifiedHardware {
  const unknown = isUnknownHardware(hardwareKey, hardwareLabel);
  if (unknown) {
    return {
      key: "unknown-hardware",
      label: hardwareLabel || hardwareKey,
      unknown: true,
      vendor: "other",
      accelerator: "cpu",
      chipFamily: "Unknown",
      ramGb: null,
      vramGb: null,
      budgetGb: null,
    };
  }
  const trimmedLabel = hardwareLabel.trim();
  const primary = (trimmedLabel ? trimmedLabel : hardwareKey).toLowerCase();
  const lower = `${hardwareLabel} ${hardwareKey}`.toLowerCase();
  if (spec) {
    const ramGb = spec.ram_gb ?? null;
    const vramGb = spec.vram_gb ?? null;
    const budgetGb = spec.accelerator === "gpu" ? (vramGb ?? ramGb) : (ramGb ?? vramGb);
    return {
      key: hardwareKey,
      label: hardwareLabel || hardwareKey,
      unknown: false,
      vendor: spec.vendor,
      accelerator: spec.accelerator,
      chipFamily: spec.chip_family || detectChipFamily(primary, spec.vendor),
      ramGb,
      vramGb,
      budgetGb,
    };
  }

  const { vendor, accelerator } = detectVendorAndAccelerator(lower);
  const chipFamily = detectChipFamily(primary, vendor);
  const { ramGb, vramGb } = extractMemory(primary, accelerator);
  const budgetGb = accelerator === "gpu" ? (vramGb ?? ramGb) : (ramGb ?? vramGb);

  return {
    key: hardwareKey,
    label: hardwareLabel || hardwareKey,
    unknown: false,
    vendor,
    accelerator,
    chipFamily,
    ramGb,
    vramGb,
    budgetGb,
  };
}

export function selectPrimaryMemoryBytes(
  peakMemBytes: number | null | undefined,
  peakGpuMemBytes: number | null | undefined,
  accelerator: HardwareAccelerator,
  options?: { allowZero?: boolean },
): { bytes: number; source: "ram" | "vram" } | null {
  const allowZero = options?.allowZero === true;
  const isValid = (value: number | null | undefined): value is number =>
    typeof value === "number" && Number.isFinite(value) && (allowZero ? value >= 0 : value > 0);
  const ram = isValid(peakMemBytes) ? peakMemBytes : null;
  const vram = isValid(peakGpuMemBytes) ? peakGpuMemBytes : null;
  if (accelerator === "gpu") {
    if (vram !== null) return { bytes: vram, source: "vram" };
    if (ram !== null) return { bytes: ram, source: "ram" };
    return null;
  }
  if (ram !== null) return { bytes: ram, source: "ram" };
  if (vram !== null) return { bytes: vram, source: "vram" };
  return null;
}

export interface ArtifactFootprintHints {
  readonly download_bytes?: number | null;
  readonly estimated_mem_bytes?: number | null;
}

export function rowMeasuredFootprintGb(
  peakMemBytes: number | null,
  peakGpuMemBytes: number | null,
  accelerator: HardwareAccelerator = "gpu",
): number | null {
  const selected = selectPrimaryMemoryBytes(peakMemBytes, peakGpuMemBytes, accelerator);
  return selected ? selected.bytes / BYTES_PER_GIB : null;
}

export function effectiveModelFootprintGb(
  peakMemBytes: number | null,
  peakGpuMemBytes: number | null,
  accelerator: HardwareAccelerator = "gpu",
  hints?: ArtifactFootprintHints | null,
): number | null {
  const measuredGb = rowMeasuredFootprintGb(peakMemBytes, peakGpuMemBytes, accelerator);
  const dlGb =
    typeof hints?.download_bytes === "number" &&
    Number.isFinite(hints.download_bytes) &&
    hints.download_bytes > 0
      ? hints.download_bytes / BYTES_PER_GIB
      : null;
  const estGb =
    typeof hints?.estimated_mem_bytes === "number" &&
    Number.isFinite(hints.estimated_mem_bytes) &&
    hints.estimated_mem_bytes > 0
      ? hints.estimated_mem_bytes / BYTES_PER_GIB
      : null;
  const floorGb =
    dlGb !== null && estGb !== null ? Math.max(dlGb, estGb) : (dlGb ?? estGb);
  if (measuredGb !== null && floorGb !== null) {
    return Math.max(measuredGb, floorGb);
  }
  return measuredGb ?? floorGb;
}

export function memoryBucketCeilingGb(bucket: HardwareMemoryBucket): number | null {
  switch (bucket) {
    case "le8":
      return 8;
    case "le16":
      return 16;
    case "le24":
      return 24;
    case "le48":
      return 48;
    case "le64":
      return 64;
    default:
      return null;
  }
}

export function resolveMemoryUtilizationRatio(
  accelerator: HardwareAccelerator,
  selectedSource: "ram" | "vram" | null,
): number {
  if (accelerator === "unified") return RECOMMENDED_HOST_UTILIZATION_RATIO;
  if (selectedSource !== null) {
    return selectedSource === "vram"
      ? RECOMMENDED_VRAM_UTILIZATION_RATIO
      : RECOMMENDED_HOST_UTILIZATION_RATIO;
  }
  return accelerator === "gpu"
    ? RECOMMENDED_VRAM_UTILIZATION_RATIO
    : RECOMMENDED_HOST_UTILIZATION_RATIO;
}

export function matchesHardwareBudgetBucket(
  budgetGb: number | null,
  bucket: HardwareMemoryBucket,
): boolean {
  if (bucket === "all") return true;
  if (budgetGb === null || !Number.isFinite(budgetGb)) return false;
  const ceiling = memoryBucketCeilingGb(bucket);
  if (ceiling === null) return budgetGb > 64;
  return budgetGb <= ceiling;
}

export function matchesMemoryBucket(
  hw: ClassifiedHardware,
  peakMemBytes: number | null,
  peakGpuMemBytes: number | null,
  bucket: HardwareMemoryBucket,
  hints?: ArtifactFootprintHints | null,
): boolean {
  if (bucket === "all") return true;
  const footprintGb = effectiveModelFootprintGb(peakMemBytes, peakGpuMemBytes, hw.accelerator, hints);
  const selected = selectPrimaryMemoryBytes(peakMemBytes, peakGpuMemBytes, hw.accelerator);
  const ratio = resolveMemoryUtilizationRatio(hw.accelerator, selected?.source ?? null);
  const requiredMemoryGb = footprintGb !== null ? footprintGb / ratio : null;
  const ceiling = memoryBucketCeilingGb(bucket);

  if (ceiling === null) {
    if (requiredMemoryGb !== null && requiredMemoryGb > 64 + MEMORY_HEADROOM_EPSILON) return true;
    if (hw.budgetGb !== null) return hw.budgetGb > 64;
    return false;
  }

  if (requiredMemoryGb !== null) {
    return requiredMemoryGb <= ceiling + MEMORY_HEADROOM_EPSILON;
  }
  if (hw.budgetGb !== null) {
    return hw.budgetGb <= ceiling;
  }
  return false;
}

import { isUnknownHardware } from "@/modules/community/benchmark-hardware";

export const HARDWARE_VENDORS = ["apple", "nvidia", "amd", "intel", "other"] as const;
export type HardwareVendor = (typeof HARDWARE_VENDORS)[number];

export const HARDWARE_ACCELERATORS = ["unified", "gpu", "cpu"] as const;
export type HardwareAccelerator = (typeof HARDWARE_ACCELERATORS)[number];

export const MEMORY_BUCKETS = ["all", "le8", "le16", "le24", "le48", "le64", "gt64"] as const;
export type HardwareMemoryBucket = (typeof MEMORY_BUCKETS)[number];

export interface HardwareSpec {
  vendor: HardwareVendor;
  accelerator: HardwareAccelerator;
  chip_family?: string | null;
  ram_gb?: number | null;
  vram_gb?: number | null;
}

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
const MAX_MEM_GB = 65536;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validGb(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > MAX_MEM_GB) {
    return null;
  }
  return Math.round(value * 10) / 10;
}

function matchVendor(value: unknown): HardwareVendor | null {
  for (const vendor of HARDWARE_VENDORS) {
    if (vendor === value) return vendor;
  }
  return null;
}

function matchAccelerator(value: unknown): HardwareAccelerator | null {
  for (const accelerator of HARDWARE_ACCELERATORS) {
    if (accelerator === value) return accelerator;
  }
  return null;
}

export function parseHardwareSpec(raw: unknown): HardwareSpec | null {
  if (!isRecord(raw)) return null;
  const vendor = matchVendor(raw.vendor);
  const accelerator = matchAccelerator(raw.accelerator);
  if (!vendor || !accelerator) return null;
  const chipFamily =
    typeof raw.chip_family === "string" && raw.chip_family.trim().length > 0
      ? raw.chip_family.trim().slice(0, 64)
      : null;
  const ramGb = validGb(raw.ram_gb);
  const vramGb = validGb(raw.vram_gb);
  return {
    vendor,
    accelerator,
    ...(chipFamily ? { chip_family: chipFamily } : {}),
    ...(ramGb !== null ? { ram_gb: ramGb } : {}),
    ...(vramGb !== null ? { vram_gb: vramGb } : {}),
  };
}

function parseSizeGb(matchNum: string, unit: string): number | null {
  const num = Number(matchNum);
  if (!Number.isFinite(num) || num <= 0 || num > MAX_MEM_GB) return null;
  if (unit.toLowerCase().startsWith("t")) return Math.round(num * 1024);
  return Math.round(num * 10) / 10;
}

function detectVendor(lower: string): HardwareVendor {
  if (/\b(?:apple|m[1-9](?:\s*(?:pro|max|ultra))?)\b/.test(lower)) return "apple";
  if (/\b(?:nvidia|rtx|gtx|geforce|tesla|quadro|a100|a6000|h100|h200|l40s?|b200|dgx|jetson)\b/.test(lower)) {
    return "nvidia";
  }
  if (/\b(?:amd|radeon|rx\s*\d|instinct|mi\d{3}|ryzen|epyc|strix)\b/.test(lower)) return "amd";
  if (/\b(?:intel|core\s*i\d|core\s*ultra|xeon|arc\s*[ab]\d)\b/.test(lower)) return "intel";
  return "other";
}

function detectChipFamily(lower: string, vendor: HardwareVendor): string {
  const apple = /\b(m[1-9](?:\s+(?:pro|max|ultra))?)\b/i.exec(lower);
  if (vendor === "apple" && apple?.[1]) {
    return `Apple ${apple[1].replace(/\b\w/g, (c) => c.toUpperCase())}`;
  }
  const nvidia = /\b((?:rtx|gtx)\s*\d{3,4}(?:\s*(?:ti|super|laptop|mobile))?|[ahbl]\d{2,3}s?)\b/i.exec(lower);
  if (vendor === "nvidia" && nvidia?.[1]) {
    return nvidia[1].toUpperCase().replace(/\s+/g, " ");
  }
  const amd = /\b((?:rx|mi)\s*\d{3,4}(?:\s*(?:xt|xtx|x))?|ryzen\s+ai\s+max\+?\s*\d{3})\b/i.exec(lower);
  if (vendor === "amd" && amd?.[1]) {
    return amd[1].toUpperCase().replace(/\s+/g, " ");
  }
  if (vendor === "intel") {
    const arc = /\b(arc\s*[ab]\d{3})\b/i.exec(lower);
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

function pickMemoryGb(primary: number | null, fallbackList: readonly number[]): number | null {
  if (primary !== null) return primary;
  const first = fallbackList[0];
  return first === undefined ? null : first;
}

function extractMemory(lower: string, vendor: HardwareVendor): {
  accelerator: HardwareAccelerator;
  ramGb: number | null;
  vramGb: number | null;
} {
  const ramGbParsed = matchToGb(
    /(\d+(?:\.\d+)?)\s*(g|gb|gib|tb|tib)\s*(?:ram|system\s*ram|memory|unified)/i.exec(lower),
  );
  const vramGbParsed = matchToGb(
    /(\d+(?:\.\d+)?)\s*(g|gb|gib|tb|tib)\s*vram/i.exec(lower),
  );
  const allSizes: number[] = [];
  for (const match of lower.matchAll(/(\d+(?:\.\d+)?)\s*(gb|gib|tb|tib)\b/gi)) {
    const parsed = matchToGb(match);
    if (parsed !== null) allSizes.push(parsed);
  }

  if (vendor === "apple") {
    return { accelerator: "unified", ramGb: pickMemoryGb(ramGbParsed, allSizes), vramGb: null };
  }

  if (vendor === "amd" && /\bryzen\s+ai\s+max\b|\bstrix\s+halo\b/.test(lower)) {
    return { accelerator: "unified", ramGb: pickMemoryGb(ramGbParsed, allSizes), vramGb: null };
  }

  const isDiscreteGpu =
    vendor === "nvidia" ||
    (vendor === "amd" && /\b(?:radeon|rx\s*\d|mi\d{3}|instinct)\b/.test(lower)) ||
    (vendor === "intel" && /\barc\s*[ab]\d/.test(lower));

  if (isDiscreteGpu) {
    const distinctSizes = allSizes.filter(
      (s) => ramGbParsed === null || Math.abs(s - ramGbParsed) > 0.1,
    );
    const fallbackVram = pickMemoryGb(null, distinctSizes.length > 0 ? distinctSizes : allSizes);
    return {
      accelerator: "gpu",
      ramGb: ramGbParsed,
      vramGb: vramGbParsed !== null ? vramGbParsed : fallbackVram,
    };
  }

  return { accelerator: "cpu", ramGb: pickMemoryGb(ramGbParsed, allSizes), vramGb: null };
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
      chipFamily: spec.chip_family || detectChipFamily(lower, spec.vendor),
      ramGb,
      vramGb,
      budgetGb,
    };
  }

  const vendor = detectVendor(lower);
  const chipFamily = detectChipFamily(lower, vendor);
  const { accelerator, ramGb, vramGb } = extractMemory(lower, vendor);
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

export function rowMeasuredFootprintGb(
  peakMemBytes: number | null,
  peakGpuMemBytes: number | null,
): number | null {
  const ram = typeof peakMemBytes === "number" && Number.isFinite(peakMemBytes) && peakMemBytes > 0
    ? peakMemBytes / BYTES_PER_GIB
    : null;
  const vram =
    typeof peakGpuMemBytes === "number" && Number.isFinite(peakGpuMemBytes) && peakGpuMemBytes > 0
      ? peakGpuMemBytes / BYTES_PER_GIB
      : null;
  if (vram !== null) return vram;
  return ram;
}

export function matchesMemoryBucket(
  hw: ClassifiedHardware,
  peakMemBytes: number | null,
  peakGpuMemBytes: number | null,
  bucket: HardwareMemoryBucket,
): boolean {
  if (bucket === "all") return true;
  const footprintGb = rowMeasuredFootprintGb(peakMemBytes, peakGpuMemBytes);
  const ceiling =
    bucket === "le8"
      ? 8
      : bucket === "le16"
        ? 16
        : bucket === "le24"
          ? 24
          : bucket === "le48"
            ? 48
            : bucket === "le64"
              ? 64
              : null;

  if (ceiling === null) {
    if (hw.budgetGb !== null) return hw.budgetGb > 64;
    return footprintGb !== null && footprintGb > 64;
  }

  if (footprintGb !== null) {
    return footprintGb <= ceiling;
  }
  if (hw.budgetGb !== null) {
    return hw.budgetGb <= ceiling;
  }
  return false;
}

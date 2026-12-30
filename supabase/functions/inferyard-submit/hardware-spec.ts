type MajorHardwareVendor = "apple" | "nvidia" | "amd";
type OtherHardwareVendor = "intel" | "other";
export type HardwareSpecVendor = MajorHardwareVendor | OtherHardwareVendor;
export type HardwareSpecAccelerator = "unified" | "gpu" | "cpu";

const VENDOR_MAP = new Map<string, HardwareSpecVendor>([
  ["apple", "apple"],
  ["nvidia", "nvidia"],
  ["amd", "amd"],
  ["intel", "intel"],
  ["other", "other"],
]);
const ACCELERATOR_MAP = new Map<string, HardwareSpecAccelerator>([
  ["unified", "unified"],
  ["gpu", "gpu"],
  ["cpu", "cpu"],
]);
const MAX_MEM_GB = 65536;
const APPLE_CHIP_FAMILY_RE = /^(?:apple[\s-]+)?(m[1-9]\d*)(?:[\s-]+(pro|max|ultra))?$/i;

function canonicalizeChipFamily(vendor: HardwareSpecVendor, raw: string): string {
  if (vendor !== "apple") return raw;
  const match = APPLE_CHIP_FAMILY_RE.exec(raw);
  if (!match?.[1]) return raw;
  const gen = match[1].toUpperCase();
  const tier = match[2]
    ? `${match[2].charAt(0).toUpperCase()}${match[2].slice(1).toLowerCase()}`
    : "";
  return tier ? `Apple ${gen} ${tier}` : `Apple ${gen}`;
}

export interface ValidHardwareSpec {
  vendor: HardwareSpecVendor;
  accelerator: HardwareSpecAccelerator;
  chip_family?: string | null;
  ram_gb?: number | null;
  vram_gb?: number | null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseOptionalGb(obj: Record<string, unknown>, key: string): number | null | undefined {
  const val = obj[key];
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (typeof val !== "number" || !Number.isFinite(val) || val <= 0 || val > MAX_MEM_GB) {
    throw new Error("invalid_hardware_spec");
  }
  return Math.round(val * 10) / 10;
}

export function parseStrictHardwareSpec(raw: unknown): ValidHardwareSpec | null {
  if (raw === undefined || raw === null) return null;
  if (!isPlainObject(raw)) throw new Error("invalid_hardware_spec");
  const vendor = typeof raw.vendor === "string" ? VENDOR_MAP.get(raw.vendor) : undefined;
  const accelerator =
    typeof raw.accelerator === "string" ? ACCELERATOR_MAP.get(raw.accelerator) : undefined;
  if (!vendor || !accelerator) {
    throw new Error("invalid_hardware_spec");
  }
  let chipFamily: string | null | undefined;
  if (raw.chip_family !== undefined) {
    if (raw.chip_family === null) {
      chipFamily = null;
    } else if (typeof raw.chip_family === "string") {
      const trimmed = raw.chip_family.trim();
      if (trimmed.length > 64 || trimmed.includes("\u0000")) {
        throw new Error("invalid_hardware_spec");
      }
      chipFamily = trimmed.length > 0 ? canonicalizeChipFamily(vendor, trimmed) : null;
    } else {
      throw new Error("invalid_hardware_spec");
    }
  }
  const ramGb = parseOptionalGb(raw, "ram_gb");
  const vramGb = parseOptionalGb(raw, "vram_gb");
  return {
    vendor,
    accelerator,
    ...(chipFamily !== undefined ? { chip_family: chipFamily } : {}),
    ...(ramGb !== undefined ? { ram_gb: ramGb } : {}),
    ...(vramGb !== undefined ? { vram_gb: vramGb } : {}),
  };
}

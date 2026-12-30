export const HARDWARE_VENDORS = ["apple", "nvidia", "amd", "intel", "other"] as const;
export type HardwareVendor = (typeof HARDWARE_VENDORS)[number];

export const HARDWARE_ACCELERATORS = ["unified", "gpu", "cpu"] as const;
export type HardwareAccelerator = (typeof HARDWARE_ACCELERATORS)[number];

export const MAX_HARDWARE_MEM_GB = 65536;

const APPLE_CHIP_FAMILY_RE = /^(?:apple[\s-]+)?(m[1-9]\d*)(?:[\s-]+(pro|max|ultra))?$/i;

export interface HardwareSpec {
  vendor: HardwareVendor;
  accelerator: HardwareAccelerator;
  chip_family?: string | null;
  ram_gb?: number | null;
  vram_gb?: number | null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function matchOption<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === "string" ? (allowed.find((item) => item === value) ?? null) : null;
}

function validGb(value: unknown): number | null {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value <= 0 ||
    value > MAX_HARDWARE_MEM_GB
  ) {
    return null;
  }
  return Math.round(value * 10) / 10;
}

function parseStrictOptionalGb(
  obj: Record<string, unknown>,
  key: string,
): number | null | undefined {
  const val = obj[key];
  if (val === undefined) return undefined;
  if (val === null) return null;
  const rounded = validGb(val);
  if (rounded === null) {
    throw new Error("invalid_hardware_spec");
  }
  return rounded;
}

export function normalizeHardwareChipFamily(
  raw: string | null | undefined,
  vendor?: HardwareVendor,
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  if (vendor === "apple") {
    const match = APPLE_CHIP_FAMILY_RE.exec(trimmed);
    if (match?.[1]) {
      const gen = match[1].toUpperCase();
      const tier = match[2]
        ? `${match[2].charAt(0).toUpperCase()}${match[2].slice(1).toLowerCase()}`
        : "";
      return tier ? `Apple ${gen} ${tier}` : `Apple ${gen}`;
    }
  }
  return trimmed;
}

export function parseHardwareSpec(raw: unknown): HardwareSpec | null {
  if (!isPlainObject(raw)) return null;
  const vendor = matchOption(raw.vendor, HARDWARE_VENDORS);
  const accelerator = matchOption(raw.accelerator, HARDWARE_ACCELERATORS);
  if (!vendor || !accelerator) return null;
  const chipFamily =
    typeof raw.chip_family === "string"
      ? normalizeHardwareChipFamily(raw.chip_family.trim().slice(0, 64), vendor)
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

export function parseStrictHardwareSpec(raw: unknown): HardwareSpec | null {
  if (raw === undefined || raw === null) return null;
  if (!isPlainObject(raw)) throw new Error("invalid_hardware_spec");
  const vendor = matchOption(raw.vendor, HARDWARE_VENDORS);
  const accelerator = matchOption(raw.accelerator, HARDWARE_ACCELERATORS);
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
      chipFamily = normalizeHardwareChipFamily(trimmed, vendor);
    } else {
      throw new Error("invalid_hardware_spec");
    }
  }
  const ramGb = parseStrictOptionalGb(raw, "ram_gb");
  const vramGb = parseStrictOptionalGb(raw, "vram_gb");
  return {
    vendor,
    accelerator,
    ...(chipFamily !== undefined ? { chip_family: chipFamily } : {}),
    ...(ramGb !== undefined ? { ram_gb: ramGb } : {}),
    ...(vramGb !== undefined ? { vram_gb: vramGb } : {}),
  };
}

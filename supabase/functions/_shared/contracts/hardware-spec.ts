export const HARDWARE_VENDORS = ["apple", "nvidia", "amd", "intel", "other"] as const;
export type HardwareVendor = (typeof HARDWARE_VENDORS)[number];

export const HARDWARE_ACCELERATORS = ["unified", "gpu", "cpu"] as const;
export type HardwareAccelerator = (typeof HARDWARE_ACCELERATORS)[number];

export const MAX_HARDWARE_MEM_GB = 65536;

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

export function parseHardwareSpec(raw: unknown): HardwareSpec | null {
  if (!isPlainObject(raw)) return null;
  const vendor = matchOption(raw.vendor, HARDWARE_VENDORS);
  const accelerator = matchOption(raw.accelerator, HARDWARE_ACCELERATORS);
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
      chipFamily = trimmed.length > 0 ? trimmed : null;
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

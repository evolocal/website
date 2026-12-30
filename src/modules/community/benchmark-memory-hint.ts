import {
  classifyHardware,
  type HardwareSpec,
} from "@/modules/community/benchmark-hardware-taxonomy";
import type { LaunchConfigRecord } from "@/modules/community/launch-config";

export const COMMON_MEMORY_TIERS_GB = [
  8, 16, 24, 32, 48, 64, 96, 128, 192, 256, 512,
] as const;

const GIB = 1024 ** 3;
const RECOMMENDED_UTILIZATION_RATIO = 0.75;
const OVERFLOW_TIER_STEP_GB = 64;

export type LaunchMemoryKind = "unified" | "vram" | "ram";

interface LaunchMemoryHintMeasurements {
  peakMemBytes: number | null;
  peakGpuMemBytes: number | null;
}

interface LaunchMemoryHintExtras {
  hardwareSpec?: HardwareSpec | null;
  launchConfig?: LaunchConfigRecord | null;
}

export interface LaunchMemoryHintInput
  extends LaunchMemoryHintMeasurements,
    LaunchMemoryHintExtras {
  hardwareKey: string;
  hardwareLabel: string;
}

interface LaunchHardwareHintNumbers {
  peakBytes: number | null;
  recommendedGb: number | null;
}

export interface LaunchHardwareHintData extends LaunchHardwareHintNumbers {
  memoryKind: LaunchMemoryKind;
  hardwareLabel: string | null;
  unknownHardware: boolean;
  memoryOverride: boolean;
}

function validPositiveBytes(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

export function recommendMemoryTierGb(peakBytes: number): number | null {
  if (!Number.isFinite(peakBytes) || peakBytes <= 0) return null;
  const targetGb = peakBytes / GIB / RECOMMENDED_UTILIZATION_RATIO;
  for (const tier of COMMON_MEMORY_TIERS_GB) {
    if (tier >= targetGb - 1e-9) return tier;
  }
  return Math.ceil(targetGb / OVERFLOW_TIER_STEP_GB) * OVERFLOW_TIER_STEP_GB;
}

export function computeLaunchHardwareHint(row: LaunchMemoryHintInput): LaunchHardwareHintData {
  const hw = classifyHardware(row.hardwareKey, row.hardwareLabel, row.hardwareSpec);
  const ramBytes = validPositiveBytes(row.peakMemBytes);
  const vramBytes = validPositiveBytes(row.peakGpuMemBytes);

  let peakBytes: number | null = null;
  let memoryKind: LaunchMemoryKind =
    hw.accelerator === "gpu" ? "vram" : hw.accelerator === "unified" ? "unified" : "ram";

  if (hw.accelerator === "gpu") {
    if (vramBytes !== null) {
      peakBytes = vramBytes;
      memoryKind = "vram";
    } else if (ramBytes !== null) {
      peakBytes = ramBytes;
      memoryKind = "ram";
    }
  } else if (hw.accelerator === "unified") {
    if (ramBytes !== null) {
      peakBytes = ramBytes;
      memoryKind = "unified";
    } else if (vramBytes !== null) {
      peakBytes = vramBytes;
      memoryKind = "unified";
    }
  } else if (ramBytes !== null) {
    peakBytes = ramBytes;
    memoryKind = "ram";
  } else if (vramBytes !== null) {
    peakBytes = vramBytes;
    memoryKind = "vram";
  }

  const trimmedHardware = row.hardwareLabel.trim();
  const hardwareLabel = hw.unknown ? null : trimmedHardware || hw.label || null;

  return {
    peakBytes,
    recommendedGb: peakBytes !== null ? recommendMemoryTierGb(peakBytes) : null,
    memoryKind,
    hardwareLabel,
    unknownHardware: hw.unknown,
    memoryOverride: row.launchConfig?.memory_override === true,
  };
}

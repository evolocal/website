import {
  classifyHardware,
  selectPrimaryMemoryBytes,
  type HardwareSpec,
} from "@/modules/community/benchmark-hardware-taxonomy";
import type { LaunchConfigRecord } from "@/modules/community/launch-config";

export const COMMON_MEMORY_TIERS_GB = [
  8, 16, 24, 32, 48, 64, 96, 128, 192, 256, 512,
] as const;

const GIB = 1024 ** 3;
const RECOMMENDED_VRAM_UTILIZATION_RATIO = 0.9;
const RECOMMENDED_HOST_UTILIZATION_RATIO = 0.75;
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

export function recommendMemoryTierGb(
  peakBytes: number,
  memoryKind: LaunchMemoryKind = "unified",
): number | null {
  if (!Number.isFinite(peakBytes) || peakBytes <= 0) return null;
  const ratio =
    memoryKind === "vram"
      ? RECOMMENDED_VRAM_UTILIZATION_RATIO
      : RECOMMENDED_HOST_UTILIZATION_RATIO;
  const targetGb = peakBytes / GIB / ratio;
  for (const tier of COMMON_MEMORY_TIERS_GB) {
    if (tier >= targetGb - 1e-9) return tier;
  }
  return Math.ceil(targetGb / OVERFLOW_TIER_STEP_GB) * OVERFLOW_TIER_STEP_GB;
}

export function computeLaunchHardwareHint(row: LaunchMemoryHintInput): LaunchHardwareHintData {
  const hw = classifyHardware(row.hardwareKey, row.hardwareLabel, row.hardwareSpec);
  const selected = selectPrimaryMemoryBytes(
    row.peakMemBytes,
    row.peakGpuMemBytes,
    hw.accelerator,
  );
  const peakBytes = selected?.bytes ?? null;
  const memoryKind: LaunchMemoryKind =
    hw.accelerator === "unified"
      ? "unified"
      : selected
        ? selected.source === "vram"
          ? "vram"
          : "ram"
        : hw.accelerator === "gpu"
          ? "vram"
          : "ram";

  const trimmedHardware = row.hardwareLabel.trim();
  const hardwareLabel = hw.unknown ? null : trimmedHardware || hw.label || null;

  return {
    peakBytes,
    recommendedGb: peakBytes !== null ? recommendMemoryTierGb(peakBytes, memoryKind) : null,
    memoryKind,
    hardwareLabel,
    unknownHardware: hw.unknown,
    memoryOverride: row.launchConfig?.memory_override === true,
  };
}

import { modelLabel } from "@/modules/community/benchmark-adapters";
import { dimensionKey } from "@/modules/community/benchmark-dimensions";
import { memoryFootprint, tuningGainValue } from "@/modules/community/benchmark-filter-sort";
import { isUnknownHardware } from "@/modules/community/benchmark-hardware";
import type {
  AgentBestMetrics,
  BenchmarkRow,
  BenchmarkSummary,
  BenchmarkTuningGainLeader,
  OsBestPass,
  SummarizeOptions,
} from "@/modules/community/benchmark-types";
import { OS_OPS_KEYS, osOpsPassRate } from "@/modules/community/os-ops";

function isValidRate(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

function isValidNonNegative(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function countRuns(rows: readonly BenchmarkRow[]): number {
  let total = 0;
  for (const row of rows) {
    const count = row.sampleCount;
    if (count === null) {
      total += 1;
    } else if (typeof count === "number" && Number.isInteger(count) && count >= 0) {
      total += count;
    }
  }
  return total;
}

export function summarize(
  official: readonly BenchmarkRow[] | null,
  community: readonly BenchmarkRow[] | null,
  options?: SummarizeOptions,
): BenchmarkSummary {
  const models = new Set<string>();
  const hardware = new Set<string>();
  let bestPass: BenchmarkSummary["bestPass"] = null;
  const bestOsPass: OsBestPass = { os_windows: null, os_linux: null, os_macos: null };
  const bestAgentMetrics: AgentBestMetrics = {
    coldPrefill: null,
    warmTtft: null,
    longCtxDecode: null,
    cacheHit: null,
    toolValid: null,
  };
  let bestSpeed: BenchmarkSummary["bestSpeed"] = null;
  let lowestMemory: BenchmarkSummary["lowestMemory"] = null;
  let bestLatency: BenchmarkSummary["bestLatency"] = null;
  let tunedCount = 0;
  let exactTunedCount = 0;
  let bestExactGain: BenchmarkTuningGainLeader | null = null;
  let bestAnyGain: BenchmarkTuningGainLeader | null = null;
  const engines = new Set<string>();
  const quants = new Set<string>();

  for (const row of [...(official ?? []), ...(community ?? [])]) {
    const label = modelLabel(row);
    models.add(label);
    if (!isUnknownHardware(row.hardwareKey, row.hardwareLabel)) {
      hardware.add(row.hardwareKey);
    }
    engines.add(dimensionKey(row, "engine"));
    if (row.meta?.quantization) quants.add(dimensionKey(row, "quant"));
    const footprint = memoryFootprint(row);
    if (
      footprint !== null &&
      Number.isFinite(footprint) &&
      footprint > 0 &&
      (!lowestMemory || footprint < lowestMemory.bytes)
    ) {
      lowestMemory = {
        bytes: footprint,
        ram: isValidNonNegative(row.peakMemBytes) ? row.peakMemBytes : null,
        vram: isValidNonNegative(row.peakGpuMemBytes) ? row.peakGpuMemBytes : null,
        label,
        hardware: row.hardwareLabel,
        hardwareKey: row.hardwareKey,
      };
    }
    if (isValidNonNegative(row.latencyP50Ms) && (!bestLatency || row.latencyP50Ms < bestLatency.ms)) {
      bestLatency = {
        ms: row.latencyP50Ms,
        label,
        hardware: row.hardwareLabel,
        hardwareKey: row.hardwareKey,
      };
    }
    if (isValidRate(row.passRate) && (!bestPass || row.passRate > bestPass.rate)) {
      bestPass = {
        rate: row.passRate,
        label,
        hardware: row.hardwareLabel,
        hardwareKey: row.hardwareKey,
      };
    }
    for (const osKey of OS_OPS_KEYS) {
      const rate = osOpsPassRate(row.categoryScores, osKey);
      if (isValidRate(rate) && (!bestOsPass[osKey] || rate > bestOsPass[osKey].rate)) {
        bestOsPass[osKey] = {
          rate,
          label,
          hardware: row.hardwareLabel,
          hardwareKey: row.hardwareKey,
        };
      }
    }
    const am = row.agentMetrics;
    if (am) {
      if (
        isValidNonNegative(am.cold_prefill_tps) &&
        (!bestAgentMetrics.coldPrefill || am.cold_prefill_tps > bestAgentMetrics.coldPrefill.tps)
      ) {
        bestAgentMetrics.coldPrefill = {
          tps: am.cold_prefill_tps,
          label,
          hardware: row.hardwareLabel,
          hardwareKey: row.hardwareKey,
        };
      }
      if (
        isValidNonNegative(am.warm_ttft_p50_ms) &&
        (!bestAgentMetrics.warmTtft || am.warm_ttft_p50_ms < bestAgentMetrics.warmTtft.ms)
      ) {
        bestAgentMetrics.warmTtft = {
          ms: am.warm_ttft_p50_ms,
          label,
          hardware: row.hardwareLabel,
          hardwareKey: row.hardwareKey,
        };
      }
      const decodeTps = isValidNonNegative(am.decode_tps_median)
        ? am.decode_tps_median
        : isValidNonNegative(row.decodeTps)
          ? row.decodeTps
          : isValidNonNegative(row.speed)
            ? row.speed
            : null;
      if (
        decodeTps !== null &&
        (!bestAgentMetrics.longCtxDecode || decodeTps > bestAgentMetrics.longCtxDecode.tps)
      ) {
        bestAgentMetrics.longCtxDecode = {
          tps: decodeTps,
          label,
          hardware: row.hardwareLabel,
          hardwareKey: row.hardwareKey,
        };
      }
      if (
        isValidRate(am.cache_hit_rate) &&
        (!bestAgentMetrics.cacheHit || am.cache_hit_rate > bestAgentMetrics.cacheHit.rate)
      ) {
        bestAgentMetrics.cacheHit = {
          rate: am.cache_hit_rate,
          label,
          hardware: row.hardwareLabel,
          hardwareKey: row.hardwareKey,
        };
      }
      if (
        isValidRate(am.valid_tool_call_rate) &&
        (!bestAgentMetrics.toolValid || am.valid_tool_call_rate > bestAgentMetrics.toolValid.rate)
      ) {
        bestAgentMetrics.toolValid = {
          rate: am.valid_tool_call_rate,
          label,
          hardware: row.hardwareLabel,
          hardwareKey: row.hardwareKey,
        };
      }
    }
    if (isValidNonNegative(row.speed) && (!bestSpeed || row.speed > bestSpeed.tps)) {
      bestSpeed = {
        tps: row.speed,
        label,
        hardware: row.hardwareLabel,
        hardwareKey: row.hardwareKey,
      };
    }
    const tuning = row.launchConfig?.tuning;
    if (tuning) {
      tunedCount += 1;
      if (tuning.answer_class === "exact") {
        exactTunedCount += 1;
      }
      const gain = tuningGainValue(row);
      if (gain !== null) {
        const candidate: BenchmarkTuningGainLeader = {
          gainPct: gain,
          baseTps: isValidNonNegative(tuning.base_tps) ? tuning.base_tps : null,
          tunedTps: isValidNonNegative(tuning.tuned_tps)
            ? tuning.tuned_tps
            : isValidNonNegative(row.speed)
              ? row.speed
              : null,
          ...(tuning.answer_class ? { answerClass: tuning.answer_class } : {}),
          label,
          hardware: row.hardwareLabel,
          hardwareKey: row.hardwareKey,
        };
        if (tuning.answer_class === "exact") {
          if (!bestExactGain || gain > bestExactGain.gainPct) {
            bestExactGain = candidate;
          }
        }
        if (!bestAnyGain || gain > bestAnyGain.gainPct) {
          bestAnyGain = candidate;
        }
      }
    }
  }

  const officialCount = official === null ? null : countRuns(official);
  const communityCount = community === null ? null : countRuns(community);
  const isAggregates =
    options?.communityKind === "aggregates" ||
    (options?.communityKind === undefined &&
      community !== null &&
      community.length > 0 &&
      community.every((row) => row.sampleCount !== null));
  const communityGroupCount = community !== null && isAggregates ? community.length : null;
  const totalRuns =
    officialCount === null && communityCount === null
      ? null
      : (officialCount ?? 0) + (communityCount ?? 0);

  return {
    officialCount,
    communityCount,
    communityGroupCount,
    totalRuns,
    modelCount: models.size,
    hardwareCount: hardware.size,
    bestPass,
    bestOsPass,
    bestAgentMetrics,
    bestSpeed,
    engineCount: engines.size,
    quantCount: quants.size,
    lowestMemory,
    bestLatency,
    tunedCount,
    exactTunedCount,
    bestTunedGain: bestExactGain ?? bestAnyGain,
  };
}

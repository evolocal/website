import {
  AGENT_INTERACTION_SUITE,
  agentSortMetricValue,
  isAgentSortKey,
  parseAgentId,
  parseAgentMetrics,
  type AgentMetricsRecord,
  type AgentSortKey,
} from "@/modules/community/agent-interaction";
import {
  hasModelPlatform,
  matchesArtifactSearch,
  type ModelHostPlatform,
} from "@/modules/community/catalog-sources";
import { dimensionKey } from "@/modules/community/benchmark-dimensions";
import type {
  PublicBenchmarkSubmission,
  PublicCommunityAggregate,
} from "@/modules/community/contracts";
import {
  parseLaunchConfig,
  type LaunchConfigRecord,
  type LaunchTuningAnswerClass,
} from "@/modules/community/launch-config";
import type {
  CatalogArtifactMeta,
  OfficialBenchmarkEntry,
} from "@/modules/community/official-catalog";
import {
  OS_OPS_KEYS,
  isOsOpsSortKey,
  osOpsPassRate,
  parseCategoryScores,
  parseMedianCategoryPassRates,
  toCategoryScoresDisplay,
  type CategoryScoresDisplayMap,
  type OsOpsKey,
} from "@/modules/community/os-ops";

export type BenchmarkTab = "official" | "aggregates" | "submissions";
export type PlatformFilter = "all" | ModelHostPlatform;
export type ReasoningFilter = "all" | "off" | "on";
export type TuningFilter = "all" | "tuned" | "exact";
export type SortKey =
  | "pass_rate"
  | "speed"
  | "tuning_gain"
  | "memory"
  | "latency"
  | "date"
  | OsOpsKey
  | AgentSortKey;
export type SortDir = "desc" | "asc";

export interface BenchmarkFilters {
  query: string;
  hardware: string;
  platform: PlatformFilter;
  reasoning: ReasoningFilter;
  tuning: TuningFilter;
  engine: string;
  quant: string;
  suite: string;
  agent: string;
  contextTier: string;
}

export interface BenchmarkSort {
  key: SortKey;
  dir: SortDir;
}

export interface BenchmarkRow {
  key: string;
  artifactId: string;
  meta?: CatalogArtifactMeta;
  hardwareKey: string;
  hardwareLabel: string;
  engine: string;
  backend: string;
  suite: string;
  bundleVersion: string;
  scorerVersion: string | null;
  reasoningMode: "off" | "on";
  passRate: number | null;
  passed: number | null;
  total: number | null;
  categoryScores: CategoryScoresDisplayMap | null;
  speed: number | null;
  speedMetric: string;
  speedRange: string | null;
  decodeTps: number | null;
  outputTps: number | null;
  peakMemBytes: number | null;
  peakGpuMemBytes: number | null;
  latencyP50Ms: number | null;
  latencyP95Ms: number | null;
  contextSize: number | null;
  launchConfig: LaunchConfigRecord | null;
  agentId: string | null;
  agentMetrics: AgentMetricsRecord | null;
  date: string;
  submitter: string | null;
  submitterAvatarUrl: string | null;
  sampleCount: number | null;
  contributorCount: number | null;
}

export interface BenchmarkGroup {
  key: string;
  label?: string;
  lead: BenchmarkRow;
  rest: BenchmarkRow[];
}

export interface HardwareIndex {
  resolve: (raw: string) => string;
  label: (key: string) => string;
}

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
      if (row.hardware_class) {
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

export function officialToRow(row: OfficialBenchmarkEntry, hw: HardwareIndex): BenchmarkRow {
  const hardwareKey = hw.resolve(row.hardware_label);
  const agentMetrics = parseAgentMetrics(row.agent_metrics);
  const agentId = parseAgentId(row.agent_id) ?? agentMetrics?.agent_id ?? null;
  return {
    key: `official:${row.id}`,
    artifactId: row.artifact_id,
    meta: {
      title: row.model_title,
      quantization: row.quantization,
      model_publisher: row.model_publisher,
      artifact_publisher: row.artifact_publisher,
      ...(row.base_model ? { base_model: row.base_model } : {}),
      sources: row.sources ?? [],
    },
    hardwareKey,
    hardwareLabel: row.hardware_label || hw.label(hardwareKey),
    engine: row.engine,
    backend: row.backend,
    suite: row.suite,
    bundleVersion: row.bundle_version,
    scorerVersion: row.scorer_version?.trim() || null,
    reasoningMode: row.reasoning_mode,
    passRate: row.pass_rate,
    passed: row.passed,
    total: row.total,
    categoryScores: toCategoryScoresDisplay(parseCategoryScores(row.category_scores)),
    speed: row.speed_tps,
    speedMetric: row.speed_metric,
    speedRange: null,
    decodeTps: row.decode_tps,
    outputTps: row.output_tps,
    peakMemBytes: row.peak_mem_bytes,
    peakGpuMemBytes: row.peak_gpu_mem_bytes,
    latencyP50Ms: row.latency_p50_ms,
    latencyP95Ms: row.latency_p95_ms,
    contextSize: row.context_size ?? agentMetrics?.context_tier ?? null,
    launchConfig: parseLaunchConfig(row.launch_config),
    agentId,
    agentMetrics,
    date: row.measured_at,
    submitter: null,
    submitterAvatarUrl: null,
    sampleCount: null,
    contributorCount: null,
  };
}

export function aggregateToRow(
  row: PublicCommunityAggregate,
  meta: CatalogArtifactMeta | undefined,
  hw: HardwareIndex,
): BenchmarkRow {
  const hardwareKey = hw.resolve(row.hardware_class);
  const agentMetrics = parseAgentMetrics(row.median_agent_metrics);
  const agentId = parseAgentId(row.agent_id) ?? agentMetrics?.agent_id ?? null;
  const contextTier =
    agentMetrics?.context_tier ??
    (row.suite === AGENT_INTERACTION_SUITE ? (row.recommended_launch_config?.context_size ?? null) : null);
  const speedRange =
    row.sample_count > 1 && row.p25_tps !== null && row.p75_tps !== null
      ? `${row.p25_tps.toFixed(0)}–${row.p75_tps.toFixed(0)}`
      : null;
  return {
    key: [
      "aggregate",
      row.artifact_id,
      row.hardware_class,
      row.engine,
      row.backend,
      row.suite,
      row.bundle_version,
      row.scorer_version,
      row.reasoning_mode,
      row.speed_metric,
      ...(agentId ? [agentId] : []),
      ...(contextTier != null ? [String(contextTier)] : []),
    ].join("|"),
    artifactId: row.artifact_id,
    meta,
    hardwareKey,
    hardwareLabel: hw.label(hardwareKey),
    engine: row.engine,
    backend: row.backend,
    suite: row.suite,
    bundleVersion: row.bundle_version,
    scorerVersion: row.scorer_version?.trim() || null,
    reasoningMode: row.reasoning_mode,
    passRate: row.median_pass_rate,
    passed: null,
    total: null,
    categoryScores: parseMedianCategoryPassRates(row.median_category_pass_rates),
    speed: row.median_tps,
    speedMetric: row.speed_metric,
    speedRange,
    decodeTps: row.speed_metric === "decode_tps" ? row.median_tps : null,
    outputTps: row.speed_metric === "output_tps" ? row.median_tps : null,
    peakMemBytes: row.median_peak_mem_bytes ?? null,
    peakGpuMemBytes: row.median_peak_gpu_mem_bytes ?? null,
    latencyP50Ms: row.median_latency_p50_ms ?? null,
    latencyP95Ms: null,
    contextSize: row.recommended_launch_config?.context_size ?? agentMetrics?.context_tier ?? null,
    launchConfig: parseLaunchConfig(row.recommended_launch_config),
    agentId,
    agentMetrics,
    date: row.updated_at,
    submitter: null,
    submitterAvatarUrl: null,
    sampleCount: row.sample_count,
    contributorCount: row.contributor_count,
  };
}

export function filterAggregateRows(
  aggregates: readonly PublicCommunityAggregate[],
  meta: Readonly<Record<string, CatalogArtifactMeta | undefined>>,
  hw: HardwareIndex,
): BenchmarkRow[] {
  return aggregates
    .filter((row) => !isUnknownHardware(row.hardware_class))
    .map((row) => aggregateToRow(row, meta[row.artifact_id], hw))
    .filter((row) => !isUnknownHardware(row.hardwareKey, row.hardwareLabel));
}

export interface SubmittedModelIdentity {
  artifact_id: string;
  model_title?: string | null;
  model_quantization?: string | null;
  model_publisher?: string | null;
}

export function resolveSubmissionMeta(
  row: SubmittedModelIdentity,
  catalogMeta?: CatalogArtifactMeta,
): CatalogArtifactMeta | undefined {
  if (catalogMeta) return catalogMeta;
  const title = row.model_title?.trim() ?? "";
  const quantization = row.model_quantization?.trim() ?? "";
  const publisher = row.model_publisher?.trim() ?? "";
  if (!title && !quantization && !publisher) return undefined;
  return {
    title: title || row.artifact_id,
    quantization,
    model_publisher: publisher,
    artifact_publisher: "",
    sources: [],
  };
}

export function submissionToRow(
  row: PublicBenchmarkSubmission,
  meta: CatalogArtifactMeta | undefined,
  hw: HardwareIndex,
): BenchmarkRow {
  const unknown = isUnknownHardware(row.hardware_class, row.hardware_label);
  const hardwareKey = unknown
    ? "unknown-hardware"
    : hw.resolve(row.hardware_label || row.hardware_class);
  const hardwareLabel = unknown
    ? "Unknown Hardware"
    : row.hardware_label || hw.label(hardwareKey);
  const agentMetrics = parseAgentMetrics(row.agent_metrics);
  const agentId = parseAgentId(row.agent_id) ?? agentMetrics?.agent_id ?? null;
  return {
    key: `submission:${row.id}`,
    artifactId: row.artifact_id,
    meta: resolveSubmissionMeta(row, meta),
    hardwareKey,
    hardwareLabel,
    engine: row.engine,
    backend: row.backend,
    suite: row.suite,
    bundleVersion: row.bundle_version,
    scorerVersion: row.scorer_version?.trim() || null,
    reasoningMode: row.reasoning_mode,
    passRate: row.pass_rate,
    passed: row.passed,
    total: row.total,
    categoryScores: toCategoryScoresDisplay(parseCategoryScores(row.category_scores)),
    speed: row.speed_tps,
    speedMetric: row.speed_metric,
    speedRange: null,
    decodeTps: row.decode_tps ?? (row.speed_metric === "decode_tps" ? row.speed_tps : null),
    outputTps: row.output_tps ?? (row.speed_metric === "output_tps" ? row.speed_tps : null),
    peakMemBytes: row.peak_mem_bytes ?? null,
    peakGpuMemBytes: row.peak_gpu_mem_bytes ?? null,
    latencyP50Ms: row.latency_p50_ms ?? null,
    latencyP95Ms: row.latency_p95_ms ?? null,
    contextSize: row.context_size ?? agentMetrics?.context_tier ?? null,
    launchConfig: parseLaunchConfig(row.launch_config),
    agentId,
    agentMetrics,
    date: row.verified_at || row.created_at,
    submitter: row.submitter_login,
    submitterAvatarUrl: row.submitter_avatar_url,
    sampleCount: null,
    contributorCount: null,
  };
}

export function filterRows(rows: readonly BenchmarkRow[], filters: BenchmarkFilters): BenchmarkRow[] {
  const q = filters.query.trim().toLowerCase();
  return rows.filter((row) => {
    if (filters.reasoning !== "all" && row.reasoningMode !== filters.reasoning) return false;
    if (filters.tuning === "tuned" && !row.launchConfig?.tuning) return false;
    if (filters.tuning === "exact" && row.launchConfig?.tuning?.answer_class !== "exact") {
      return false;
    }
    if (filters.platform !== "all" && !hasModelPlatform(row.meta?.sources, filters.platform)) {
      return false;
    }
    if (filters.hardware !== "all" && row.hardwareKey !== filters.hardware) return false;
    if (filters.engine !== "all" && dimensionKey(row, "engine") !== filters.engine) return false;
    if (filters.quant !== "all" && dimensionKey(row, "quant") !== filters.quant) return false;
    if (filters.suite !== "all" && dimensionKey(row, "suite") !== filters.suite) return false;
    if (filters.agent !== "all" && (row.agentId ?? "").toLowerCase() !== filters.agent.toLowerCase()) {
      return false;
    }
    if (filters.contextTier !== "all") {
      const tier = row.agentMetrics?.context_tier ?? row.contextSize;
      if (String(tier ?? "") !== filters.contextTier) return false;
    }
    if (!q) return true;
    if (matchesArtifactSearch(q, row.artifactId, row.meta)) return true;
    return [
      row.hardwareLabel,
      row.hardwareKey,
      row.engine,
      row.backend,
      row.suite,
      row.submitter ?? "",
      row.agentId ?? "",
      row.agentMetrics?.scenario_id ?? "",
      row.agentMetrics?.protocol_mode ?? "",
    ].some((field) => field.toLowerCase().includes(q));
  });
}

function compareNullsLast(a: number | null, b: number | null, dir: SortDir): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const diff = a - b;
  if (Math.abs(diff) < 1e-9) return 0;
  return dir === "asc" ? diff : -diff;
}

function dateValue(iso: string): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

export function memoryFootprint(row: BenchmarkRow): number | null {
  if (row.peakMemBytes === null && row.peakGpuMemBytes === null) return null;
  return (row.peakMemBytes ?? 0) + (row.peakGpuMemBytes ?? 0);
}

function tuningGainValue(row: BenchmarkRow): number | null {
  const gain = row.launchConfig?.tuning?.gain_pct;
  return typeof gain === "number" && Number.isFinite(gain) ? gain : null;
}

function tuningPresenceRank(row: BenchmarkRow): number {
  return row.launchConfig?.tuning ? 0 : 1;
}

function sortValue(row: BenchmarkRow, key: SortKey): number | null {
  if (key === "pass_rate") return row.passRate;
  if (key === "speed") return row.speed;
  if (key === "tuning_gain") return tuningGainValue(row);
  if (key === "memory") return memoryFootprint(row);
  if (key === "latency") return row.latencyP50Ms;
  if (isOsOpsSortKey(key)) return osOpsPassRate(row.categoryScores, key);
  if (isAgentSortKey(key)) return agentSortMetricValue(row.agentMetrics, key);
  return dateValue(row.date);
}

export const ASCENDING_FIRST: ReadonlySet<SortKey> = new Set(["memory", "latency", "warm_ttft"]);

export function compareRows(sort: BenchmarkSort) {
  return (a: BenchmarkRow, b: BenchmarkRow): number =>
    compareNullsLast(sortValue(a, sort.key), sortValue(b, sort.key), sort.dir) ||
    (sort.key === "tuning_gain" ? tuningPresenceRank(a) - tuningPresenceRank(b) : 0) ||
    compareNullsLast(a.passRate, b.passRate, "desc") ||
    compareNullsLast(a.speed, b.speed, "desc") ||
    a.key.localeCompare(b.key);
}

export function sortRows(rows: readonly BenchmarkRow[], sort: BenchmarkSort): BenchmarkRow[] {
  return [...rows].sort(compareRows(sort));
}

export function modelLabel(row: BenchmarkRow): string {
  return row.meta?.title || row.artifactId;
}

export type OsBestPass = Record<
  OsOpsKey,
  { rate: number; label: string; hardware: string; hardwareKey?: string } | null
>;

export interface AgentBestMetrics {
  coldPrefill: { tps: number; label: string; hardware: string; hardwareKey?: string } | null;
  warmTtft: { ms: number; label: string; hardware: string; hardwareKey?: string } | null;
  longCtxDecode: { tps: number; label: string; hardware: string; hardwareKey?: string } | null;
  cacheHit: { rate: number; label: string; hardware: string; hardwareKey?: string } | null;
  toolValid: { rate: number; label: string; hardware: string; hardwareKey?: string } | null;
}

export interface BenchmarkTuningGainLeader {
  gainPct: number;
  baseTps: number | null;
  tunedTps: number | null;
  answerClass?: LaunchTuningAnswerClass;
  label: string;
  hardware: string;
  hardwareKey: string;
}

export interface BenchmarkSummary {
  officialCount: number | null;
  communityCount: number | null;
  communityGroupCount: number | null;
  totalRuns: number | null;
  modelCount: number;
  hardwareCount: number;
  bestPass: { rate: number; label: string; hardware: string; hardwareKey?: string } | null;
  bestOsPass: OsBestPass;
  bestAgentMetrics: AgentBestMetrics;
  bestSpeed: { tps: number; label: string; hardware: string; hardwareKey?: string } | null;
  engineCount: number;
  quantCount: number;
  lowestMemory: {
    bytes: number;
    ram: number | null;
    vram: number | null;
    label: string;
    hardware: string;
    hardwareKey?: string;
  } | null;
  bestLatency: { ms: number; label: string; hardware: string; hardwareKey?: string } | null;
  tunedCount: number;
  exactTunedCount: number;
  bestTunedGain: BenchmarkTuningGainLeader | null;
}

export interface SummarizeOptions {
  communityKind?: "submissions" | "aggregates";
}

function countRuns(rows: readonly BenchmarkRow[]): number {
  let total = 0;
  for (const row of rows) {
    total += row.sampleCount ?? 1;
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
    if (footprint !== null && footprint > 0 && (!lowestMemory || footprint < lowestMemory.bytes)) {
      lowestMemory = {
        bytes: footprint,
        ram: row.peakMemBytes,
        vram: row.peakGpuMemBytes,
        label,
        hardware: row.hardwareLabel,
        hardwareKey: row.hardwareKey,
      };
    }
    if (row.latencyP50Ms !== null && (!bestLatency || row.latencyP50Ms < bestLatency.ms)) {
      bestLatency = {
        ms: row.latencyP50Ms,
        label,
        hardware: row.hardwareLabel,
        hardwareKey: row.hardwareKey,
      };
    }
    if (row.passRate !== null && (!bestPass || row.passRate > bestPass.rate)) {
      bestPass = {
        rate: row.passRate,
        label,
        hardware: row.hardwareLabel,
        hardwareKey: row.hardwareKey,
      };
    }
    for (const osKey of OS_OPS_KEYS) {
      const rate = osOpsPassRate(row.categoryScores, osKey);
      if (rate !== null && (!bestOsPass[osKey] || rate > bestOsPass[osKey].rate)) {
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
        am.cold_prefill_tps !== null &&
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
        am.warm_ttft_p50_ms !== null &&
        (!bestAgentMetrics.warmTtft || am.warm_ttft_p50_ms < bestAgentMetrics.warmTtft.ms)
      ) {
        bestAgentMetrics.warmTtft = {
          ms: am.warm_ttft_p50_ms,
          label,
          hardware: row.hardwareLabel,
          hardwareKey: row.hardwareKey,
        };
      }
      const decodeTps = am.decode_tps_median ?? row.decodeTps ?? row.speed;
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
        am.cache_hit_rate !== null &&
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
        am.valid_tool_call_rate !== null &&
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
    if (row.speed !== null && (!bestSpeed || row.speed > bestSpeed.tps)) {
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
          baseTps: tuning.base_tps ?? null,
          tunedTps: tuning.tuned_tps ?? row.speed ?? null,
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

export interface HardwareOption {
  key: string;
  label: string;
  count: number;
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

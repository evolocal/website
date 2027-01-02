import {
  AGENT_INTERACTION_SUITE,
  parseAgentId,
  parseAgentMetrics,
} from "@/modules/community/agent-interaction";
import { parseHardwareSpec } from "@/modules/community/benchmark-hardware-taxonomy";
import { isUnknownHardware } from "@/modules/community/benchmark-hardware";
import type {
  BenchmarkRow,
  HardwareIndex,
  SubmittedModelIdentity,
} from "@/modules/community/benchmark-types";
import type {
  PublicBenchmarkSubmission,
  PublicCommunityAggregate,
} from "@/modules/community/contracts";
import { parseLaunchConfig } from "@/modules/community/launch-config";
import type {
  CatalogArtifactMeta,
  OfficialBenchmarkEntry,
} from "@/modules/community/official-catalog";
import {
  parseCategoryScores,
  parseMedianCategoryPassRates,
  toCategoryScoresDisplay,
} from "@/modules/community/os-ops";

function valueOrNull<T>(value: T | null | undefined): T | null {
  return value ?? null;
}

function validPositiveContextSize(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function isValidSpeedNumber(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function officialToRow(
  row: OfficialBenchmarkEntry,
  hw: HardwareIndex,
  catalogMeta?: CatalogArtifactMeta,
): BenchmarkRow {
  const hardwareKey = hw.resolve(row.hardware_label);
  const agentMetrics = parseAgentMetrics(row.agent_metrics);
  const agentId = parseAgentId(row.agent_id) ?? agentMetrics?.agent_id ?? null;
  const downloadBytes = row.download_bytes ?? catalogMeta?.download_bytes;
  const estimatedMemBytes = row.estimated_mem_bytes ?? catalogMeta?.estimated_mem_bytes;
  return {
    key: `official:${row.id}`,
    artifactId: row.artifact_id,
    meta: {
      title: row.model_title,
      quantization: row.quantization,
      model_publisher: row.model_publisher,
      artifact_publisher: row.artifact_publisher,
      ...(row.base_model || catalogMeta?.base_model
        ? { base_model: row.base_model || catalogMeta?.base_model }
        : {}),
      ...(downloadBytes ? { download_bytes: downloadBytes } : {}),
      ...(estimatedMemBytes ? { estimated_mem_bytes: estimatedMemBytes } : {}),
      sources: row.sources ?? [],
    },
    hardwareKey,
    hardwareLabel: row.hardware_label || hw.label(hardwareKey),
    hardwareSpec: parseHardwareSpec(row.hardware_spec),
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
    contextSize: validPositiveContextSize(row.context_size) ?? agentMetrics?.context_tier ?? null,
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
  const launchConfig = parseLaunchConfig(row.recommended_launch_config);
  const validatedContextSize = validPositiveContextSize(launchConfig?.context_size);
  const contextTier =
    agentMetrics?.context_tier ??
    (validPositiveContextSize(row.context_tier) ??
      (row.suite === AGENT_INTERACTION_SUITE ? validatedContextSize : null));
  const scenarioId =
    row.scenario_id?.trim() || agentMetrics?.scenario_id?.trim() || null;
  const speedRange =
    Number.isFinite(row.sample_count) &&
    row.sample_count > 1 &&
    isValidSpeedNumber(row.p25_tps) &&
    isValidSpeedNumber(row.p75_tps)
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
      ...(scenarioId ? [scenarioId] : []),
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
    peakMemBytes: valueOrNull(row.median_peak_mem_bytes),
    peakGpuMemBytes: valueOrNull(row.median_peak_gpu_mem_bytes),
    latencyP50Ms: valueOrNull(row.median_latency_p50_ms),
    latencyP95Ms: null,
    contextSize: validatedContextSize ?? agentMetrics?.context_tier ?? null,
    launchConfig,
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
    hardwareSpec: parseHardwareSpec(row.hardware_spec),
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
    peakMemBytes: valueOrNull(row.peak_mem_bytes),
    peakGpuMemBytes: valueOrNull(row.peak_gpu_mem_bytes),
    latencyP50Ms: valueOrNull(row.latency_p50_ms),
    latencyP95Ms: valueOrNull(row.latency_p95_ms),
    contextSize: validPositiveContextSize(row.context_size) ?? agentMetrics?.context_tier ?? null,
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

export function resolveSubmissionDisplayTitle(
  row: SubmittedModelIdentity,
  catalogMeta?: CatalogArtifactMeta,
): { title: string; quantization: string | null; secondaryArtifactId: string | null } {
  const meta = resolveSubmissionMeta(row, catalogMeta);
  const title = meta?.title?.trim() || row.artifact_id;
  const quantization = meta?.quantization?.trim() || null;
  const secondaryArtifactId = title !== row.artifact_id ? row.artifact_id : null;
  return { title, quantization, secondaryArtifactId };
}

export function modelLabel(row: BenchmarkRow): string {
  return row.meta?.title || row.artifactId;
}

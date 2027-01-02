import {
  parseAgentId,
  parseAgentMetrics,
  type AgentMetricsRecord,
} from "@/modules/community/agent-interaction";
import {
  parseHardwareSpec,
  type HardwareSpec,
} from "@/modules/community/benchmark-hardware-taxonomy";
import {
  extractModelSources,
  type ModelHostLink,
} from "@/modules/community/catalog-sources";
import {
  parseLaunchConfig,
  type LaunchConfigRecord,
} from "@/modules/community/launch-config";
import {
  matchBlockedModelAdvisory,
  parseModelSecurityPolicy,
  type ModelSecurityPolicy,
  type SecurityAdvisory,
} from "@/modules/community/model-security";
import { parseCategoryScores, type CategoryScoresRecord } from "@/modules/community/os-ops";
import { isDisallowedAgentInteractionRecord, SVG_SUITE } from "@/modules/community/suites";

export interface OfficialCatalogData {
  benchmarks: OfficialBenchmarkEntry[];
  artifactMeta: Record<string, CatalogArtifactMeta>;
  sha256?: string | null;
  securityPolicy: ModelSecurityPolicy | null;
}

export interface ArtifactFootprintMetadata {
  download_bytes?: number;
  estimated_mem_bytes?: number;
}

export interface CatalogArtifactMeta extends ArtifactFootprintMetadata {
  title: string;
  quantization: string;
  model_publisher: string;
  artifact_publisher: string;
  base_model?: string;
  sources: ModelHostLink[];
  securityAdvisory?: SecurityAdvisory;
}

interface OfficialBenchmarkSpeed {
  speed_tps: number | null;
  pass_rate: number | null;
}

interface OfficialBenchmarkThroughput {
  decode_tps: number | null;
  output_tps: number | null;
  context_size: number | null;
}

interface OfficialBenchmarkCounts {
  passed: number | null;
  total: number | null;
}

interface OfficialBenchmarkMemory {
  peak_mem_bytes: number | null;
  peak_gpu_mem_bytes: number | null;
}

interface OfficialBenchmarkLatency {
  latency_p50_ms: number | null;
  latency_p95_ms: number | null;
}

interface OfficialBenchmarkOptionalMetadata {
  base_model?: string;
  category_scores?: CategoryScoresRecord | null;
  launch_config?: LaunchConfigRecord | null;
}

interface OfficialBenchmarkAgentExtras {
  agent_id?: string | null;
  agent_metrics?: AgentMetricsRecord | null;
  hardware_spec?: HardwareSpec | null;
}

export interface OfficialBenchmarkEntry
  extends OfficialBenchmarkSpeed,
    OfficialBenchmarkThroughput,
    OfficialBenchmarkCounts,
    OfficialBenchmarkMemory,
    OfficialBenchmarkLatency,
    OfficialBenchmarkOptionalMetadata,
    OfficialBenchmarkAgentExtras,
    ArtifactFootprintMetadata {
  id: string;
  artifact_id: string;
  model_title: string;
  quantization: string;
  model_publisher: string;
  artifact_publisher: string;
  sources: ModelHostLink[];
  hardware_label: string;
  engine: string;
  backend: string;
  suite: string;
  bundle_version: string;
  scorer_version: string;
  reasoning_mode: "off" | "on";
  speed_metric: "decode_tps" | "output_tps";
  measured_at: string;
}

function asNumberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asNonNegativeOrNull(value: unknown): number | null {
  const num = asNumberOrNull(value);
  return num !== null && num >= 0 ? num : null;
}

function asNonNegativeIntOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

function asPositiveIntOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : null;
}

function asUnitIntervalOrNull(value: unknown): number | null {
  const num = asNumberOrNull(value);
  return num !== null && num >= 0 && num <= 1 ? num : null;
}

function asNonEmptyString(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function isCatalogRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function asCatalogRecord(value: unknown): Record<string, unknown> | null {
  return isCatalogRecord(value) ? value : null;
}

function asPositiveBytesOrNull(value: unknown): number | null {
  const num = asNonNegativeOrNull(value);
  return num !== null && num > 0 ? num : null;
}

function minProfileEstimatedMemBytes(profiles: unknown): number | null {
  if (!Array.isArray(profiles)) return null;
  let best: number | null = null;
  for (const rawProf of profiles) {
    const prof = asCatalogRecord(rawProf);
    if (!prof) continue;
    const est = asPositiveBytesOrNull(prof.estimated_mem_bytes);
    if (est !== null && (best === null || est < best)) {
      best = est;
    }
  }
  return best;
}

function indexArtifacts(
  catalogObj: unknown,
  securityPolicy: ModelSecurityPolicy | null = null,
): Map<string, CatalogArtifactMeta> {
  const meta = new Map<string, CatalogArtifactMeta>();
  const catalog = asCatalogRecord(catalogObj);
  if (!catalog || !Array.isArray(catalog.models)) return meta;
  for (const rawModel of catalog.models) {
    const model = asCatalogRecord(rawModel);
    if (!model) continue;
    const title = asNonEmptyString(model.title);
    const modelPublisher = asNonEmptyString(model.publisher);
    const baseModel = asNonEmptyString(model.base_model);
    if (!Array.isArray(model.artifacts)) continue;
    for (const rawArt of model.artifacts) {
      const art = asCatalogRecord(rawArt);
      if (!art) continue;
      const id = asNonEmptyString(art.id);
      if (!id) continue;
      const artifactPublisher = asNonEmptyString(art.publisher);
      const sources = extractModelSources(art.sources);
      const artifactSha256 = asNonEmptyString(art.sha256) || undefined;
      const downloadBytes = asPositiveBytesOrNull(art.download_bytes);
      const estimatedMemBytes =
        asPositiveBytesOrNull(art.estimated_mem_bytes) ??
        minProfileEstimatedMemBytes(art.profiles);
      const securityAdvisory = matchBlockedModelAdvisory(securityPolicy, {
        artifactId: id,
        modelName: title || id,
        modelPublisher,
        artifactPublisher,
        sources,
        artifactSha256,
      });
      meta.set(id, {
        title: title || id,
        quantization: asNonEmptyString(art.quantization),
        model_publisher: modelPublisher,
        artifact_publisher: artifactPublisher,
        ...(baseModel ? { base_model: baseModel } : {}),
        ...(downloadBytes !== null ? { download_bytes: downloadBytes } : {}),
        ...(estimatedMemBytes !== null ? { estimated_mem_bytes: estimatedMemBytes } : {}),
        sources,
        ...(securityAdvisory ? { securityAdvisory } : {}),
      });
    }
  }
  return meta;
}

export function parseOfficialCatalogMeta(raw: unknown): Record<string, CatalogArtifactMeta> {
  const doc = asCatalogRecord(raw);
  if (!doc) return {};
  const securityPolicy = parseModelSecurityPolicy(doc.security);
  return Object.fromEntries(indexArtifacts(doc.catalog, securityPolicy));
}

function parseCatalogBundleWithPolicy(
  doc: Record<string, unknown>,
  artifactMeta: Map<string, CatalogArtifactMeta>,
  securityPolicy: ModelSecurityPolicy | null,
): OfficialBenchmarkEntry[] {
  const evidence = asCatalogRecord(doc.evidence);
  if (!evidence) return [];

  const rows: OfficialBenchmarkEntry[] = [];
  for (const [artifactId, rawList] of Object.entries(evidence)) {
    if (!artifactId.trim() || !Array.isArray(rawList)) continue;
    const info = artifactMeta.get(artifactId) ?? {
      title: artifactId,
      quantization: "",
      model_publisher: "",
      artifact_publisher: "",
      sources: [],
    };
    const blockedAdvisory =
      info.securityAdvisory ??
      matchBlockedModelAdvisory(securityPolicy, {
        artifactId,
        modelName: info.title,
        modelPublisher: info.model_publisher,
        artifactPublisher: info.artifact_publisher,
        sources: info.sources,
      });
    if (blockedAdvisory) continue;
    rawList.forEach((rawItem, idx) => {
      const item = asCatalogRecord(rawItem);
      if (!item) return;
      const rawEngine = asNonEmptyString(item.engine);
      const rawSuite = asNonEmptyString(item.suite);
      const speedMetric = item.speed_metric === "output_tps" ? "output_tps" : "decode_tps";
      const speedTps = asNonNegativeOrNull(item.speed_tps);
      const decodeTps =
        asNonNegativeOrNull(item.decode_tps) ?? (speedMetric === "decode_tps" ? speedTps : null);
      const outputTps =
        asNonNegativeOrNull(item.output_tps) ?? (speedMetric === "output_tps" ? speedTps : null);
      const rawPassed = asNonNegativeIntOrNull(item.passed);
      const rawTotal = asNonNegativeIntOrNull(item.total);
      const invalidPassCounts = rawPassed !== null && rawTotal !== null && rawPassed > rawTotal;
      const passed = invalidPassCounts ? null : rawPassed;
      const total = invalidPassCounts ? null : rawTotal;
      const passRate =
        asUnitIntervalOrNull(item.pass_rate) ??
        (passed !== null && total !== null && total > 0 ? passed / total : null);
      const agentMetrics = parseAgentMetrics(item.agent_metrics);
      const hasRealEngine = rawEngine.length > 0 && rawEngine.toLowerCase() !== "unknown";
      const hasCoreMetric =
        speedTps !== null ||
        decodeTps !== null ||
        outputTps !== null ||
        passRate !== null ||
        agentMetrics !== null;
      if (!hasRealEngine || (!rawSuite && !hasCoreMetric)) return;

      const backends = Array.isArray(item.backends)
        ? item.backends.filter((b): b is string => typeof b === "string" && b.trim().length > 0)
        : [];
      const backend = backends.join(", ") || "unknown";
      const engine = rawEngine;
      const suite = rawSuite || "zh-core";
      const bundleVersion = asNonEmptyString(item.bundle_version, "3.1.0");
      const scorerVersion = asNonEmptyString(item.scorer_version, "phase2.v3");
      const reasoningMode = item.reasoning_mode === "on" ? "on" : "off";
      const rawAgentMetrics = asCatalogRecord(item.agent_metrics);
      const rawScenarioId =
        agentMetrics?.scenario_id ??
        (rawAgentMetrics && typeof rawAgentMetrics.scenario_id === "string"
          ? rawAgentMetrics.scenario_id
          : null);
      if (
        isDisallowedAgentInteractionRecord({
          suite,
          bundleVersion,
          scenarioId: rawScenarioId,
          completionStatus: agentMetrics?.completion_status ?? null,
          passed,
          total,
          passRate,
        })
      ) {
        return;
      }
      const agentId = parseAgentId(item.agent_id) ?? agentMetrics?.agent_id ?? null;

      rows.push({
        id: `${artifactId}|${idx}|${suite}|${engine}|${backend}|${reasoningMode}${agentId ? `|${agentId}` : ""}`,
        artifact_id: artifactId,
        model_title: info.title,
        quantization: info.quantization,
        model_publisher: info.model_publisher,
        artifact_publisher: info.artifact_publisher,
        ...(info.base_model ? { base_model: info.base_model } : {}),
        ...(info.download_bytes ? { download_bytes: info.download_bytes } : {}),
        ...(info.estimated_mem_bytes ? { estimated_mem_bytes: info.estimated_mem_bytes } : {}),
        sources: info.sources,
        hardware_label: asNonEmptyString(item.hardware_label, "Unknown Hardware"),
        engine,
        backend,
        suite,
        bundle_version: bundleVersion,
        scorer_version: scorerVersion,
        reasoning_mode: reasoningMode,
        speed_metric: speedMetric,
        speed_tps: speedTps,
        passed,
        total,
        pass_rate: passRate,
        peak_mem_bytes: asNonNegativeOrNull(item.peak_mem_bytes),
        peak_gpu_mem_bytes: asNonNegativeOrNull(item.peak_gpu_mem_bytes),
        decode_tps: decodeTps,
        output_tps: outputTps,
        latency_p50_ms: asNonNegativeOrNull(item.latency_p50_ms),
        latency_p95_ms: asNonNegativeOrNull(item.latency_p95_ms),
        context_size: asPositiveIntOrNull(item.context_size) ?? agentMetrics?.context_tier ?? null,
        measured_at: asNonEmptyString(item.measured_at),
        category_scores: parseCategoryScores(item.category_scores),
        launch_config: parseLaunchConfig(item.launch_config),
        agent_id: agentId,
        agent_metrics: agentMetrics,
        hardware_spec: parseHardwareSpec(item.hardware_spec),
      });
    });
  }

  return rows.sort((a, b) => {
    const rateDiff = (b.pass_rate ?? -1) - (a.pass_rate ?? -1);
    if (Math.abs(rateDiff) > 1e-9) return rateDiff;
    const speedDiff = (b.speed_tps ?? -1) - (a.speed_tps ?? -1);
    if (Math.abs(speedDiff) > 1e-9) return speedDiff;
    return a.artifact_id.localeCompare(b.artifact_id);
  });
}

export function parseOfficialCatalogBundle(raw: unknown): OfficialBenchmarkEntry[] {
  const doc = asCatalogRecord(raw);
  if (!doc) return [];
  const securityPolicy = parseModelSecurityPolicy(doc.security);
  const artifactMeta = indexArtifacts(doc.catalog, securityPolicy);
  return parseCatalogBundleWithPolicy(doc, artifactMeta, securityPolicy);
}

export function parseOfficialCatalogData(data: unknown): OfficialCatalogData {
  const doc = asCatalogRecord(data);
  if (!doc) {
    return { benchmarks: [], artifactMeta: {}, securityPolicy: null };
  }
  const securityPolicy = parseModelSecurityPolicy(doc.security);
  const indexed = indexArtifacts(doc.catalog, securityPolicy);
  return {
    benchmarks: parseCatalogBundleWithPolicy(doc, indexed, securityPolicy).filter(
      (row) => row.suite !== SVG_SUITE,
    ),
    artifactMeta: Object.fromEntries(indexed),
    securityPolicy,
  };
}

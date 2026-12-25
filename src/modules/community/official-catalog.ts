import {
  parseAgentId,
  parseAgentMetrics,
  type AgentMetricsRecord,
} from "@/modules/community/agent-interaction";
import {
  extractModelSources,
  type ModelHostLink,
} from "@/modules/community/catalog-sources";
import {
  parseLaunchConfig,
  type LaunchConfigRecord,
} from "@/modules/community/launch-config";
import { parseCategoryScores, type CategoryScoresRecord } from "@/modules/community/os-ops";
import { sha256HexSync } from "@/modules/community/sha256";
import { SVG_SUITE } from "@/modules/community/suites";

export {
  buildModelHomepageUrl,
  hasModelPlatform,
  matchesArtifactSearch,
  resolveArtifactAuthors,
  type ArtifactAuthorDisplay,
  type ModelHostLink,
  type ModelHostPlatform,
} from "@/modules/community/catalog-sources";

export const DEFAULT_CATALOG_BUNDLE_URL =
  "https://updates.evolocal.ai/catalog/v1/catalog.bundle.json";
export const DEFAULT_CATALOG_META_URL =
  "https://updates.evolocal.ai/catalog/v1/catalog-meta.json";

const SHA256_HEX = /^[0-9a-f]{64}$/i;

export interface OfficialCatalogData {
  benchmarks: OfficialBenchmarkEntry[];
  artifactMeta: Record<string, CatalogArtifactMeta>;
  sha256?: string | null;
}

export interface CatalogArtifactMeta {
  title: string;
  quantization: string;
  model_publisher: string;
  artifact_publisher: string;
  base_model?: string;
  sources: ModelHostLink[];
}

export interface OfficialBenchmarkEntry {
  id: string;
  artifact_id: string;
  model_title: string;
  quantization: string;
  model_publisher: string;
  artifact_publisher: string;
  base_model?: string;
  sources: ModelHostLink[];
  hardware_label: string;
  engine: string;
  backend: string;
  suite: string;
  bundle_version: string;
  scorer_version: string;
  reasoning_mode: "off" | "on";
  speed_metric: "decode_tps" | "output_tps";
  speed_tps: number | null;
  passed: number | null;
  total: number | null;
  pass_rate: number | null;
  peak_mem_bytes: number | null;
  peak_gpu_mem_bytes: number | null;
  decode_tps: number | null;
  output_tps: number | null;
  latency_p50_ms: number | null;
  latency_p95_ms: number | null;
  context_size: number | null;
  measured_at: string;
  category_scores?: CategoryScoresRecord | null;
  launch_config?: LaunchConfigRecord | null;
  agent_id?: string | null;
  agent_metrics?: AgentMetricsRecord | null;
}

interface RawArtifact {
  id?: unknown;
  quantization?: unknown;
  publisher?: unknown;
  sources?: unknown;
}

interface RawModel {
  title?: unknown;
  publisher?: unknown;
  base_model?: unknown;
  artifacts?: unknown;
}

interface RawEvidenceEntry {
  engine?: unknown;
  backends?: unknown;
  suite?: unknown;
  bundle_version?: unknown;
  scorer_version?: unknown;
  reasoning_mode?: unknown;
  speed_metric?: unknown;
  speed_tps?: unknown;
  passed?: unknown;
  total?: unknown;
  pass_rate?: unknown;
  peak_mem_bytes?: unknown;
  peak_gpu_mem_bytes?: unknown;
  decode_tps?: unknown;
  output_tps?: unknown;
  latency_p50_ms?: unknown;
  latency_p95_ms?: unknown;
  context_size?: unknown;
  hardware_label?: unknown;
  measured_at?: unknown;
  category_scores?: unknown;
  launch_config?: unknown;
  agent_id?: unknown;
  agent_metrics?: unknown;
}

function asNumberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asNonNegativeOrNull(value: unknown): number | null {
  const num = asNumberOrNull(value);
  return num !== null && num >= 0 ? num : null;
}

function asNonEmptyString(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function indexArtifacts(catalogObj: unknown): Map<string, CatalogArtifactMeta> {
  const meta = new Map<string, CatalogArtifactMeta>();
  const catalog = asRecord(catalogObj);
  if (!catalog || !Array.isArray(catalog.models)) return meta;
  for (const rawModel of catalog.models) {
    const model = asRecord(rawModel) as RawModel | null;
    if (!model) continue;
    const title = asNonEmptyString(model.title);
    const modelPublisher = asNonEmptyString(model.publisher);
    const baseModel = asNonEmptyString(model.base_model);
    if (!Array.isArray(model.artifacts)) continue;
    for (const rawArt of model.artifacts) {
      const art = asRecord(rawArt) as RawArtifact | null;
      if (!art) continue;
      const id = asNonEmptyString(art.id);
      if (!id) continue;
      meta.set(id, {
        title: title || id,
        quantization: asNonEmptyString(art.quantization),
        model_publisher: modelPublisher,
        artifact_publisher: asNonEmptyString(art.publisher),
        ...(baseModel ? { base_model: baseModel } : {}),
        sources: extractModelSources(art.sources),
      });
    }
  }
  return meta;
}

export function parseOfficialCatalogMeta(raw: unknown): Record<string, CatalogArtifactMeta> {
  const doc = asRecord(raw);
  if (!doc) return {};
  return Object.fromEntries(indexArtifacts(doc.catalog));
}

export function parseOfficialCatalogBundle(raw: unknown): OfficialBenchmarkEntry[] {
  const doc = asRecord(raw);
  if (!doc) return [];
  const artifactMeta = indexArtifacts(doc.catalog);
  const evidence = asRecord(doc.evidence);
  if (!evidence) return [];

  const rows: OfficialBenchmarkEntry[] = [];
  for (const [artifactId, rawList] of Object.entries(evidence)) {
    if (!Array.isArray(rawList)) continue;
    const info = artifactMeta.get(artifactId) ?? {
      title: artifactId,
      quantization: "",
      model_publisher: "",
      artifact_publisher: "",
      sources: [],
    };
    rawList.forEach((rawItem, idx) => {
      const item = asRecord(rawItem) as RawEvidenceEntry | null;
      if (!item) return;
      const backends = Array.isArray(item.backends)
        ? item.backends.filter((b): b is string => typeof b === "string" && b.trim().length > 0)
        : [];
      const backend = backends.join(", ") || "unknown";
      const engine = asNonEmptyString(item.engine, "unknown");
      const suite = asNonEmptyString(item.suite, "zh-core");
      const bundleVersion = asNonEmptyString(item.bundle_version, "3.1.0");
      const scorerVersion = asNonEmptyString(item.scorer_version, "phase2.v3");
      const reasoningMode = item.reasoning_mode === "on" ? "on" : "off";
      const speedMetric = item.speed_metric === "output_tps" ? "output_tps" : "decode_tps";
      const speedTps = asNumberOrNull(item.speed_tps);
      const passed = asNumberOrNull(item.passed);
      const total = asNumberOrNull(item.total);
      const passRate =
        asNumberOrNull(item.pass_rate) ??
        (passed !== null && total !== null && total > 0 ? passed / total : null);
      const agentMetrics = parseAgentMetrics(item.agent_metrics);
      const agentId = parseAgentId(item.agent_id) ?? agentMetrics?.agent_id ?? null;

      rows.push({
        id: `${artifactId}|${idx}|${suite}|${engine}|${backend}|${reasoningMode}${agentId ? `|${agentId}` : ""}`,
        artifact_id: artifactId,
        model_title: info.title,
        quantization: info.quantization,
        model_publisher: info.model_publisher,
        artifact_publisher: info.artifact_publisher,
        ...(info.base_model ? { base_model: info.base_model } : {}),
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
        decode_tps:
          asNonNegativeOrNull(item.decode_tps) ?? (speedMetric === "decode_tps" ? speedTps : null),
        output_tps:
          asNonNegativeOrNull(item.output_tps) ?? (speedMetric === "output_tps" ? speedTps : null),
        latency_p50_ms: asNonNegativeOrNull(item.latency_p50_ms),
        latency_p95_ms: asNonNegativeOrNull(item.latency_p95_ms),
        context_size: asNonNegativeOrNull(item.context_size) ?? agentMetrics?.context_tier ?? null,
        measured_at: asNonEmptyString(item.measured_at),
        category_scores: parseCategoryScores(item.category_scores),
        launch_config: parseLaunchConfig(item.launch_config),
        agent_id: agentId,
        agent_metrics: agentMetrics,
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

export function resolveCatalogMetaUrl(
  bundleUrl = process.env.INFERYARD_CATALOG_BUNDLE_URL ?? DEFAULT_CATALOG_BUNDLE_URL,
  explicitMetaUrl = process.env.INFERYARD_CATALOG_META_URL,
): string | null {
  const explicit = explicitMetaUrl?.trim();
  if (explicit) {
    return explicit === "off" || explicit === "disabled" ? null : explicit;
  }
  const normalized = bundleUrl.trim();
  if (!normalized || normalized === "off" || normalized === "disabled") {
    return null;
  }
  if (normalized.endsWith("/catalog.bundle.json")) {
    return `${normalized.slice(0, -"/catalog.bundle.json".length)}/catalog-meta.json`;
  }
  return DEFAULT_CATALOG_META_URL;
}

export async function fetchOfficialCatalogSha256(options?: {
  metaUrl?: string | null;
  fetchImpl?: typeof fetch;
  browser?: boolean;
}): Promise<string | null> {
  const defaultMetaUrl = options?.browser
    ? resolveCatalogMetaUrl(
        process.env.NEXT_PUBLIC_INFERYARD_CATALOG_BUNDLE_URL ?? DEFAULT_CATALOG_BUNDLE_URL,
        process.env.NEXT_PUBLIC_INFERYARD_CATALOG_META_URL,
      )
    : resolveCatalogMetaUrl();
  const url = options && "metaUrl" in options ? options.metaUrl : defaultMetaUrl;
  if (!url) return null;
  const fetchFn = options?.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    // Browser calls omit custom headers so R2 serves them as CORS simple requests without OPTIONS preflight.
    const init: RequestInit = options?.browser
      ? {
          mode: "cors",
          credentials: "omit",
          signal: controller.signal,
        }
      : {
          headers: {
            Accept: "application/json",
            "User-Agent": "InferYard-Website/1",
          },
          cache: "no-store",
          signal: controller.signal,
        };
    const res = await fetchFn(url, init);
    if (!res.ok) return null;
    const data = (await res.json()) as { sha256?: unknown };
    return typeof data.sha256 === "string" && SHA256_HEX.test(data.sha256)
      ? data.sha256.toLowerCase()
      : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function parseOfficialCatalogData(data: unknown): OfficialCatalogData {
  return {
    benchmarks: parseOfficialCatalogBundle(data).filter((row) => row.suite !== SVG_SUITE),
    artifactMeta: parseOfficialCatalogMeta(data),
  };
}

export async function fetchOfficialCatalogData(options?: {
  bundleUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<OfficialCatalogData> {
  const url = (
    options?.bundleUrl ??
    process.env.INFERYARD_CATALOG_BUNDLE_URL ??
    DEFAULT_CATALOG_BUNDLE_URL
  ).trim();
  if (!url || url === "off" || url === "disabled") {
    return { benchmarks: [], artifactMeta: {}, sha256: null };
  }
  const fetchFn = options?.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetchFn(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": "InferYard-Website/1",
      },
      signal: controller.signal,
      next: { revalidate: 300 },
    });
    if (!res.ok) return { benchmarks: [], artifactMeta: {}, sha256: null };
    const rawBytes = new Uint8Array(await res.arrayBuffer());
    const parsed = JSON.parse(new TextDecoder().decode(rawBytes)) as unknown;
    const sha256 = sha256HexSync(rawBytes);
    return { ...parseOfficialCatalogData(parsed), sha256 };
  } catch {
    return { benchmarks: [], artifactMeta: {}, sha256: null };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchOfficialCatalogBrowser(options?: {
  bundleUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<OfficialCatalogData | null> {
  const url = (
    options?.bundleUrl ??
    process.env.NEXT_PUBLIC_INFERYARD_CATALOG_BUNDLE_URL ??
    DEFAULT_CATALOG_BUNDLE_URL
  ).trim();
  if (!url || url === "off" || url === "disabled") {
    return null;
  }
  const fetchFn = options?.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    // Keep as a CORS simple request (no custom headers) to avoid OPTIONS preflight against R2.
    const res = await fetchFn(url, {
      mode: "cors",
      credentials: "omit",
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const { benchmarks, artifactMeta } = parseOfficialCatalogData(await res.json());
    if (benchmarks.length === 0 && Object.keys(artifactMeta).length === 0) {
      return null;
    }
    return { benchmarks, artifactMeta };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchOfficialCatalogIfChanged(options?: {
  knownSha256?: string | null;
  hasInitialData?: boolean;
  bundleUrl?: string;
  metaUrl?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<OfficialCatalogData | null> {
  const bundleUrl = (
    options?.bundleUrl ??
    process.env.NEXT_PUBLIC_INFERYARD_CATALOG_BUNDLE_URL ??
    DEFAULT_CATALOG_BUNDLE_URL
  ).trim();
  if (!bundleUrl || bundleUrl === "off" || bundleUrl === "disabled") {
    return null;
  }

  const knownSha = options?.knownSha256?.trim().toLowerCase() ?? "";
  if (options?.hasInitialData && SHA256_HEX.test(knownSha)) {
    const metaUrl =
      options && "metaUrl" in options
        ? options.metaUrl
        : resolveCatalogMetaUrl(bundleUrl, process.env.NEXT_PUBLIC_INFERYARD_CATALOG_META_URL);
    const remoteSha = await fetchOfficialCatalogSha256({
      metaUrl,
      fetchImpl: options?.fetchImpl,
      browser: true,
    });
    if (!remoteSha || remoteSha === knownSha) {
      return null;
    }
  }

  return fetchOfficialCatalogBrowser({
    bundleUrl,
    fetchImpl: options?.fetchImpl,
  });
}

export async function fetchOfficialBenchmarks(): Promise<OfficialBenchmarkEntry[]> {
  const { benchmarks } = await fetchOfficialCatalogData();
  return benchmarks;
}

import {
  AGENT_ID_RE,
  AGENT_INTERACTION_SUITE,
  parseStrictAgentMetrics,
  type AgentCompletionStatus,
  type AgentDecodeCurvePoint,
  type AgentMetrics,
  type AgentPrefillSource,
  type AgentProtocolMode,
} from "../_shared/contracts/agent-metrics.ts";
import {
  MAX_LAUNCH_CHANGED_ARGS,
  MAX_LAUNCH_CHANGED_ENV,
  MAX_LAUNCH_CHANGED_REQ_PARAMS,
  MAX_LAUNCH_COMMAND_TOKENS,
  MAX_LAUNCH_ENV_ENTRIES,
  MAX_LAUNCH_ENV_VAL_LEN,
  MAX_LAUNCH_REQ_PARAM_VAL_LEN,
  MAX_LAUNCH_REQUEST_PARAMS,
  MAX_LAUNCH_STARTUP_ARGS,
  MAX_LAUNCH_TOKEN_LEN,
  parseLaunchConfig,
  type LaunchConfig,
  type LaunchTuning,
  type LaunchTuningAnswerClass,
  type LaunchTuningMode,
  type LaunchTuningSource,
} from "./launch-config.ts";
import {
  parseStrictHardwareSpec,
  type ValidHardwareSpec,
} from "./hardware-spec.ts";
import { hasSecurityOverrideFlag } from "../_shared/contracts/model-security.ts";
import {
  BACKEND_RE,
  CATEGORY_SCORE_KEY_RE,
  COMMUNITY_SUBMISSION_SCHEMA_VERSION,
  ENGINE_RE,
  HARDWARE_CLASS_RE,
  isConsistentSpeed,
  isEligibleAgentInteractionOutcome,
  isRetiredAgentScenarioId,
  isSupportedSuiteBundleVersion,
  MAX_CATEGORY_SCORES,
  MAX_CATEGORY_TOTAL,
  MAX_SVG_OUTPUTS,
  normalizeBackendInput,
  PASS_RATE_TOLERANCE,
  SHA256_RE,
  SUPPORTED_SCORER_VERSION_SET,
  SVG_CASE_ID_RE,
  SVG_SUITE,
} from "../_shared/contracts/submission-rules.ts";
import { isAcceptableSvg, MAX_SVG_BYTES } from "./svg.ts";

export {
  AGENT_ID_RE,
  AGENT_INTERACTION_SUITE,
  isAcceptableSvg,
  MAX_CATEGORY_SCORES,
  MAX_LAUNCH_CHANGED_ARGS,
  MAX_LAUNCH_CHANGED_ENV,
  MAX_LAUNCH_CHANGED_REQ_PARAMS,
  MAX_LAUNCH_COMMAND_TOKENS,
  MAX_LAUNCH_ENV_ENTRIES,
  MAX_LAUNCH_ENV_VAL_LEN,
  MAX_LAUNCH_REQ_PARAM_VAL_LEN,
  MAX_LAUNCH_REQUEST_PARAMS,
  MAX_LAUNCH_STARTUP_ARGS,
  MAX_LAUNCH_TOKEN_LEN,
  MAX_SVG_BYTES,
  MAX_SVG_OUTPUTS,
  SVG_SUITE,
  type AgentCompletionStatus,
  type AgentDecodeCurvePoint,
  type AgentMetrics,
  type AgentPrefillSource,
  type AgentProtocolMode,
  type LaunchConfig,
  type LaunchTuning,
  type LaunchTuningAnswerClass,
  type LaunchTuningMode,
  type LaunchTuningSource,
};

export const MAX_BODY_BYTES = 64 * 1024 + MAX_SVG_OUTPUTS * MAX_SVG_BYTES * 2;
export const MAX_SUBMISSIONS_PER_HOUR = 20;

export interface ValidSubmissionScoreMetrics {
  speed_tps: number | null;
  passed: number | null;
  total: number | null;
}

export interface ValidSubmissionMemoryMetrics {
  pass_rate: number | null;
  peak_mem_bytes: number | null;
  peak_gpu_mem_bytes: number | null;
}

export interface ValidSubmissionThroughputMetrics {
  decode_tps: number | null;
  output_tps: number | null;
  context_size: number | null;
}

export interface ValidSubmissionLatencyMetrics {
  latency_p50_ms: number | null;
  latency_p95_ms: number | null;
}

export interface ValidSubmissionStructuredExtras {
  category_scores: CategoryScores | null;
  launch_config: LaunchConfig | null;
}

export interface ValidSubmissionAgentExtras {
  agent_id: string | null;
  agent_metrics: AgentMetrics | null;
  hardware_spec?: ValidHardwareSpec | null;
}

export interface ValidSubmission
  extends ValidSubmissionScoreMetrics,
    ValidSubmissionMemoryMetrics,
    ValidSubmissionThroughputMetrics,
    ValidSubmissionLatencyMetrics,
    ValidSubmissionStructuredExtras,
    ValidSubmissionAgentExtras {
  schema_version: "community-submission.v1";
  source_manifest_sha256: string;
  artifact_id: string;
  model_source_ref: string;
  model_title: string;
  model_quantization: string;
  model_publisher: string;
  binding_confidence: "catalog_matched" | "unmatched_local";
  engine: string;
  backend: string;
  suite: string;
  bundle_version: string;
  scorer_version: string;
  reasoning_mode: "off" | "on";
  speed_metric: "decode_tps" | "output_tps";
  hardware_label: string;
  hardware_class: string;
  visibility: "public" | "anonymous";
  note: string;
  svg_outputs: SvgOutput[];
}

export interface CategoryScore {
  passed: number;
  total: number;
  pass_rate: number;
}

export type CategoryScores = Record<string, CategoryScore>;

export interface SvgOutput {
  case_id: string;
  svg: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseSvgOutputs(obj: Record<string, unknown>, suite: string): SvgOutput[] {
  const raw = obj.svg_outputs;
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > MAX_SVG_OUTPUTS) throw new Error("invalid_svg_outputs");
  if (raw.length > 0 && suite !== SVG_SUITE) throw new Error("svg_outputs_not_allowed");
  const seen = new Set<string>();
  return raw.map((item) => {
    if (!isRecord(item)) throw new Error("invalid_svg_outputs");
    const { case_id: caseId, svg } = item;
    if (typeof caseId !== "string" || !SVG_CASE_ID_RE.test(caseId) || seen.has(caseId)) {
      throw new Error("invalid_svg_outputs");
    }
    if (typeof svg !== "string" || !isAcceptableSvg(svg)) throw new Error("invalid_svg_outputs");
    seen.add(caseId);
    return { case_id: caseId, svg };
  });
}

function parseCategoryScores(obj: Record<string, unknown>): CategoryScores | null {
  const raw = obj.category_scores;
  if (raw === undefined || raw === null) return null;
  if (!isRecord(raw)) throw new Error("invalid_category_scores");
  const entries = Object.entries(raw);
  if (entries.length === 0) return null;
  if (entries.length > MAX_CATEGORY_SCORES) throw new Error("invalid_category_scores");
  const parsed: Array<[string, CategoryScore]> = [];
  for (const [key, value] of entries) {
    if (!CATEGORY_SCORE_KEY_RE.test(key)) throw new Error("invalid_category_scores");
    if (!isRecord(value)) {
      throw new Error("invalid_category_scores");
    }
    const passed = value.passed;
    const total = value.total;
    const passRate = value.pass_rate;
    if (
      typeof passed !== "number" ||
      !Number.isInteger(passed) ||
      passed < 0 ||
      passed > MAX_CATEGORY_TOTAL ||
      typeof total !== "number" ||
      !Number.isInteger(total) ||
      total < 1 ||
      total > MAX_CATEGORY_TOTAL ||
      passed > total ||
      typeof passRate !== "number" ||
      !Number.isFinite(passRate) ||
      passRate < 0 ||
      passRate > 1 ||
      Math.abs(passRate - passed / total) > PASS_RATE_TOLERANCE
    ) {
      throw new Error("invalid_category_scores");
    }
    parsed.push([key, { passed, total, pass_rate: passRate }]);
  }
  return Object.fromEntries(parsed);
}

function reqString(obj: Record<string, unknown>, key: string, maxLen: number): string {
  const val = obj[key];
  if (typeof val !== "string" || val.includes("\u0000")) throw new Error(`invalid_${key}`);
  const trimmed = val.trim();
  if (trimmed.length === 0 || trimmed.length > maxLen) throw new Error(`invalid_${key}`);
  return trimmed;
}

function optString(obj: Record<string, unknown>, key: string, maxLen: number): string {
  const val = obj[key];
  if (val === undefined) return "";
  if (typeof val !== "string" || val.includes("\u0000")) throw new Error(`invalid_${key}`);
  const trimmed = val.trim();
  if (trimmed.length > maxLen) throw new Error(`invalid_${key}`);
  return trimmed;
}

function nullableNumber(
  obj: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  integerOnly: boolean,
): number | null {
  if (!(key in obj)) throw new Error(`missing_${key}`);
  const val = obj[key];
  if (val === null) return null;
  if (typeof val !== "number" || !Number.isFinite(val) || val < min || val > max) {
    throw new Error(`invalid_${key}`);
  }
  if (integerOnly && !Number.isInteger(val)) throw new Error(`invalid_${key}`);
  return val;
}

function optionalNumber(
  obj: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  integerOnly: boolean,
): number | null {
  return obj[key] === undefined ? null : nullableNumber(obj, key, min, max, integerOnly);
}

function normalizeEngine(obj: Record<string, unknown>): string {
  const normalized = reqString(obj, "engine", 64).toLowerCase();
  if (!ENGINE_RE.test(normalized)) throw new Error("invalid_engine");
  return normalized;
}

function normalizeBackend(obj: Record<string, unknown>): string {
  const raw = obj.backend;
  if (typeof raw !== "string") throw new Error("invalid_backend");
  const normalized = normalizeBackendInput(raw);
  if (!normalized || normalized.length > 64 || !BACKEND_RE.test(normalized)) {
    throw new Error("invalid_backend");
  }
  return normalized;
}

function normalizeHardwareClass(obj: Record<string, unknown>): string {
  const normalized = reqString(obj, "hardware_class", 120).toLowerCase();
  if (!HARDWARE_CLASS_RE.test(normalized)) throw new Error("invalid_hardware_class");
  return normalized;
}

export function parseCommunitySubmission(raw: unknown): ValidSubmission {
  if (!isRecord(raw)) {
    throw new Error("invalid_json_object");
  }
  const obj = raw;
  if (hasSecurityOverrideFlag(obj)) {
    throw new Error("security_override_not_allowed");
  }
  if (obj.schema_version !== COMMUNITY_SUBMISSION_SCHEMA_VERSION) {
    throw new Error("unsupported_schema_version");
  }
  const rawSha = obj.source_manifest_sha256;
  if (typeof rawSha !== "string" || !SHA256_RE.test(rawSha)) {
    throw new Error("invalid_source_manifest_sha256");
  }

  const artifactId = reqString(obj, "artifact_id", 160);
  const engine = normalizeEngine(obj);
  const backend = normalizeBackend(obj);
  const suite = reqString(obj, "suite", 64);
  const bundleVersion = reqString(obj, "bundle_version", 32);
  const scorerVersion = reqString(obj, "scorer_version", 32);
  const hardwareLabel = reqString(obj, "hardware_label", 160);
  const hardwareClass = normalizeHardwareClass(obj);

  if (!isSupportedSuiteBundleVersion(suite, bundleVersion)) {
    throw new Error("unsupported_suite_or_bundle_version");
  }
  if (!SUPPORTED_SCORER_VERSION_SET.has(scorerVersion)) {
    throw new Error("unsupported_scorer_version");
  }

  const reasoningMode = obj.reasoning_mode;
  if (reasoningMode !== "off" && reasoningMode !== "on") throw new Error("invalid_reasoning_mode");
  const speedMetric = obj.speed_metric;
  if (speedMetric !== "decode_tps" && speedMetric !== "output_tps") throw new Error("invalid_speed_metric");

  const binding = obj.binding_confidence === undefined ? "catalog_matched" : obj.binding_confidence;
  if (binding !== "catalog_matched" && binding !== "unmatched_local") throw new Error("invalid_binding_confidence");
  const visibility = obj.visibility === undefined ? "public" : obj.visibility;
  if (visibility !== "public" && visibility !== "anonymous") throw new Error("invalid_visibility");

  const speedTps = nullableNumber(obj, "speed_tps", 0.0001, 100000, false);
  const passed = nullableNumber(obj, "passed", 0, 100000, true);
  const total = nullableNumber(obj, "total", 1, 100000, true);
  const passRate = nullableNumber(obj, "pass_rate", 0, 1, false);
  const decodeTps = optionalNumber(obj, "decode_tps", 0.0001, 100000, false);
  const outputTps = optionalNumber(obj, "output_tps", 0.0001, 100000, false);
  const latencyP50Ms = optionalNumber(obj, "latency_p50_ms", 0, 86_400_000, false);
  const latencyP95Ms = optionalNumber(obj, "latency_p95_ms", 0, 86_400_000, false);
  const categoryScores = parseCategoryScores(obj);

  const hasPassed = passed !== null;
  const hasTotal = total !== null;
  const hasPassRate = passRate !== null;
  if (hasPassed !== hasTotal || hasTotal !== hasPassRate) {
    throw new Error("inconsistent_quality_metrics");
  }
  if (passed !== null && total !== null && passRate !== null) {
    if (passed > total) throw new Error("invalid_passed");
    if (Math.abs(passRate - passed / total) > PASS_RATE_TOLERANCE) {
      throw new Error("invalid_pass_rate");
    }
  } else if (categoryScores !== null) {
    throw new Error("category_scores_require_quality");
  }

  if (latencyP50Ms !== null && latencyP95Ms !== null && latencyP95Ms < latencyP50Ms) {
    throw new Error("invalid_latency_p95_ms");
  }

  const metricTps = speedMetric === "decode_tps" ? decodeTps : outputTps;
  if (speedTps !== null && metricTps !== null && !isConsistentSpeed(speedTps, metricTps)) {
    throw new Error("inconsistent_speed_tps");
  }

  let agentId: string | null = null;
  let agentMetrics: AgentMetrics | null = null;
  if (suite === AGENT_INTERACTION_SUITE) {
    if (obj.agent_id === undefined || obj.agent_id === null) {
      throw new Error("missing_agent_id");
    }
    if (typeof obj.agent_id !== "string" || !AGENT_ID_RE.test(obj.agent_id)) {
      throw new Error("invalid_agent_id");
    }
    agentId = obj.agent_id;
    if (obj.agent_metrics === undefined || obj.agent_metrics === null) {
      throw new Error("missing_agent_metrics");
    }
    agentMetrics = parseStrictAgentMetrics(obj.agent_metrics);
    if (!agentMetrics) {
      throw new Error("missing_agent_metrics");
    }
    if (agentMetrics.agent_id !== agentId) {
      throw new Error("inconsistent_agent_id");
    }
    if (isRetiredAgentScenarioId(agentMetrics.scenario_id)) {
      throw new Error("unsupported_suite_or_bundle_version");
    }
    if (
      !isEligibleAgentInteractionOutcome({
        completionStatus: agentMetrics.completion_status,
        passed,
        total,
        passRate,
      })
    ) {
      throw new Error("ineligible_agent_outcome");
    }
  } else if (
    (obj.agent_id !== undefined && obj.agent_id !== null) ||
    (obj.agent_metrics !== undefined && obj.agent_metrics !== null)
  ) {
    throw new Error("agent_metrics_not_allowed");
  }

  return {
    schema_version: "community-submission.v1",
    source_manifest_sha256: rawSha,
    artifact_id: artifactId,
    model_source_ref: optString(obj, "model_source_ref", 320),
    model_title: optString(obj, "model_title", 160),
    model_quantization: optString(obj, "model_quantization", 64),
    model_publisher: optString(obj, "model_publisher", 120),
    binding_confidence: binding,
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
    peak_mem_bytes: nullableNumber(obj, "peak_mem_bytes", 0, Number.MAX_SAFE_INTEGER, true),
    peak_gpu_mem_bytes: optionalNumber(obj, "peak_gpu_mem_bytes", 0, Number.MAX_SAFE_INTEGER, true),
    decode_tps: decodeTps,
    output_tps: outputTps,
    latency_p50_ms: latencyP50Ms,
    latency_p95_ms: latencyP95Ms,
    context_size: optionalNumber(obj, "context_size", 1, 10_000_000, true),
    hardware_label: hardwareLabel,
    hardware_class: hardwareClass,
    ...(obj.hardware_spec !== undefined
      ? { hardware_spec: parseStrictHardwareSpec(obj.hardware_spec) }
      : {}),
    visibility,
    note: optString(obj, "note", 280),
    svg_outputs: parseSvgOutputs(obj, suite),
    category_scores: categoryScores,
    launch_config: parseLaunchConfig(obj),
    agent_id: agentId,
    agent_metrics: agentMetrics,
  };
}

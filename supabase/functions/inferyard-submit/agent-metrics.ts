export const AGENT_INTERACTION_SUITE = "agent-interaction";
export const AGENT_ID_RE = /^[a-z0-9][a-z0-9._-]{0,31}$/;
export const MAX_DECODE_CURVE_POINTS = 12;
export const MAX_AGENT_CONTEXT_TIER = 10_000_000;

const MAX_AGENT_VERSION_LEN = 64;
const MAX_SCENARIO_ID_LEN = 128;
const MAX_BUCKET_LEN = 32;
const MAX_PREFILL_TPS = 10_000_000;
const MAX_DECODE_TPS = 100_000;
const MAX_LATENCY_MS = 86_400_000;
const MAX_WALL_TIME_S = 604_800;
const MAX_TURNS = 100_000;
const MAX_TOOL_CALLS = 1_000_000;

export type AgentProtocolMode =
  | "native_chat"
  | "native_responses"
  | "responses_to_chat_bridge";

export type AgentPrefillSource = "engine" | "client_ttft";

const AGENT_COMPLETION_STATUSES = [
  "completed",
  "task_failed",
  "tool_protocol_error",
  "context_overflow",
  "timeout",
  "cancelled",
  "engine_error",
] as const;

export type AgentCompletionStatus = (typeof AGENT_COMPLETION_STATUSES)[number];

export interface AgentDecodeCurvePoint {
  bucket: string;
  min_tokens: number;
  max_tokens: number;
  turns: number;
  decode_tps_median: number | null;
  warm_ttft_median_ms: number | null;
}

export interface AgentMetricsContextWindow {
  actual_context_min_tokens: number | null;
  actual_context_median_tokens: number | null;
  actual_context_max_tokens: number | null;
}

export interface AgentMetricsPrefill {
  cold_prefill_tps: number | null;
  cold_ttft_s: number | null;
  prefill_source: AgentPrefillSource | null;
}

export interface AgentMetricsWarmPrefill {
  warm_ttft_p50_ms: number | null;
  warm_ttft_p95_ms: number | null;
  incremental_prefill_tps: number | null;
}

export interface AgentMetricsCaching {
  cache_hit_rate: number | null;
  agent_prefix_stability: number | null;
  decode_tps_median: number | null;
}

export interface AgentMetricsTooling {
  valid_tool_call_rate: number | null;
  wall_time_s: number | null;
  model_time_s: number | null;
}

export interface AgentMetricsOverhead {
  agent_overhead_s: number | null;
}

export interface AgentMetrics
  extends AgentMetricsContextWindow,
    AgentMetricsPrefill,
    AgentMetricsWarmPrefill,
    AgentMetricsCaching,
    AgentMetricsTooling,
    AgentMetricsOverhead {
  agent_id: string;
  agent_version: string;
  protocol_mode: AgentProtocolMode;
  scenario_id: string;
  context_tier: number;
  sweet_spot_reached: boolean;
  decode_curve: AgentDecodeCurvePoint[];
  primary_turns: number;
  total_tool_calls: number;
  protocol_errors: number;
  compaction_count: number;
  completion_status: AgentCompletionStatus;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isProtocolMode(value: unknown): value is AgentProtocolMode {
  return (
    value === "native_chat" ||
    value === "native_responses" ||
    value === "responses_to_chat_bridge"
  );
}

function isPrefillSource(value: unknown): value is AgentPrefillSource {
  return value === "engine" || value === "client_ttft";
}

function isCompletionStatus(value: unknown): value is AgentCompletionStatus {
  return (
    typeof value === "string" &&
    AGENT_COMPLETION_STATUSES.some((status) => status === value)
  );
}

function reqTrimmedString(
  obj: Record<string, unknown>,
  key: string,
  maxLen: number,
  errCode = "invalid_agent_metrics",
): string {
  const val = obj[key];
  if (typeof val !== "string") throw new Error(errCode);
  const trimmed = val.trim();
  if (trimmed.length === 0 || trimmed.length > maxLen) throw new Error(errCode);
  return trimmed;
}

function reqInt(
  obj: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  errCode = "invalid_agent_metrics",
): number {
  const val = obj[key];
  if (typeof val !== "number" || !Number.isInteger(val) || val < min || val > max) {
    throw new Error(errCode);
  }
  return val;
}

function nullableInt(
  obj: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  errCode = "invalid_agent_metrics",
): number | null {
  const val = obj[key];
  if (val === undefined || val === null) return null;
  if (typeof val !== "number" || !Number.isInteger(val) || val < min || val > max) {
    throw new Error(errCode);
  }
  return val;
}

function nullableNumber(
  obj: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
  strictPositive = false,
  errCode = "invalid_agent_metrics",
): number | null {
  const val = obj[key];
  if (val === undefined || val === null) return null;
  if (typeof val !== "number" || !Number.isFinite(val) || val > max) {
    throw new Error(errCode);
  }
  if (strictPositive ? val <= min : val < min) {
    throw new Error(errCode);
  }
  return val;
}

function parseDecodeCurve(raw: unknown): AgentDecodeCurvePoint[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > MAX_DECODE_CURVE_POINTS) {
    throw new Error("invalid_decode_curve");
  }
  return raw.map((item) => {
    if (!isRecord(item)) {
      throw new Error("invalid_decode_curve");
    }
    const bucket = reqTrimmedString(item, "bucket", MAX_BUCKET_LEN, "invalid_decode_curve");
    const minTokens = reqInt(item, "min_tokens", 0, MAX_AGENT_CONTEXT_TIER, "invalid_decode_curve");
    const maxTokens = reqInt(
      item,
      "max_tokens",
      minTokens,
      MAX_AGENT_CONTEXT_TIER,
      "invalid_decode_curve",
    );
    const turns = reqInt(item, "turns", 1, MAX_TURNS, "invalid_decode_curve");
    const decodeTpsMedian = nullableNumber(
      item,
      "decode_tps_median",
      0,
      MAX_DECODE_TPS,
      true,
      "invalid_decode_curve",
    );
    const warmTtftMedianMs = nullableNumber(
      item,
      "warm_ttft_median_ms",
      0,
      MAX_LATENCY_MS,
      false,
      "invalid_decode_curve",
    );
    return {
      bucket,
      min_tokens: minTokens,
      max_tokens: maxTokens,
      turns,
      decode_tps_median: decodeTpsMedian,
      warm_ttft_median_ms: warmTtftMedianMs,
    };
  });
}

export function parseAgentMetrics(raw: unknown): AgentMetrics | null {
  if (raw === undefined || raw === null) return null;
  if (!isRecord(raw)) {
    throw new Error("invalid_agent_metrics");
  }
  const obj = raw;

  const agentId = obj.agent_id;
  if (typeof agentId !== "string" || !AGENT_ID_RE.test(agentId)) {
    throw new Error("invalid_agent_id");
  }
  const agentVersion = reqTrimmedString(obj, "agent_version", MAX_AGENT_VERSION_LEN);
  const protocolMode = obj.protocol_mode;
  if (!isProtocolMode(protocolMode)) {
    throw new Error("invalid_agent_metrics");
  }
  const scenarioId = reqTrimmedString(obj, "scenario_id", MAX_SCENARIO_ID_LEN);
  const contextTier = reqInt(obj, "context_tier", 1, MAX_AGENT_CONTEXT_TIER);

  const actualContextMin = nullableInt(obj, "actual_context_min_tokens", 0, MAX_AGENT_CONTEXT_TIER);
  const actualContextMedian = nullableInt(
    obj,
    "actual_context_median_tokens",
    0,
    MAX_AGENT_CONTEXT_TIER,
  );
  const actualContextMax = nullableInt(obj, "actual_context_max_tokens", 0, MAX_AGENT_CONTEXT_TIER);
  if (
    (actualContextMin !== null &&
      actualContextMax !== null &&
      actualContextMax < actualContextMin) ||
    (actualContextMin !== null &&
      actualContextMedian !== null &&
      actualContextMedian < actualContextMin) ||
    (actualContextMedian !== null &&
      actualContextMax !== null &&
      actualContextMedian > actualContextMax)
  ) {
    throw new Error("invalid_actual_context_range");
  }

  const sweetSpotReached = obj.sweet_spot_reached;
  if (typeof sweetSpotReached !== "boolean") {
    throw new Error("invalid_agent_metrics");
  }

  const coldPrefillTps = nullableNumber(obj, "cold_prefill_tps", 0, MAX_PREFILL_TPS, true);
  const coldTtftS = nullableNumber(obj, "cold_ttft_s", 0, MAX_WALL_TIME_S, false);

  const rawPrefillSource = obj.prefill_source;
  let prefillSource: AgentPrefillSource | null = null;
  if (rawPrefillSource !== undefined && rawPrefillSource !== null) {
    if (!isPrefillSource(rawPrefillSource)) {
      throw new Error("invalid_agent_metrics");
    }
    prefillSource = rawPrefillSource;
  }

  const warmTtftP50Ms = nullableNumber(obj, "warm_ttft_p50_ms", 0, MAX_LATENCY_MS, false);
  const warmTtftP95Ms = nullableNumber(obj, "warm_ttft_p95_ms", 0, MAX_LATENCY_MS, false);
  if (warmTtftP50Ms !== null && warmTtftP95Ms !== null && warmTtftP95Ms < warmTtftP50Ms) {
    throw new Error("invalid_warm_ttft_p95_ms");
  }

  const incrementalPrefillTps = nullableNumber(
    obj,
    "incremental_prefill_tps",
    0,
    MAX_PREFILL_TPS,
    true,
  );
  const cacheHitRate = nullableNumber(obj, "cache_hit_rate", 0, 1, false);
  const agentPrefixStability = nullableNumber(obj, "agent_prefix_stability", 0, 1, false);
  const decodeTpsMedian = nullableNumber(obj, "decode_tps_median", 0, MAX_DECODE_TPS, true);
  const decodeCurve = parseDecodeCurve(obj.decode_curve);

  const primaryTurns = reqInt(obj, "primary_turns", 0, MAX_TURNS);
  const totalToolCalls = reqInt(obj, "total_tool_calls", 0, MAX_TOOL_CALLS);
  const validToolCallRate = nullableNumber(obj, "valid_tool_call_rate", 0, 1, false);
  const protocolErrors = reqInt(obj, "protocol_errors", 0, MAX_TOOL_CALLS);
  if (
    totalToolCalls === 0 &&
    ((validToolCallRate !== null && validToolCallRate > 0) || protocolErrors > 0)
  ) {
    throw new Error("invalid_tool_call_metrics");
  }
  const compactionCount = reqInt(obj, "compaction_count", 0, MAX_TURNS);

  const completionStatus = obj.completion_status;
  if (!isCompletionStatus(completionStatus)) {
    throw new Error("invalid_agent_metrics");
  }

  const wallTimeS = nullableNumber(obj, "wall_time_s", 0, MAX_WALL_TIME_S, false);
  const modelTimeS = nullableNumber(obj, "model_time_s", 0, MAX_WALL_TIME_S, false);
  if (wallTimeS !== null && modelTimeS !== null && modelTimeS > wallTimeS) {
    throw new Error("invalid_agent_timing");
  }
  const agentOverheadS = nullableNumber(obj, "agent_overhead_s", 0, MAX_WALL_TIME_S, false);

  return {
    agent_id: agentId,
    agent_version: agentVersion,
    protocol_mode: protocolMode,
    scenario_id: scenarioId,
    context_tier: contextTier,
    actual_context_min_tokens: actualContextMin,
    actual_context_median_tokens: actualContextMedian,
    actual_context_max_tokens: actualContextMax,
    sweet_spot_reached: sweetSpotReached,
    cold_prefill_tps: coldPrefillTps,
    cold_ttft_s: coldTtftS,
    prefill_source: prefillSource,
    warm_ttft_p50_ms: warmTtftP50Ms,
    warm_ttft_p95_ms: warmTtftP95Ms,
    incremental_prefill_tps: incrementalPrefillTps,
    cache_hit_rate: cacheHitRate,
    agent_prefix_stability: agentPrefixStability,
    decode_tps_median: decodeTpsMedian,
    decode_curve: decodeCurve,
    primary_turns: primaryTurns,
    total_tool_calls: totalToolCalls,
    valid_tool_call_rate: validToolCallRate,
    protocol_errors: protocolErrors,
    compaction_count: compactionCount,
    completion_status: completionStatus,
    wall_time_s: wallTimeS,
    model_time_s: modelTimeS,
    agent_overhead_s: agentOverheadS,
  };
}

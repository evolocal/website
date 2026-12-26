import type { FacetOption } from "@/modules/community/benchmark-dimensions";
import { AGENT_INTERACTION_SUITE } from "@/modules/community/suites";

export { AGENT_INTERACTION_SUITE };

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

export const AGENT_PROTOCOL_MODES = [
  "native_chat",
  "native_responses",
  "responses_to_chat_bridge",
] as const;
export type AgentProtocolMode = (typeof AGENT_PROTOCOL_MODES)[number];

export const AGENT_PREFILL_SOURCES = ["engine", "client_ttft"] as const;
export type AgentPrefillSource = (typeof AGENT_PREFILL_SOURCES)[number];

export const AGENT_COMPLETION_STATUSES = [
  "completed",
  "task_failed",
  "tool_protocol_error",
  "context_overflow",
  "timeout",
  "cancelled",
  "engine_error",
] as const;
export type AgentCompletionStatus = (typeof AGENT_COMPLETION_STATUSES)[number];

export const AGENT_SORT_KEYS = [
  "cold_prefill",
  "warm_ttft",
  "cache_hit",
  "tool_valid",
] as const;
export type AgentSortKey = (typeof AGENT_SORT_KEYS)[number];

export const KNOWN_AGENTS = [
  { id: "dima", label: "Dima" },
  { id: "codex", label: "Codex" },
  { id: "pi", label: "Pi" },
  { id: "dsh", label: "DSH" },
] as const;

export const KNOWN_CONTEXT_TIERS = [131072, 204800, 262144] as const;

export interface AgentDecodeCurvePoint {
  bucket: string;
  min_tokens: number;
  max_tokens: number;
  turns: number;
  decode_tps_median: number | null;
  warm_ttft_median_ms: number | null;
}

export interface AgentMetricsRecord {
  agent_id: string;
  agent_version: string;
  protocol_mode: AgentProtocolMode;
  scenario_id: string;
  context_tier: number;
  actual_context_min_tokens: number | null;
  actual_context_median_tokens: number | null;
  actual_context_max_tokens: number | null;
  sweet_spot_reached: boolean;
  cold_prefill_tps: number | null;
  cold_ttft_s: number | null;
  prefill_source: AgentPrefillSource | null;
  warm_ttft_p50_ms: number | null;
  warm_ttft_p95_ms: number | null;
  incremental_prefill_tps: number | null;
  cache_hit_rate: number | null;
  agent_prefix_stability: number | null;
  decode_tps_median: number | null;
  decode_curve: AgentDecodeCurvePoint[];
  primary_turns: number;
  total_tool_calls: number;
  valid_tool_call_rate: number | null;
  protocol_errors: number;
  compaction_count: number;
  completion_status: AgentCompletionStatus;
  wall_time_s: number | null;
  model_time_s: number | null;
  agent_overhead_s: number | null;
}

const PROTOCOL_MODE_SET: ReadonlySet<string> = new Set(AGENT_PROTOCOL_MODES);
const PREFILL_SOURCE_SET: ReadonlySet<string> = new Set(AGENT_PREFILL_SOURCES);
const COMPLETION_STATUS_SET: ReadonlySet<string> = new Set(AGENT_COMPLETION_STATUSES);

const KNOWN_AGENT_LABELS: ReadonlyMap<string, string> = new Map(
  KNOWN_AGENTS.map((entry) => [entry.id, entry.label]),
);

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

function parseStrictDecodeCurve(raw: unknown): AgentDecodeCurvePoint[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw) || raw.length > MAX_DECODE_CURVE_POINTS) {
    throw new Error("invalid_decode_curve");
  }
  return raw.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("invalid_decode_curve");
    }
    const point = item as Record<string, unknown>;
    const bucket = reqTrimmedString(point, "bucket", MAX_BUCKET_LEN, "invalid_decode_curve");
    const minTokens = reqInt(point, "min_tokens", 0, MAX_AGENT_CONTEXT_TIER, "invalid_decode_curve");
    const maxTokens = reqInt(
      point,
      "max_tokens",
      minTokens,
      MAX_AGENT_CONTEXT_TIER,
      "invalid_decode_curve",
    );
    const turns = reqInt(point, "turns", 1, MAX_TURNS, "invalid_decode_curve");
    const decodeTpsMedian = nullableNumber(
      point,
      "decode_tps_median",
      0,
      MAX_DECODE_TPS,
      true,
      "invalid_decode_curve",
    );
    const warmTtftMedianMs = nullableNumber(
      point,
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

export function parseAgentId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return AGENT_ID_RE.test(trimmed) ? trimmed : null;
}

export function parseStrictAgentMetrics(raw: unknown): AgentMetricsRecord | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("invalid_agent_metrics");
  }
  const obj = raw as Record<string, unknown>;

  const agentId = obj.agent_id;
  if (typeof agentId !== "string" || !AGENT_ID_RE.test(agentId)) {
    throw new Error("invalid_agent_id");
  }
  const agentVersion = reqTrimmedString(obj, "agent_version", MAX_AGENT_VERSION_LEN);
  const protocolMode = obj.protocol_mode;
  if (typeof protocolMode !== "string" || !PROTOCOL_MODE_SET.has(protocolMode)) {
    throw new Error("invalid_agent_metrics");
  }
  const scenarioId = reqTrimmedString(obj, "scenario_id", MAX_SCENARIO_ID_LEN);
  const contextTier = reqInt(obj, "context_tier", 1, MAX_AGENT_CONTEXT_TIER);

  const actualContextMin = nullableInt(obj, "actual_context_min_tokens", 0, MAX_AGENT_CONTEXT_TIER);
  const actualContextMedian = nullableInt(obj, "actual_context_median_tokens", 0, MAX_AGENT_CONTEXT_TIER);
  const actualContextMax = nullableInt(obj, "actual_context_max_tokens", 0, MAX_AGENT_CONTEXT_TIER);
  if (
    (actualContextMin !== null && actualContextMax !== null && actualContextMax < actualContextMin) ||
    (actualContextMin !== null && actualContextMedian !== null && actualContextMedian < actualContextMin) ||
    (actualContextMedian !== null && actualContextMax !== null && actualContextMedian > actualContextMax)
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
    if (typeof rawPrefillSource !== "string" || !PREFILL_SOURCE_SET.has(rawPrefillSource)) {
      throw new Error("invalid_agent_metrics");
    }
    prefillSource = rawPrefillSource as AgentPrefillSource;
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
  const decodeCurve = parseStrictDecodeCurve(obj.decode_curve);

  const primaryTurns = reqInt(obj, "primary_turns", 0, MAX_TURNS);
  const totalToolCalls = reqInt(obj, "total_tool_calls", 0, MAX_TOOL_CALLS);
  const validToolCallRate = nullableNumber(obj, "valid_tool_call_rate", 0, 1, false);
  const protocolErrors = reqInt(obj, "protocol_errors", 0, MAX_TOOL_CALLS);
  if (totalToolCalls === 0 && ((validToolCallRate !== null && validToolCallRate > 0) || protocolErrors > 0)) {
    throw new Error("invalid_tool_call_metrics");
  }
  const compactionCount = reqInt(obj, "compaction_count", 0, MAX_TURNS);

  const completionStatus = obj.completion_status;
  if (typeof completionStatus !== "string" || !COMPLETION_STATUS_SET.has(completionStatus)) {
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
    protocol_mode: protocolMode as AgentProtocolMode,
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
    completion_status: completionStatus as AgentCompletionStatus,
    wall_time_s: wallTimeS,
    model_time_s: modelTimeS,
    agent_overhead_s: agentOverheadS,
  };
}

export function parseAgentMetrics(raw: unknown): AgentMetricsRecord | null {
  try {
    return parseStrictAgentMetrics(raw);
  } catch {
    return null;
  }
}

export function isAgentSortKey(key: string): key is AgentSortKey {
  return (
    key === "cold_prefill" ||
    key === "warm_ttft" ||
    key === "cache_hit" ||
    key === "tool_valid"
  );
}

export function agentSortMetricValue(
  metrics: AgentMetricsRecord | null | undefined,
  key: AgentSortKey,
): number | null {
  if (!metrics) return null;
  switch (key) {
    case "cold_prefill":
      return metrics.cold_prefill_tps;
    case "warm_ttft":
      return metrics.warm_ttft_p50_ms;
    case "cache_hit":
      return metrics.cache_hit_rate;
    case "tool_valid":
      return metrics.valid_tool_call_rate;
  }
}

export function formatAgentName(agentId: string): string {
  const trimmed = agentId.trim();
  if (!trimmed) return "";
  return KNOWN_AGENT_LABELS.get(trimmed.toLowerCase()) ?? trimmed;
}

export function formatContextTier(tokens: number | null | undefined): string | null {
  if (tokens === null || tokens === undefined || !Number.isFinite(tokens) || tokens <= 0) {
    return null;
  }
  if (tokens >= 1024 && tokens % 1024 === 0) {
    return `${tokens / 1024}K`;
  }
  if (tokens >= 1024) {
    return `${Math.round(tokens / 1024)}K`;
  }
  return String(Math.round(tokens));
}

function validNonNegativeTokens(tokens: number | null | undefined): number | null {
  return typeof tokens === "number" && Number.isFinite(tokens) && tokens >= 0 ? tokens : null;
}

export function formatCompactTokens(tokens: number | null | undefined): string {
  const valid = validNonNegativeTokens(tokens);
  if (valid === null) return "—";
  if (valid === 0) return "0";
  return formatContextTier(valid) ?? "—";
}

export function formatContextDepthRange(
  metrics: Pick<
    AgentMetricsRecord,
    "actual_context_min_tokens" | "actual_context_median_tokens" | "actual_context_max_tokens"
  >,
): string | null {
  const min = validNonNegativeTokens(metrics.actual_context_min_tokens);
  const max = validNonNegativeTokens(metrics.actual_context_max_tokens);
  const med = validNonNegativeTokens(metrics.actual_context_median_tokens);
  if (min !== null && max !== null) {
    const minStr = formatCompactTokens(min);
    const maxStr = formatCompactTokens(max);
    return minStr === maxStr ? minStr : `${minStr} → ${maxStr}`;
  }
  if (max !== null) return formatCompactTokens(max);
  if (med !== null) return formatCompactTokens(med);
  if (min !== null) return formatCompactTokens(min);
  return null;
}

export function computeDecodeDecay(
  curve: readonly AgentDecodeCurvePoint[],
): { pct: number; firstBucket: string; lastBucket: string } | null {
  const valid = curve
    .filter(
      (point): point is AgentDecodeCurvePoint & { decode_tps_median: number } =>
        point.decode_tps_median !== null &&
        Number.isFinite(point.decode_tps_median) &&
        point.decode_tps_median > 0 &&
        Number.isFinite(point.min_tokens),
    )
    .sort((a, b) => a.min_tokens - b.min_tokens || a.max_tokens - b.max_tokens);
  if (valid.length < 2) return null;
  const first = valid[0]!;
  const last = valid[valid.length - 1]!;
  const pct = ((last.decode_tps_median - first.decode_tps_median) / first.decode_tps_median) * 100;
  return {
    pct,
    firstBucket: first.bucket,
    lastBucket: last.bucket,
  };
}

export function isBridgeProtocol(mode: AgentProtocolMode | null | undefined): boolean {
  return mode === "responses_to_chat_bridge";
}

export function agentFacetOptions(
  rows: readonly { agentId: string | null }[],
  includeKnownDefaults = false,
): FacetOption[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!row.agentId) continue;
    const key = row.agentId.trim().toLowerCase();
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  if (includeKnownDefaults) {
    for (const agent of KNOWN_AGENTS) {
      if (!counts.has(agent.id)) counts.set(agent.id, 0);
    }
  }
  return Array.from(counts.entries())
    .map(([key, count]) => ({
      key,
      label: formatAgentName(key),
      count,
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export function contextTierFacetOptions(
  rows: readonly { agentMetrics: AgentMetricsRecord | null; contextSize: number | null; suite: string }[],
  includeKnownDefaults = false,
): FacetOption[] {
  const counts = new Map<string, { tokens: number; count: number }>();
  for (const row of rows) {
    const tier = row.agentMetrics?.context_tier ?? (row.suite === AGENT_INTERACTION_SUITE ? row.contextSize : null);
    if (!tier || tier <= 0) continue;
    const key = String(tier);
    const existing = counts.get(key);
    if (existing) existing.count += 1;
    else counts.set(key, { tokens: tier, count: 1 });
  }
  if (includeKnownDefaults) {
    for (const tier of KNOWN_CONTEXT_TIERS) {
      const key = String(tier);
      if (!counts.has(key)) counts.set(key, { tokens: tier, count: 0 });
    }
  }
  return Array.from(counts.entries())
    .sort(([, a], [, b]) => a.tokens - b.tokens)
    .map(([key, item]) => ({
      key,
      label: formatContextTier(item.tokens) ?? key,
      count: item.count,
    }));
}

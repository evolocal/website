import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import type { FacetOption } from "@/modules/community/benchmark-dimensions";
import {
  AGENT_COMPLETION_STATUSES,
  AGENT_ID_RE,
  AGENT_INTERACTION_SUITE,
  AGENT_PREFILL_SOURCES,
  AGENT_PROTOCOL_MODES,
  MAX_AGENT_CONTEXT_TIER,
  MAX_DECODE_CURVE_POINTS,
  parseAgentId,
  parseSafeAgentMetrics as parseAgentMetrics,
  parseStrictAgentMetrics,
  type AgentCompletionStatus,
  type AgentDecodeCurvePoint,
  type AgentMetricsRecord,
  type AgentPrefillSource,
  type AgentProtocolMode,
} from "../../../supabase/functions/_shared/contracts/agent-metrics.ts";

export {
  AGENT_COMPLETION_STATUSES,
  AGENT_ID_RE,
  AGENT_INTERACTION_SUITE,
  AGENT_PREFILL_SOURCES,
  AGENT_PROTOCOL_MODES,
  MAX_AGENT_CONTEXT_TIER,
  MAX_DECODE_CURVE_POINTS,
  parseAgentId,
  parseAgentMetrics,
  parseStrictAgentMetrics,
  type AgentCompletionStatus,
  type AgentDecodeCurvePoint,
  type AgentMetricsRecord,
  type AgentPrefillSource,
  type AgentProtocolMode,
};

export const AGENT_SORT_KEYS = [
  "pass_rate",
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

export const KNOWN_AGENT_SCENARIOS = [
  {
    id: "agent-radix-kv-v2",
    labelEn: "Radix KV & Preemptive Scheduler v2",
    labelZh: "Radix KV 缓存与抢占调度 v2",
    shortLabelEn: "Radix KV v2",
    shortLabelZh: "Radix KV v2",
  },
] as const;

const KNOWN_AGENT_LABELS: ReadonlyMap<string, string> = new Map(
  KNOWN_AGENTS.map((entry) => [entry.id, entry.label]),
);

const KNOWN_SCENARIO_BY_ID: ReadonlyMap<
  string,
  {
    id: string;
    labelEn: string;
    labelZh: string;
    shortLabelEn: string;
    shortLabelZh: string;
    order: number;
  }
> = new Map(
  KNOWN_AGENT_SCENARIOS.map((entry, idx) => [
    entry.id,
    { ...entry, order: idx },
  ]),
);

export function isAgentSortKey(key: string): key is AgentSortKey {
  return (
    key === "pass_rate" ||
    key === "cold_prefill" ||
    key === "warm_ttft" ||
    key === "cache_hit" ||
    key === "tool_valid"
  );
}

export function agentSortMetricValue(
  metrics: AgentMetricsRecord | null | undefined,
  key: AgentSortKey,
  passRate?: number | null,
): number | null {
  if (key === "pass_rate") {
    return typeof passRate === "number" && Number.isFinite(passRate) ? passRate : null;
  }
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

export function formatScenarioName(
  scenarioId: string,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const trimmed = scenarioId.trim();
  if (!trimmed) return "";
  const known = KNOWN_SCENARIO_BY_ID.get(trimmed.toLowerCase());
  if (!known) return trimmed;
  return locale === "zh" ? known.labelZh : known.labelEn;
}

export function formatScenarioShortName(
  scenarioId: string,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const trimmed = scenarioId.trim();
  if (!trimmed) return "";
  const known = KNOWN_SCENARIO_BY_ID.get(trimmed.toLowerCase());
  if (!known) return trimmed;
  return locale === "zh" ? known.shortLabelZh : known.shortLabelEn;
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
  const first = valid[0];
  const last = valid[valid.length - 1];
  if (!first || !last || valid.length < 2) return null;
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

export function scenarioFacetOptions(
  rows: readonly { agentMetrics: AgentMetricsRecord | null }[],
  locale: Locale = DEFAULT_LOCALE,
  includeKnownDefaults = false,
): FacetOption[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const raw = row.agentMetrics?.scenario_id?.trim();
    if (!raw) continue;
    const key = raw.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  if (includeKnownDefaults) {
    for (const scenario of KNOWN_AGENT_SCENARIOS) {
      if (!counts.has(scenario.id)) counts.set(scenario.id, 0);
    }
  }
  return Array.from(counts.entries())
    .map(([key, count]) => ({
      key,
      label: formatScenarioName(key, locale),
      count,
    }))
    .sort((a, b) => {
      const aKnown = KNOWN_SCENARIO_BY_ID.get(a.key);
      const bKnown = KNOWN_SCENARIO_BY_ID.get(b.key);
      if (aKnown && bKnown) return aKnown.order - bKnown.order;
      if (aKnown) return -1;
      if (bKnown) return 1;
      return b.count - a.count || a.label.localeCompare(b.label);
    });
}

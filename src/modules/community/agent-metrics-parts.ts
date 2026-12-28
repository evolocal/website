import type { AgentPrefillSource } from "@/modules/community/agent-interaction";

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

import type { AgentMetricsRecord } from "@/modules/community/agent-interaction";
import type { LaunchConfigRecord } from "@/modules/community/launch-config";
import type { CategoryScoresRecord } from "@/modules/community/os-ops";

export interface ReportMemoryMetrics {
  peak_mem_bytes: number | null;
  peak_gpu_mem_bytes: number | null;
}

export interface ReportThroughputMetrics {
  decode_tps: number | null;
  output_tps: number | null;
}

export interface ReportLatencyMetrics {
  latency_p50_ms: number | null;
  latency_p95_ms: number | null;
}

export interface BenchmarkSpeedScore {
  speed_tps: number | null;
  pass_rate: number | null;
}

export interface BenchmarkPassCounts {
  passed: number | null;
  total: number | null;
}

export interface BenchmarkReviewState {
  note_updated_at: string | null;
  reject_reason: string | null;
  reviewed_at: string | null;
}

export interface BenchmarkSubmissionRecords {
  category_scores?: CategoryScoresRecord | null;
  launch_config?: LaunchConfigRecord | null;
}

export interface BenchmarkSubmissionAgentExtras {
  agent_id?: string | null;
  agent_metrics?: AgentMetricsRecord | null;
}

export interface BenchmarkSubmitterAttribution {
  submitter_login: string | null;
  submitter_avatar_url: string | null;
}

export interface BenchmarkModelMetadata {
  model_title?: string | null;
  model_quantization?: string | null;
  model_publisher?: string | null;
}

export interface CommunityAggregateTpsDistribution {
  median_tps: number | null;
  p25_tps: number | null;
  p75_tps: number | null;
}

export interface CommunityAggregateMedianStats {
  median_pass_rate: number | null;
  median_peak_mem_bytes: number | null;
  median_peak_gpu_mem_bytes: number | null;
}

export interface CommunityAggregateLatencyStats {
  median_latency_p50_ms: number | null;
  median_category_pass_rates?: Record<string, number> | null;
  recommended_launch_config?: LaunchConfigRecord | null;
}

export interface CommunityAggregateAgentExtras {
  agent_id?: string;
  median_agent_metrics?: AgentMetricsRecord | null;
}

export interface CommunityAggregateScenarioExtras {
  context_tier?: number;
  scenario_id?: string;
}

export interface PublicBenchmarkSvgSubmission {
  speed_tps: number | null;
  category_scores?: CategoryScoresRecord | null;
}

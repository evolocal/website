import type { AgentMetricsRecord, AgentSortKey } from "@/modules/community/agent-interaction";
import type { ModelHostPlatform } from "@/modules/community/catalog-sources";
import type {
  LaunchConfigRecord,
  LaunchTuningAnswerClass,
} from "@/modules/community/launch-config";
import type { SecurityAdvisory } from "@/modules/community/model-security";
import type { CatalogArtifactMeta } from "@/modules/community/official-catalog";
import type { CategoryScoresDisplayMap, OsOpsKey } from "@/modules/community/os-ops";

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
  securityAdvisory?: SecurityAdvisory | null;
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

export interface HardwareOption {
  key: string;
  label: string;
  count: number;
}

export interface SubmittedModelIdentity {
  artifact_id: string;
  model_title?: string | null;
  model_quantization?: string | null;
  model_publisher?: string | null;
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

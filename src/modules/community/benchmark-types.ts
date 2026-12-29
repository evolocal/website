import type { AgentMetricsRecord, AgentSortKey } from "@/modules/community/agent-interaction";
import type { HardwareSpec } from "@/modules/community/benchmark-hardware-taxonomy";
import type { VisionCategoryKey } from "@/modules/community/benchmark-tracks";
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
type BenchmarkMetricSortKey = "pass_rate" | "speed" | "tuning_gain" | "memory";
type BenchmarkRecencySortKey = "latency" | "date";
type BenchmarkGeneralSortKey = BenchmarkMetricSortKey | BenchmarkRecencySortKey;
type BenchmarkTrackSortKey = OsOpsKey | VisionCategoryKey | AgentSortKey;
export type SortKey = BenchmarkGeneralSortKey | BenchmarkTrackSortKey;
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

interface BenchmarkRowArtifactMetadata {
  meta?: CatalogArtifactMeta;
  scorerVersion: string | null;
  categoryScores: CategoryScoresDisplayMap | null;
}

interface BenchmarkRowScoring {
  passRate: number | null;
  passed: number | null;
  total: number | null;
}

interface BenchmarkRowSpeed {
  speed: number | null;
  speedRange: string | null;
  decodeTps: number | null;
}

interface BenchmarkRowOutputSpeed {
  outputTps: number | null;
  latencyP50Ms: number | null;
  latencyP95Ms: number | null;
}

interface BenchmarkRowResources {
  peakMemBytes: number | null;
  peakGpuMemBytes: number | null;
  contextSize: number | null;
}

interface BenchmarkRowAgentExtras {
  launchConfig: LaunchConfigRecord | null;
  agentId: string | null;
  agentMetrics: AgentMetricsRecord | null;
}

interface BenchmarkRowSubmitter {
  submitter: string | null;
  submitterAvatarUrl: string | null;
  securityAdvisory?: SecurityAdvisory | null;
}

interface BenchmarkRowSampling {
  sampleCount: number | null;
  contributorCount: number | null;
}

export interface BenchmarkRow
  extends BenchmarkRowArtifactMetadata,
    BenchmarkRowScoring,
    BenchmarkRowSpeed,
    BenchmarkRowOutputSpeed,
    BenchmarkRowResources,
    BenchmarkRowAgentExtras,
    BenchmarkRowSubmitter,
    BenchmarkRowSampling {
  key: string;
  artifactId: string;
  hardwareKey: string;
  hardwareLabel: string;
  hardwareSpec?: HardwareSpec | null;
  engine: string;
  backend: string;
  suite: string;
  bundleVersion: string;
  reasoningMode: "off" | "on";
  speedMetric: string;
  date: string;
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

interface AgentBestPrefillMetrics {
  coldPrefill: { tps: number; label: string; hardware: string; hardwareKey?: string } | null;
  warmTtft: { ms: number; label: string; hardware: string; hardwareKey?: string } | null;
  longCtxDecode: { tps: number; label: string; hardware: string; hardwareKey?: string } | null;
}

interface AgentBestEfficiencyMetrics {
  cacheHit: { rate: number; label: string; hardware: string; hardwareKey?: string } | null;
  toolValid: { rate: number; label: string; hardware: string; hardwareKey?: string } | null;
}

export interface AgentBestMetrics extends AgentBestPrefillMetrics, AgentBestEfficiencyMetrics {}

export interface BenchmarkTuningGainLeader {
  gainPct: number;
  baseTps: number | null;
  tunedTps: number | null;
  answerClass?: LaunchTuningAnswerClass;
  label: string;
  hardware: string;
  hardwareKey: string;
}

interface BenchmarkSummaryCounts {
  officialCount: number | null;
  communityCount: number | null;
  communityGroupCount: number | null;
}

interface BenchmarkSummaryLeaders {
  totalRuns: number | null;
  bestPass: { rate: number; label: string; hardware: string; hardwareKey?: string } | null;
  bestSpeed: { tps: number; label: string; hardware: string; hardwareKey?: string } | null;
}

interface BenchmarkSummaryResourceLeaders {
  lowestMemory: {
    bytes: number;
    ram: number | null;
    vram: number | null;
    label: string;
    hardware: string;
    hardwareKey?: string;
  } | null;
  bestLatency: { ms: number; label: string; hardware: string; hardwareKey?: string } | null;
  bestTunedGain: BenchmarkTuningGainLeader | null;
}

export interface BenchmarkSummary
  extends BenchmarkSummaryCounts,
    BenchmarkSummaryLeaders,
    BenchmarkSummaryResourceLeaders {
  modelCount: number;
  hardwareCount: number;
  bestOsPass: OsBestPass;
  bestAgentMetrics: AgentBestMetrics;
  engineCount: number;
  quantCount: number;
  tunedCount: number;
  exactTunedCount: number;
}

export interface SummarizeOptions {
  communityKind?: "submissions" | "aggregates";
}

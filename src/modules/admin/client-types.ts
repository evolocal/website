import type {
  AgentMetricsRecord,
  BindingConfidence,
  CategoryScoresRecord,
  LaunchConfigRecord,
  ReasoningMode,
  SpeedMetric,
  SubmissionStatus,
  SubmissionVisibility,
  UserTrustLevel,
} from "@/modules/community/contracts";
import type { FeedbackStatusCounts } from "@/modules/community/feedback-contracts";
import type {
  FeedItemStatus,
  FeedItemType,
  HardwareTier,
  Platform,
  PricingModel,
  SourceTrust,
  SourceType,
  ToolCategoryId,
} from "@/modules/content/contracts";

export interface AdminProfile {
  userId: string;
  githubId: string;
  githubLogin: string;
  displayName: string;
  avatarUrl: string;
}

export interface SourceRef {
  id: number;
  name: string;
}

interface TriageMetaDecision {
  verdict?: "approve" | "maybe" | "reject";
  reason?: string;
}

interface TriageMetaProvenance {
  model?: string;
  at?: string;
}

export type TriageMeta = TriageMetaDecision & TriageMetaProvenance;

interface AdminQueueItemLocalization {
  title_zh: string | null;
  summary_zh: string | null;
  author: string | null;
}

interface AdminQueueItemPublication {
  published_at: string | null;
  approved_at: string | null;
  decided_at: string | null;
}

interface AdminQueueItemReview {
  reject_reason: string | null;
  raw: Record<string, unknown> | null;
}

export interface AdminQueueItemRow
  extends AdminQueueItemLocalization,
    AdminQueueItemPublication,
    AdminQueueItemReview {
  id: number;
  source_id: number;
  source_name: string;
  url: string;
  canonical_url: string;
  title: string;
  excerpt: string;
  item_type: FeedItemType;
  score: number;
  status: FeedItemStatus;
  is_featured: boolean;
  created_at: string;
  updated_at: string;
}

interface AdminBenchmarkSpeed {
  speed_tps: number | null;
  pass_rate: number | null;
}

interface AdminBenchmarkCounts {
  passed: number | null;
  total: number | null;
}

interface AdminBenchmarkReview {
  reject_reason: string | null;
  reviewed_at: string | null;
}

interface AdminBenchmarkAgentExtras {
  category_scores?: CategoryScoresRecord | null;
  agent_id?: string | null;
  agent_metrics?: AgentMetricsRecord | null;
}

interface AdminBenchmarkLaunchExtras {
  launch_config?: LaunchConfigRecord | null;
}

export interface AdminBenchmarkRow
  extends AdminBenchmarkSpeed,
    AdminBenchmarkCounts,
    AdminBenchmarkReview,
    AdminBenchmarkAgentExtras,
    AdminBenchmarkLaunchExtras {
  id: number;
  user_id: string;
  github_login: string;
  trust_level: UserTrustLevel;
  artifact_id: string;
  binding_confidence: BindingConfidence;
  engine: string;
  backend: string;
  suite: string;
  bundle_version: string;
  scorer_version: string;
  reasoning_mode: ReasoningMode;
  speed_metric: SpeedMetric;
  hardware_label: string;
  hardware_class: string;
  visibility: SubmissionVisibility;
  note: string;
  status: SubmissionStatus;
  created_at: string;
}

export interface AdminToolSummaryRow {
  id: number;
  slug: string;
  name: string;
  tagline: string;
  category: ToolCategoryId;
  published: boolean;
  featured: boolean;
  stars: number | null;
  verified_at: string | null;
  updated_at: string;
}

interface AdminToolDetailLinks {
  website_url: string;
  repo_url: string | null;
  repo_full_name: string | null;
  docs_url: string | null;
}

interface AdminToolDetailMetadata {
  hardware_note: string | null;
  stars_fetched_at: string | null;
}

export interface AdminToolDetailRow
  extends AdminToolSummaryRow,
    AdminToolDetailLinks,
    AdminToolDetailMetadata {
  summary: string;
  best_for: string;
  highlights: string[];
  platforms: Platform[];
  license: string;
  is_open_source: boolean;
  pricing: PricingModel;
  hardware: HardwareTier;
  created_at: string;
}

interface AdminSourceEndpoint {
  url: string | null;
  query: string | null;
  home_url: string | null;
}

interface AdminSourceFetchState {
  min_score: number | null;
  last_fetched_at: string | null;
  last_status: string | null;
}

interface AdminSourceDiagnostics {
  last_error: string | null;
  last_item_count: number | null;
  note: string | null;
}

export interface AdminSourceRow
  extends AdminSourceEndpoint,
    AdminSourceFetchState,
    AdminSourceDiagnostics {
  id: number;
  name: string;
  type: SourceType;
  trust: SourceTrust;
  auto_approve: boolean;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface AdminIngestRunRow {
  id: number;
  trigger: "manual" | "cron";
  status: "running" | "ok" | "error";
  started_at: string;
  finished_at: string | null;
  stats: Record<string, unknown> | null;
  error: string | null;
}

export interface AdminGithubAccountRow {
  id: number;
  github_id: string;
  github_login: string;
  enabled: boolean;
  note: string;
  created_at: string;
  updated_at: string;
}

export interface DashboardResponse {
  queueCounts: Record<FeedItemStatus, number>;
  benchmarkCounts: Record<SubmissionStatus, number>;
  feedbackCounts?: FeedbackStatusCounts;
  pendingPreview: AdminQueueItemRow[];
  latestRun: AdminIngestRunRow | null;
  workflowConfigured: boolean;
}

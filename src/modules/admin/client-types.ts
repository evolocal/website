import type {
  BindingConfidence,
  CategoryScoresRecord,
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

export interface TopicRef {
  slug: string;
  name: string;
}

export interface SourceRef {
  id: number;
  name: string;
}

export interface TriageMeta {
  verdict?: "approve" | "maybe" | "reject";
  reason?: string;
  model?: string;
  at?: string;
}

export interface AdminQueueItemRow {
  id: number;
  source_id: number;
  source_name: string;
  url: string;
  canonical_url: string;
  title: string;
  title_zh: string | null;
  excerpt: string;
  summary_zh: string | null;
  author: string | null;
  published_at: string | null;
  item_type: FeedItemType;
  score: number;
  status: FeedItemStatus;
  reject_reason: string | null;
  is_featured: boolean;
  topic_slugs: string[];
  approved_at: string | null;
  decided_at: string | null;
  raw: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface AdminBenchmarkRow {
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
  speed_tps: number | null;
  passed: number | null;
  total: number | null;
  pass_rate: number | null;
  hardware_label: string;
  hardware_class: string;
  visibility: SubmissionVisibility;
  note: string;
  status: SubmissionStatus;
  reject_reason: string | null;
  reviewed_at: string | null;
  created_at: string;
  category_scores?: CategoryScoresRecord | null;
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

export interface AdminToolDetailRow extends AdminToolSummaryRow {
  summary: string;
  best_for: string;
  highlights: string[];
  platforms: Platform[];
  license: string;
  is_open_source: boolean;
  pricing: PricingModel;
  hardware: HardwareTier;
  hardware_note: string | null;
  website_url: string;
  repo_url: string | null;
  repo_full_name: string | null;
  docs_url: string | null;
  stars_fetched_at: string | null;
  topic_slugs: string[];
  created_at: string;
}

export interface AdminTopicSummaryRow {
  id: number;
  slug: string;
  name: string;
  kicker: string;
  published: boolean;
  sort_order: number;
  updated_at: string;
}

export interface AdminTopicDetailRow extends AdminTopicSummaryRow {
  summary: string;
  body: string;
  created_at: string;
}

export interface AdminSourceRow {
  id: number;
  name: string;
  type: SourceType;
  url: string | null;
  query: string | null;
  home_url: string | null;
  trust: SourceTrust;
  auto_approve: boolean;
  enabled: boolean;
  topic_hints: string[];
  min_score: number | null;
  note: string | null;
  last_fetched_at: string | null;
  last_status: string | null;
  last_error: string | null;
  last_item_count: number | null;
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

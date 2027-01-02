import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import type {
  AgentMetricsRecord,
  BindingConfidence,
  CategoryScoresRecord,
  ReasoningMode,
  SpeedMetric,
  SubmissionStatus,
  SubmissionVisibility,
  UserTrustLevel,
} from "@/modules/community/contracts";
import type {
  FeedbackAttachment,
  FeedbackCategory,
  FeedbackSource,
  FeedbackStatus,
} from "@/modules/community/feedback-contracts";
import type { LaunchConfigRecord } from "@/modules/community/launch-config";

import type {
  FeedItemStatus,
  FeedItemType,
  HardwareTier,
  Platform,
  PricingModel,
  SourceTrust,
  SourceType,
} from "@/modules/content/contracts";

const tsvector = customType<{ data: string; driverData: string }>({
  dataType: () => "tsvector",
});

function searchVectors() {
  return {
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      sql`(setweight(to_tsvector('simple', "search_title"), 'A') || setweight(to_tsvector('simple', "search_body"), 'B'))`,
    ),
    searchTitleVector: tsvector("search_title_vector").generatedAlwaysAs(
      sql`to_tsvector('simple', "search_title")`,
    ),
  };
}

const createdAt = timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export const tools = pgTable(
  "tools",
  {
    id: serial("id").primaryKey(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    tagline: text("tagline").notNull(),
    summary: text("summary").notNull(),
    bestFor: text("best_for").notNull(),
    highlights: jsonb("highlights").$type<string[]>().notNull().default([]),
    category: text("category").notNull(),
    platforms: jsonb("platforms").$type<Platform[]>().notNull().default([]),
    license: text("license").notNull(),
    isOpenSource: boolean("is_open_source").notNull(),
    pricing: text("pricing").$type<PricingModel>().notNull(),
    hardware: text("hardware").$type<HardwareTier>().notNull(),
    hardwareNote: text("hardware_note"),
    websiteUrl: text("website_url").notNull(),
    repoUrl: text("repo_url"),
    repoFullName: text("repo_full_name"),
    docsUrl: text("docs_url"),
    stars: integer("stars"),
    starsFetchedAt: timestamp("stars_fetched_at", { withTimezone: true }),
    featured: boolean("featured").notNull().default(false),
    published: boolean("published").notNull().default(true),
    seedManaged: boolean("seed_managed").notNull().default(false),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    searchTitle: text("search_title").notNull().default(""),
    searchBody: text("search_body").notNull().default(""),
    ...searchVectors(),
    createdAt,
    updatedAt,
  },
  (t) => [
    uniqueIndex("tools_slug_idx").on(t.slug),
    index("tools_category_idx").on(t.category),
    index("tools_platforms_idx").using("gin", t.platforms.op("jsonb_path_ops")).where(sql`${t.published} = true`),
    index("tools_search_idx").using("gin", t.searchVector).where(sql`${t.published} = true`),
    check(
      "tools_category_check",
      sql`${t.category} in ('inference', 'chat', 'rag', 'agent', 'image', 'av', 'models', 'resources')`,
    ),
    check("tools_pricing_check", sql`${t.pricing} in ('open', 'free', 'freemium', 'paid')`),
    check("tools_hardware_check", sql`${t.hardware} in ('cpu', 'gpu', 'high-end', 'none')`),
  ],
).enableRLS();

export const sources = pgTable(
  "sources",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    type: text("type").$type<SourceType>().notNull(),
    url: text("url"),
    query: text("query"),
    homeUrl: text("home_url"),
    trust: text("trust").$type<SourceTrust>().notNull(),
    autoApprove: boolean("auto_approve").notNull().default(false),
    enabled: boolean("enabled").notNull().default(true),
    minScore: integer("min_score"),
    note: text("note"),
    lastFetchedAt: timestamp("last_fetched_at", { withTimezone: true }),
    lastStatus: text("last_status"),
    lastError: text("last_error"),
    lastItemCount: integer("last_item_count"),
    createdAt,
    updatedAt,
  },
  (t) => [
    check("sources_type_check", sql`${t.type} in ('rss', 'github_releases', 'hn_query', 'arxiv_query')`),
    check("sources_trust_check", sql`${t.trust} in ('official', 'editorial', 'community')`),
  ],
).enableRLS();

export const feedItems = pgTable(
  "feed_items",
  {
    id: serial("id").primaryKey(),
    sourceId: integer("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    url: text("url").notNull(),
    canonicalUrl: text("canonical_url").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    title: text("title").notNull(),
    titleKey: text("title_key"),
    titleZh: text("title_zh"),
    excerpt: text("excerpt").notNull().default(""),
    summaryZh: text("summary_zh"),
    author: text("author"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    itemType: text("item_type").$type<FeedItemType>().notNull(),
    score: integer("score").notNull().default(0),
    status: text("status").$type<FeedItemStatus>().notNull().default("pending"),
    rejectReason: text("reject_reason"),
    isFeatured: boolean("is_featured").notNull().default(false),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    searchTitle: text("search_title").notNull().default(""),
    searchBody: text("search_body").notNull().default(""),
    ...searchVectors(),
    createdAt,
    updatedAt,
  },
  (t) => [
    uniqueIndex("feed_items_dedupe_key_idx").on(t.dedupeKey),
    uniqueIndex("feed_items_source_external_idx").on(t.sourceId, t.externalId),
    index("feed_items_approved_published_idx")
      .on(t.publishedAt.desc().nullsLast(), t.id.desc())
      .where(sql`${t.status} = 'approved'`),
    index("feed_items_pending_queue_idx")
      .on(t.score.desc(), t.publishedAt.desc().nullsLast(), t.id.desc())
      .where(sql`${t.status} = 'pending'`),
    index("feed_items_status_decided_idx").on(t.status, t.decidedAt.desc().nullsLast(), t.id.desc()),
    index("feed_items_type_idx").on(t.itemType),
    index("feed_items_title_key_idx").on(t.titleKey, t.createdAt).where(sql`${t.titleKey} is not null`),
    index("feed_items_search_idx").using("gin", t.searchVector).where(sql`${t.status} = 'approved'`),
    check(
      "feed_items_type_check",
      sql`${t.itemType} in ('release', 'blog', 'paper', 'news', 'discussion', 'video', 'repo')`,
    ),
    check("feed_items_status_check", sql`${t.status} in ('pending', 'approved', 'rejected', 'archived')`),
  ],
).enableRLS();

export const ingestRuns = pgTable(
  "ingest_runs",
  {
    id: serial("id").primaryKey(),
    trigger: text("trigger").notNull(),
    status: text("status").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    stats: jsonb("stats").$type<Record<string, unknown>>(),
    error: text("error"),
  },
  (t) => [
    check("ingest_runs_trigger_check", sql`${t.trigger} in ('manual', 'cron')`),
    check("ingest_runs_status_check", sql`${t.status} in ('running', 'ok', 'error')`),
  ],
).enableRLS();

export const admins = pgTable(
  "admins",
  {
    id: serial("id").primaryKey(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    createdAt,
  },
  (t) => [uniqueIndex("admins_email_idx").on(t.email)],
).enableRLS();

export const adminGithubAccounts = pgTable(
  "admin_github_accounts",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    githubId: text("github_id").notNull(),
    githubLogin: text("github_login").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    note: text("note").notNull().default(""),
    createdAt,
    updatedAt,
  },
  (t) => [
    uniqueIndex("admin_github_accounts_github_id_idx").on(t.githubId),
    check("admin_github_accounts_github_id_check", sql`char_length(trim(${t.githubId})) > 0`),
    check("admin_github_accounts_github_login_check", sql`char_length(trim(${t.githubLogin})) > 0`),
    check("admin_github_accounts_note_len_check", sql`char_length(${t.note}) <= 280`),
  ],
).enableRLS();

export const userProfiles = pgTable(
  "user_profiles",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    userId: uuid("user_id").notNull().unique(),
    githubId: text("github_id").notNull(),
    githubLogin: text("github_login").notNull(),
    displayName: text("display_name").notNull().default(""),
    avatarUrl: text("avatar_url").notNull().default(""),
    bio: text("bio").notNull().default(""),
    trustLevel: text("trust_level").$type<UserTrustLevel>().notNull().default("standard"),
    createdAt,
    updatedAt,
  },
  (t) => [
    uniqueIndex("user_profiles_github_id_idx").on(t.githubId),
    uniqueIndex("user_profiles_github_login_idx").on(t.githubLogin),
    check("user_profiles_trust_level_check", sql`${t.trustLevel} in ('standard', 'trusted', 'blocked')`),
    check("user_profiles_display_name_len_check", sql`char_length(${t.displayName}) <= 80`),
    check("user_profiles_bio_len_check", sql`char_length(${t.bio}) <= 280`),
  ],
).enableRLS();

export const benchmarkSubmissions = pgTable(
  "benchmark_submissions",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => userProfiles.userId, { onDelete: "cascade" }),
    schemaVersion: text("schema_version").notNull().default("community-submission.v1"),
    artifactId: text("artifact_id").notNull(),
    modelSourceRef: text("model_source_ref").notNull().default(""),
    bindingConfidence: text("binding_confidence")
      .$type<BindingConfidence>()
      .notNull()
      .default("catalog_matched"),
    engine: text("engine").notNull(),
    backend: text("backend").notNull(),
    suite: text("suite").notNull(),
    bundleVersion: text("bundle_version").notNull(),
    scorerVersion: text("scorer_version").notNull(),
    reasoningMode: text("reasoning_mode").$type<ReasoningMode>().notNull(),
    speedMetric: text("speed_metric").$type<SpeedMetric>().notNull(),
    speedTps: doublePrecision("speed_tps"),
    passed: integer("passed"),
    total: integer("total"),
    passRate: doublePrecision("pass_rate"),
    peakMemBytes: bigint("peak_mem_bytes", { mode: "number" }),
    peakGpuMemBytes: bigint("peak_gpu_mem_bytes", { mode: "number" }),
    decodeTps: doublePrecision("decode_tps"),
    outputTps: doublePrecision("output_tps"),
    latencyP50Ms: doublePrecision("latency_p50_ms"),
    latencyP95Ms: doublePrecision("latency_p95_ms"),
    contextSize: integer("context_size"),
    categoryScores: jsonb("category_scores").$type<CategoryScoresRecord | null>(),
    launchConfig: jsonb("launch_config").$type<LaunchConfigRecord | null>(),
    agentId: text("agent_id"),
    agentMetrics: jsonb("agent_metrics").$type<AgentMetricsRecord | null>(),
    hardwareLabel: text("hardware_label").notNull(),
    hardwareClass: text("hardware_class").notNull(),
    sourceManifestSha256: text("source_manifest_sha256").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    visibility: text("visibility").$type<SubmissionVisibility>().notNull().default("public"),
    note: text("note").notNull().default(""),
    noteUpdatedAt: timestamp("note_updated_at", { withTimezone: true }),
    status: text("status").$type<SubmissionStatus>().notNull().default("pending"),
    rejectReason: text("reject_reason"),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (t) => [
    uniqueIndex("benchmark_submissions_idempotency_idx").on(t.userId, t.sourceManifestSha256, t.artifactId),
    index("benchmark_submissions_user_created_idx").on(t.userId, t.createdAt.desc(), t.id.desc()),
    index("benchmark_submissions_approved_artifact_idx")
      .on(t.artifactId, t.hardwareClass, t.createdAt.desc())
      .where(sql`${t.status} = 'approved'`),
    index("benchmark_submissions_pending_idx").on(t.createdAt.desc(), t.id.desc()).where(sql`${t.status} = 'pending'`),
    index("benchmark_submissions_public_verified_idx")
      .on(sql`(coalesce(${t.reviewedAt}, ${t.createdAt})) DESC`, t.id.desc().nullsFirst())
      .where(sql`${t.status} = 'approved' and ${t.suite} <> 'zh-svg-pelican'`),
    index("benchmark_submissions_public_suite_verified_idx")
      .on(t.suite, sql`(coalesce(${t.reviewedAt}, ${t.createdAt})) DESC`, t.id.desc().nullsFirst())
      .where(sql`${t.status} = 'approved' and ${t.suite} <> 'zh-svg-pelican'`),
    index("benchmark_submissions_pelican_verified_idx")
      .on(sql`(coalesce(${t.reviewedAt}, ${t.createdAt})) DESC`, t.id.desc().nullsFirst())
      .where(sql`${t.status} = 'approved' and ${t.suite} = 'zh-svg-pelican'`),
    index("benchmark_submissions_agg_bucket_idx")
      .on(t.artifactId, t.hardwareClass, t.engine, t.backend, t.suite, t.bundleVersion, t.scorerVersion, t.reasoningMode, t.speedMetric, t.agentId)
      .where(
        sql`${t.status} = 'approved' and ${t.bindingConfidence} = 'catalog_matched' and ${t.speedTps} is not null and lower(btrim(${t.hardwareClass})) not in ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware') and lower(btrim(${t.hardwareLabel})) not in ('', 'unknown', 'unknown-hardware', 'unknown_hardware', 'unknown hardware')`,
      ),
    check("benchmark_submissions_binding_check", sql`${t.bindingConfidence} in ('catalog_matched', 'unmatched_local')`),
    check("benchmark_submissions_reasoning_check", sql`${t.reasoningMode} in ('off', 'on')`),
    check("benchmark_submissions_speed_metric_check", sql`${t.speedMetric} in ('decode_tps', 'output_tps')`),
    check("benchmark_submissions_visibility_check", sql`${t.visibility} in ('public', 'anonymous')`),
    check("benchmark_submissions_status_check", sql`${t.status} in ('pending', 'approved', 'rejected', 'withdrawn')`),
    check("benchmark_submissions_note_len_check", sql`char_length(${t.note}) <= 280`),
    check(
      "benchmark_submissions_metrics_nonneg_check",
      sql`coalesce(${t.peakGpuMemBytes}, 0) >= 0 and coalesce(${t.decodeTps}, 0) >= 0 and coalesce(${t.outputTps}, 0) >= 0 and coalesce(${t.latencyP50Ms}, 0) >= 0 and coalesce(${t.latencyP95Ms}, 0) >= 0 and coalesce(${t.contextSize}, 1) >= 1`,
    ),
    check("benchmark_submissions_category_scores_object_check", sql`${t.categoryScores} is null or jsonb_typeof(${t.categoryScores}) = 'object'`),
    check("benchmark_submissions_launch_config_object_check", sql`${t.launchConfig} is null or jsonb_typeof(${t.launchConfig}) = 'object'`),
    check("benchmark_submissions_agent_id_check", sql`${t.agentId} is null or ${t.agentId} ~ '^[a-z0-9][a-z0-9._-]{0,31}$'`),
    check("benchmark_submissions_agent_metrics_object_check", sql`${t.agentMetrics} is null or jsonb_typeof(${t.agentMetrics}) = 'object'`),
    check(
      "benchmark_submissions_agent_v2_only_check",
      sql`${t.suite} <> 'agent-interaction' or (split_part(btrim(${t.bundleVersion}), '.', 1) = '2' and lower(btrim(coalesce(${t.agentMetrics}->>'scenario_id', ''))) <> 'agent-repo-debug-v1' and coalesce(${t.agentMetrics}->>'completion_status', '') in ('completed', 'task_failed') and ${t.passRate} is not null and ${t.passRate} > 0 and ${t.passed} is not null and ${t.passed} > 0 and ${t.total} is not null and ${t.total} > 0)`,
    ),
  ],
).enableRLS();

export const communityAggregatesCache = pgTable(
  "community_aggregates_cache",
  {
    artifactId: text("artifact_id").notNull(),
    hardwareClass: text("hardware_class").notNull(),
    engine: text("engine").notNull(),
    backend: text("backend").notNull(),
    suite: text("suite").notNull(),
    bundleVersion: text("bundle_version").notNull(),
    scorerVersion: text("scorer_version").notNull(),
    reasoningMode: text("reasoning_mode").$type<ReasoningMode>().notNull(),
    speedMetric: text("speed_metric").$type<SpeedMetric>().notNull(),
    agentId: text("agent_id").notNull().default(""),
    contextTier: integer("context_tier").notNull().default(0),
    scenarioId: text("scenario_id").notNull().default(""),
    medianTps: doublePrecision("median_tps").notNull(),
    p25Tps: doublePrecision("p25_tps").notNull(),
    p75Tps: doublePrecision("p75_tps").notNull(),
    medianPassRate: doublePrecision("median_pass_rate"),
    sampleCount: integer("sample_count").notNull(),
    contributorCount: integer("contributor_count").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
    medianPeakMemBytes: doublePrecision("median_peak_mem_bytes"),
    medianPeakGpuMemBytes: doublePrecision("median_peak_gpu_mem_bytes"),
    medianLatencyP50Ms: doublePrecision("median_latency_p50_ms"),
    medianCategoryPassRates: jsonb("median_category_pass_rates").$type<Record<string, number> | null>(),
    recommendedLaunchConfig: jsonb("recommended_launch_config").$type<LaunchConfigRecord | null>(),
    medianAgentMetrics: jsonb("median_agent_metrics").$type<AgentMetricsRecord | null>(),
  },
  (t) => [
    primaryKey({
      name: "community_aggregates_cache_pkey",
      columns: [
        t.artifactId, t.hardwareClass, t.engine, t.backend, t.suite, t.bundleVersion,
        t.scorerVersion, t.reasoningMode, t.speedMetric, t.agentId, t.contextTier, t.scenarioId,
      ],
    }),
    index("community_aggregates_cache_order_idx").on(
      t.sampleCount.desc().nullsFirst(), t.artifactId, t.hardwareClass, t.engine, t.backend, t.suite,
      t.bundleVersion, t.reasoningMode, t.speedMetric, t.agentId, t.contextTier, t.scenarioId, t.scorerVersion,
    ),
    index("community_aggregates_cache_suite_hw_idx").on(
      t.suite, t.hardwareClass, t.medianPassRate.desc().nullsLast(), t.medianTps.desc().nullsLast(),
    ),
    check("community_aggregates_cache_recommended_launch_config_check", sql`${t.recommendedLaunchConfig} is null or jsonb_typeof(${t.recommendedLaunchConfig}) = 'object'`),
    check("community_aggregates_cache_agent_id_check", sql`${t.agentId} = '' or ${t.agentId} ~ '^[a-z0-9][a-z0-9._-]{0,31}$'`),
    check("community_aggregates_cache_context_tier_check", sql`${t.contextTier} >= 0 and (${t.suite} = 'agent-interaction' or ${t.contextTier} = 0)`),
    check(
      "community_aggregates_cache_scenario_id_check",
      sql`char_length(${t.scenarioId}) <= 128 and btrim(${t.scenarioId}) = ${t.scenarioId} and (${t.suite} = 'agent-interaction' or ${t.scenarioId} = '')`,
    ),
    check(
      "community_aggregates_cache_agent_v2_only_check",
      sql`${t.suite} <> 'agent-interaction' or (split_part(btrim(${t.bundleVersion}), '.', 1) = '2' and lower(btrim(${t.scenarioId})) <> 'agent-repo-debug-v1' and coalesce(${t.medianAgentMetrics}->>'completion_status', '') in ('completed', 'task_failed') and ${t.medianPassRate} is not null and ${t.medianPassRate} > 0)`,
    ),
    check("community_aggregates_cache_median_agent_metrics_check", sql`${t.medianAgentMetrics} is null or jsonb_typeof(${t.medianAgentMetrics}) = 'object'`),
  ],
).enableRLS();

export const feedbackTickets = pgTable(
  "feedback_tickets",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => userProfiles.userId, { onDelete: "cascade" }),
    schemaVersion: text("schema_version").notNull().default("feedback-ticket.v1"),
    source: text("source").$type<FeedbackSource>().notNull(),
    category: text("category").$type<FeedbackCategory>().notNull(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    status: text("status").$type<FeedbackStatus>().notNull().default("open"),
    errorCode: text("error_code").notNull().default(""),
    appVersion: text("app_version").notNull().default(""),
    osPlatform: text("os_platform").notNull().default(""),
    hardwareLabel: text("hardware_label").notNull().default(""),
    hardwareClass: text("hardware_class").notNull().default(""),
    diagnostics: jsonb("diagnostics").$type<Record<string, unknown> | null>(),
    attachments: jsonb("attachments")
      .$type<FeedbackAttachment[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    adminReply: text("admin_reply").notNull().default(""),
    adminRepliedAt: timestamp("admin_replied_at", { withTimezone: true }),
    adminRepliedBy: text("admin_replied_by"),
    githubIssueRepo: text("github_issue_repo"),
    githubIssueNumber: integer("github_issue_number"),
    githubIssueUrl: text("github_issue_url"),
    createdAt,
    updatedAt,
  },
  (t) => [
    index("feedback_tickets_user_created_idx").on(t.userId, t.createdAt.desc(), t.id.desc()),
    index("feedback_tickets_status_created_idx").on(t.status, t.createdAt.desc(), t.id.desc()),
    index("feedback_tickets_error_code_created_idx")
      .on(t.errorCode, t.createdAt.desc())
      .where(sql`${t.errorCode} <> ''`),
    check("feedback_tickets_source_check", sql`${t.source} in ('studio', 'cli', 'web')`),
    check(
      "feedback_tickets_category_check",
      sql`${t.category} in ('bug', 'feature', 'model_request', 'other')`,
    ),
    check(
      "feedback_tickets_status_check",
      sql`${t.status} in ('open', 'investigating', 'resolved', 'closed')`,
    ),
    check("feedback_tickets_title_len_check", sql`char_length(trim(${t.title})) between 1 and 140`),
    check("feedback_tickets_description_len_check", sql`char_length(${t.description}) <= 4000`),
    check("feedback_tickets_error_code_len_check", sql`char_length(${t.errorCode}) <= 120`),
    check("feedback_tickets_app_version_len_check", sql`char_length(${t.appVersion}) <= 64`),
    check("feedback_tickets_os_platform_len_check", sql`char_length(${t.osPlatform}) <= 64`),
    check("feedback_tickets_hardware_label_len_check", sql`char_length(${t.hardwareLabel}) <= 160`),
    check("feedback_tickets_hardware_class_len_check", sql`char_length(${t.hardwareClass}) <= 120`),
    check("feedback_tickets_admin_reply_len_check", sql`char_length(${t.adminReply}) <= 2000`),
    check(
      "feedback_tickets_attachments_array_check",
      sql`jsonb_typeof(${t.attachments}) = 'array' and jsonb_array_length(${t.attachments}) <= 3`,
    ),
  ],
).enableRLS();

export const benchmarkSubmissionRateEvents = pgTable(
  "benchmark_submission_rate_events",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => userProfiles.userId, { onDelete: "cascade" }),
    createdAt,
  },
  (t) => [index("benchmark_submission_rate_events_user_created_idx").on(t.userId, t.createdAt.desc())],
).enableRLS();

export const withdrawnSubmissionTombstones = pgTable(
  "withdrawn_submission_tombstones",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => userProfiles.userId, { onDelete: "cascade" }),
    sourceManifestSha256: text("source_manifest_sha256").notNull(),
    artifactId: text("artifact_id").notNull(),
    withdrawnAt: timestamp("withdrawn_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({
      name: "withdrawn_submission_tombstones_pkey",
      columns: [t.userId, t.sourceManifestSha256, t.artifactId],
    }),
  ],
).enableRLS();

export const feedbackRateEvents = pgTable(
  "feedback_rate_events",
  {
    id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => userProfiles.userId, { onDelete: "cascade" }),
    createdAt,
  },
  (t) => [index("feedback_rate_events_user_created_idx").on(t.userId, t.createdAt.desc())],
).enableRLS();

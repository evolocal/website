import { z } from "zod";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import {
  AGENT_ID_RE,
  AGENT_INTERACTION_SUITE,
  parseStrictAgentMetrics,
  type AgentCompletionStatus,
  type AgentDecodeCurvePoint,
  type AgentMetricsRecord,
  type AgentPrefillSource,
  type AgentProtocolMode,
} from "@/modules/community/agent-interaction";
import {
  HARDWARE_ACCELERATORS, HARDWARE_VENDORS, normalizeHardwareChipFamily, type HardwareSpec,
} from "@/modules/community/benchmark-hardware-taxonomy";
import {
  parseStrictLaunchConfig, type LaunchConfigRecord, type LaunchTuningAnswerClass,
  type LaunchTuningMode, type LaunchTuningRecord, type LaunchTuningSource,
} from "@/modules/community/launch-config";
import {
  CATEGORY_SCORE_KEY_RE, MAX_CATEGORY_SCORES, MAX_CATEGORY_TOTAL, OS_OPS_SUITE,
  type CategoryScoreRecord, type CategoryScoresRecord,
} from "@/modules/community/os-ops";
import { hasSecurityOverrideFlag } from "@/modules/community/model-security";
import type {
  BenchmarkModelMetadata, BenchmarkPassCounts, BenchmarkReviewState, BenchmarkSpeedScore,
  BenchmarkSubmissionAgentExtras, BenchmarkSubmissionRecords, BenchmarkSubmitterAttribution,
  CommunityAggregateAgentExtras, CommunityAggregateLatencyStats, CommunityAggregateMedianStats,
  CommunityAggregateTpsDistribution, PublicBenchmarkSvgSubmission, ReportLatencyMetrics,
  ReportMemoryMetrics, ReportThroughputMetrics,
} from "@/modules/community/submission-record-parts";
import { SUPPORTED_SUITE_MAJORS, SVG_SUITE, VISION_SUITE } from "@/modules/community/suites";
import { isAcceptableSvg, MAX_SVG_BYTES } from "@/modules/community/svg-validate";

export {
  AGENT_ID_RE, AGENT_INTERACTION_SUITE, CATEGORY_SCORE_KEY_RE, isAcceptableSvg, MAX_CATEGORY_SCORES,
  MAX_SVG_BYTES, OS_OPS_SUITE, SUPPORTED_SUITE_MAJORS, SVG_SUITE, VISION_SUITE,
  type AgentCompletionStatus, type AgentDecodeCurvePoint, type AgentMetricsRecord, type AgentPrefillSource,
  type AgentProtocolMode, type CategoryScoreRecord, type CategoryScoresRecord, type LaunchConfigRecord,
  type LaunchTuningAnswerClass, type LaunchTuningMode, type LaunchTuningRecord, type LaunchTuningSource,
};

export const COMMUNITY_SUBMISSION_SCHEMA_VERSION = "community-submission.v1" as const;

export const USER_TRUST_LEVELS = ["standard", "trusted", "blocked"] as const;
export type UserTrustLevel = (typeof USER_TRUST_LEVELS)[number];

export const SUBMISSION_VISIBILITIES = ["public", "anonymous"] as const;
export type SubmissionVisibility = (typeof SUBMISSION_VISIBILITIES)[number];

export const SUBMISSION_STATUSES = ["pending", "approved", "rejected", "withdrawn"] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const BINDING_CONFIDENCES = ["catalog_matched", "unmatched_local"] as const;
export type BindingConfidence = (typeof BINDING_CONFIDENCES)[number];

export const REASONING_MODES = ["off", "on"] as const;
export type ReasoningMode = (typeof REASONING_MODES)[number];

export const SPEED_METRICS = ["decode_tps", "output_tps"] as const;
export type SpeedMetric = (typeof SPEED_METRICS)[number];

export const SUPPORTED_SCORER_VERSIONS = ["phase2.v3", "phase2.v2", "phase2.v1"] as const;

export const MAX_SVG_OUTPUTS = 4;

const ENGINE_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const BACKEND_RE = /^[a-z0-9][a-z0-9._-]{0,31}(?:(?:, |[/+|])[a-z0-9][a-z0-9._-]{0,31}){0,5}$/;
const HARDWARE_CLASS_RE = /^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u;
const PASS_RATE_TOLERANCE = 1e-4 + 1e-12;
const SPEED_ABS_TOLERANCE = 1e-3;
const SPEED_REL_TOLERANCE = 1e-4;

function normalizeBackendInput(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s*,\s*/g, ", ")
    .replace(/\s*([/+|])\s*/g, "$1");
}

function isConsistentSpeed(speedTps: number, metricTps: number): boolean {
  const tolerance = Math.max(SPEED_ABS_TOLERANCE, Math.abs(speedTps) * SPEED_REL_TOLERANCE);
  return Math.abs(speedTps - metricTps) <= tolerance;
}

const svgOutputSchema = z.object({
  case_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/),
  svg: z.string().refine(isAcceptableSvg),
});

const categoryScoreSchema = z
  .object({
    passed: z.number().int().min(0).max(MAX_CATEGORY_TOTAL),
    total: z.number().int().min(1).max(MAX_CATEGORY_TOTAL),
    pass_rate: z.number().finite().min(0).max(1),
  })
  .superRefine((entry, ctx) => {
    if (entry.passed > entry.total) {
      ctx.addIssue({ code: "custom", path: ["passed"], message: "passed_exceeds_total" });
      return;
    }
    if (Math.abs(entry.pass_rate - entry.passed / entry.total) > PASS_RATE_TOLERANCE) {
      ctx.addIssue({ code: "custom", path: ["pass_rate"], message: "invalid_category_pass_rate" });
    }
  });

const categoryScoresSchema = z
  .unknown()
  .optional()
  .transform((raw, ctx): CategoryScoresRecord | null => {
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== "object" || Array.isArray(raw)) {
      ctx.addIssue({ code: "custom", message: "invalid_category_scores" });
      return z.NEVER;
    }
    const entries: Array<[string, unknown]> = Object.entries(raw);
    if (entries.length === 0) return null;
    if (entries.length > MAX_CATEGORY_SCORES) {
      ctx.addIssue({ code: "custom", message: "too_many_category_scores" });
      return z.NEVER;
    }
    const parsed: Array<[string, CategoryScoreRecord]> = [];
    for (const [key, value] of entries) {
      if (!CATEGORY_SCORE_KEY_RE.test(key)) {
        ctx.addIssue({ code: "custom", path: [key], message: "invalid_category_score_key" });
        return z.NEVER;
      }
      const res = categoryScoreSchema.safeParse(value);
      if (!res.success) {
        for (const issue of res.error.issues) {
          ctx.addIssue({ ...issue, path: [key, ...issue.path] });
        }
        return z.NEVER;
      }
      parsed.push([key, res.data]);
    }
    return Object.fromEntries(parsed);
  });

function trimmedNoNul(max: number, min = 0) {
  const base = min > 0 ? z.string().trim().min(min).max(max) : z.string().trim().max(max);
  return base.refine((v) => !v.includes("\u0000"), { message: "nul_byte_not_allowed" });
}

const communitySubmissionObjectSchema = z
  .object({
    schema_version: z.literal(COMMUNITY_SUBMISSION_SCHEMA_VERSION),
    source_manifest_sha256: z.string().regex(/^[a-f0-9]{64}$/),
    artifact_id: trimmedNoNul(160, 1),
    model_source_ref: trimmedNoNul(320).optional().default(""),
    model_title: trimmedNoNul(160).optional().default(""),
    model_quantization: trimmedNoNul(64).optional().default(""),
    model_publisher: trimmedNoNul(120).optional().default(""),
    binding_confidence: z.enum(BINDING_CONFIDENCES).optional().default("catalog_matched"),
    engine: z
      .string()
      .trim()
      .transform((v) => v.toLowerCase())
      .pipe(z.string().min(1).max(64).regex(ENGINE_RE)),
    backend: z
      .string()
      .transform(normalizeBackendInput)
      .pipe(z.string().min(1).max(64).regex(BACKEND_RE)),
    suite: trimmedNoNul(64, 1),
    bundle_version: trimmedNoNul(32, 1),
    scorer_version: z.string().trim().pipe(z.enum(SUPPORTED_SCORER_VERSIONS)),
    reasoning_mode: z.enum(REASONING_MODES),
    speed_metric: z.enum(SPEED_METRICS),
    speed_tps: z.number().finite().min(0.0001).max(100000).nullable(),
    passed: z.number().int().min(0).max(100000).nullable(),
    total: z.number().int().min(1).max(100000).nullable(),
    pass_rate: z.number().finite().min(0).max(1).nullable(),
    peak_mem_bytes: z.number().int().min(0).nullable(),
    peak_gpu_mem_bytes: z.number().int().min(0).nullable().optional().default(null),
    decode_tps: z.number().finite().min(0.0001).max(100000).nullable().optional().default(null),
    output_tps: z.number().finite().min(0.0001).max(100000).nullable().optional().default(null),
    latency_p50_ms: z.number().finite().min(0).max(86_400_000).nullable().optional().default(null),
    latency_p95_ms: z.number().finite().min(0).max(86_400_000).nullable().optional().default(null),
    context_size: z.number().int().min(1).max(10_000_000).nullable().optional().default(null),
    hardware_label: trimmedNoNul(160, 1),
    hardware_class: z
      .string()
      .trim()
      .transform((v) => v.toLowerCase())
      .pipe(z.string().min(1).max(120).regex(HARDWARE_CLASS_RE)),
    hardware_spec: z
      .object({
        vendor: z.enum(HARDWARE_VENDORS),
        accelerator: z.enum(HARDWARE_ACCELERATORS),
        chip_family: trimmedNoNul(64).nullable().optional(),
        ram_gb: z.number().finite().gt(0).max(65536).nullable().optional(),
        vram_gb: z.number().finite().gt(0).max(65536).nullable().optional(),
      })
      .transform((spec) => ({
        vendor: spec.vendor,
        accelerator: spec.accelerator,
        ...(spec.chip_family !== undefined
          ? { chip_family: normalizeHardwareChipFamily(spec.chip_family, spec.vendor) }
          : {}),
        ...(spec.ram_gb !== undefined
          ? { ram_gb: spec.ram_gb === null ? null : Math.round(spec.ram_gb * 10) / 10 }
          : {}),
        ...(spec.vram_gb !== undefined
          ? { vram_gb: spec.vram_gb === null ? null : Math.round(spec.vram_gb * 10) / 10 }
          : {}),
      }))
      .nullable()
      .optional(),
    visibility: z.enum(SUBMISSION_VISIBILITIES).optional().default("public"),
    note: trimmedNoNul(280).optional().default(""),
    svg_outputs: z.array(svgOutputSchema).max(MAX_SVG_OUTPUTS).optional().default([]),
    category_scores: categoryScoresSchema,
    launch_config: z
      .unknown()
      .optional()
      .transform((val, ctx) => {
        try {
          return parseStrictLaunchConfig(val);
        } catch (err) {
          ctx.addIssue({
            code: "custom",
            message: err instanceof Error ? err.message : "invalid_launch_config",
          });
          return z.NEVER;
        }
      }),
    agent_id: z
      .unknown()
      .optional()
      .transform((val, ctx): string | null => {
        if (val === undefined || val === null) return null;
        if (typeof val !== "string" || !AGENT_ID_RE.test(val)) {
          ctx.addIssue({ code: "custom", message: "invalid_agent_id" });
          return z.NEVER;
        }
        return val;
      }),
    agent_metrics: z
      .unknown()
      .optional()
      .transform((val, ctx): AgentMetricsRecord | null => {
        if (val === undefined || val === null) return null;
        try {
          return parseStrictAgentMetrics(val);
        } catch (err) {
          ctx.addIssue({
            code: "custom",
            message: err instanceof Error ? err.message : "invalid_agent_metrics",
          });
          return z.NEVER;
        }
      }),
  })
  .superRefine((val, ctx) => {
    const wantMajor = SUPPORTED_SUITE_MAJORS[val.suite];
    if (!wantMajor || val.bundle_version.split(".")[0] !== wantMajor) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["bundle_version"],
        message: "unsupported_suite_or_bundle_version",
      });
    }
    const hasPassed = val.passed !== null;
    const hasTotal = val.total !== null;
    const hasPassRate = val.pass_rate !== null;
    if (hasPassed !== hasTotal || hasTotal !== hasPassRate) {
      ctx.addIssue({ code: "custom", path: ["pass_rate"], message: "inconsistent_quality_metrics" });
    } else if (val.passed !== null && val.total !== null && val.pass_rate !== null) {
      if (val.passed > val.total) {
        ctx.addIssue({ code: "custom", path: ["passed"], message: "invalid_passed" });
      } else if (Math.abs(val.pass_rate - val.passed / val.total) > PASS_RATE_TOLERANCE) {
        ctx.addIssue({ code: "custom", path: ["pass_rate"], message: "invalid_pass_rate" });
      }
    } else if (val.category_scores !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["category_scores"],
        message: "category_scores_require_quality",
      });
    }
    if (
      val.latency_p50_ms !== null &&
      val.latency_p95_ms !== null &&
      val.latency_p95_ms < val.latency_p50_ms
    ) {
      ctx.addIssue({ code: "custom", path: ["latency_p95_ms"], message: "invalid_latency_p95_ms" });
    }
    const metricTps = val.speed_metric === "decode_tps" ? val.decode_tps : val.output_tps;
    if (val.speed_tps !== null && metricTps !== null && !isConsistentSpeed(val.speed_tps, metricTps)) {
      ctx.addIssue({ code: "custom", path: ["speed_tps"], message: "inconsistent_speed_tps" });
    }
    if (val.svg_outputs.length > 0 && val.suite !== SVG_SUITE) {
      ctx.addIssue({ code: "custom", path: ["svg_outputs"], message: "svg_outputs_not_allowed" });
    }
    if (new Set(val.svg_outputs.map((o) => o.case_id)).size !== val.svg_outputs.length) {
      ctx.addIssue({ code: "custom", path: ["svg_outputs"], message: "invalid_svg_outputs" });
    }
    if (val.suite === AGENT_INTERACTION_SUITE) {
      if (val.agent_id === null) {
        ctx.addIssue({ code: "custom", path: ["agent_id"], message: "missing_agent_id" });
      }
      if (val.agent_metrics === null) {
        ctx.addIssue({ code: "custom", path: ["agent_metrics"], message: "missing_agent_metrics" });
      }
      if (
        val.agent_id !== null &&
        val.agent_metrics !== null &&
        val.agent_metrics.agent_id !== val.agent_id
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["agent_metrics", "agent_id"],
          message: "inconsistent_agent_id",
        });
      }
    } else if (val.agent_id !== null || val.agent_metrics !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["agent_metrics"],
        message: "agent_metrics_not_allowed",
      });
    }
  });

export const communitySubmissionInputSchema = z
  .unknown()
  .refine((raw) => !hasSecurityOverrideFlag(raw), { message: "security_override_not_allowed" })
  .pipe(communitySubmissionObjectSchema);

export type CommunitySubmissionInput = z.infer<typeof communitySubmissionInputSchema>;

export interface UserProfileRecord {
  id: number;
  user_id: string;
  github_id: string;
  github_login: string;
  display_name: string;
  avatar_url: string;
  bio: string;
  trust_level: UserTrustLevel;
  created_at: string;
  updated_at: string;
}

export interface PublicUserProfile {
  github_login: string;
  display_name: string;
  avatar_url: string;
  bio: string;
  created_at: string;
}

export interface ReportMetrics
  extends ReportMemoryMetrics,
    ReportThroughputMetrics,
    ReportLatencyMetrics {
  context_size: number | null;
}

export interface MyBenchmarkSubmission
  extends ReportMetrics,
    BenchmarkSpeedScore,
    BenchmarkPassCounts,
    BenchmarkReviewState,
    BenchmarkSubmissionRecords,
    BenchmarkSubmissionAgentExtras {
  id: number;
  artifact_id: string;
  engine: string;
  backend: string;
  suite: string;
  bundle_version: string;
  scorer_version: string;
  reasoning_mode: ReasoningMode;
  speed_metric: SpeedMetric;
  hardware_label: string;
  hardware_class: string;
  binding_confidence: BindingConfidence;
  visibility: SubmissionVisibility;
  note: string;
  status: SubmissionStatus;
  created_at: string;
}

export interface PublicBenchmarkSubmission
  extends ReportMetrics,
    BenchmarkSpeedScore,
    BenchmarkPassCounts,
    BenchmarkSubmitterAttribution,
    BenchmarkModelMetadata,
    BenchmarkSubmissionRecords,
    BenchmarkSubmissionAgentExtras {
  id: number;
  artifact_id: string;
  engine: string;
  backend: string;
  suite: string;
  bundle_version: string;
  scorer_version: string;
  reasoning_mode: ReasoningMode;
  speed_metric: SpeedMetric;
  hardware_label: string;
  hardware_class: string;
  hardware_spec?: HardwareSpec | null;
  visibility: SubmissionVisibility;
  verified_at: string;
  created_at: string;
}

export interface PublicCommunityAggregate
  extends CommunityAggregateTpsDistribution,
    CommunityAggregateMedianStats,
    CommunityAggregateLatencyStats,
    CommunityAggregateAgentExtras {
  artifact_id: string;
  hardware_class: string;
  engine: string;
  backend: string;
  suite: string;
  bundle_version: string;
  scorer_version: string;
  reasoning_mode: ReasoningMode;
  speed_metric: SpeedMetric;
  sample_count: number;
  contributor_count: number;
  updated_at: string;
}

export const SUBMISSION_STATUS_LABEL: Record<SubmissionStatus, string> = {
  pending: "待核实",
  approved: "已收录",
  rejected: "未通过",
  withdrawn: "已撤回",
};

export const SUBMISSION_STATUS_LABEL_EN: Record<SubmissionStatus, string> = {
  pending: "Pending",
  approved: "Published",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
};

export function getSubmissionStatusLabel(
  status: SubmissionStatus,
  locale: Locale = DEFAULT_LOCALE,
): string {
  return locale === "zh" ? SUBMISSION_STATUS_LABEL[status] : SUBMISSION_STATUS_LABEL_EN[status];
}

export const SUBMISSION_VISIBILITY_LABEL: Record<SubmissionVisibility, string> = {
  public: "公开署名",
  anonymous: "匿名上榜",
};

export const SUBMISSION_VISIBILITY_LABEL_EN: Record<SubmissionVisibility, string> = {
  public: "Public attribution",
  anonymous: "Anonymous",
};

export function getSubmissionVisibilityLabel(
  visibility: SubmissionVisibility,
  locale: Locale = DEFAULT_LOCALE,
): string {
  return locale === "zh"
    ? SUBMISSION_VISIBILITY_LABEL[visibility]
    : SUBMISSION_VISIBILITY_LABEL_EN[visibility];
}

export interface PublicBenchmarkSvg
  extends BenchmarkSubmitterAttribution,
    BenchmarkModelMetadata,
    PublicBenchmarkSvgSubmission {
  submission_id: number;
  case_id: string;
  svg: string;
  artifact_id: string;
  engine: string;
  backend: string;
  bundle_version: string;
  reasoning_mode: ReasoningMode;
  speed_metric: SpeedMetric;
  hardware_label: string;
  hardware_class: string;
  verified_at: string;
}

import { z } from "zod";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import {
  CATEGORY_SCORE_KEY_RE,
  MAX_CATEGORY_SCORES,
  MAX_CATEGORY_TOTAL,
  OS_OPS_SUITE,
  type CategoryScoreRecord,
  type CategoryScoresRecord,
} from "@/modules/community/os-ops";
import { SUPPORTED_SUITE_MAJORS, SVG_SUITE } from "@/modules/community/suites";

export {
  CATEGORY_SCORE_KEY_RE,
  MAX_CATEGORY_SCORES,
  OS_OPS_SUITE,
  SUPPORTED_SUITE_MAJORS,
  SVG_SUITE,
  type CategoryScoreRecord,
  type CategoryScoresRecord,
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
export const MAX_SVG_BYTES = 64 * 1024;

const SVG_OPEN_TAG_RE = /<(?:[A-Za-z_][\w.-]*:)?svg[\s>/]/i;
const SVG_FORBIDDEN_DECL_RE = /<!\s*(?:DOCTYPE|ENTITY)\b/i;

export function isAcceptableSvg(svg: string): boolean {
  return (
    svg.trim().length > 0 &&
    new TextEncoder().encode(svg).byteLength <= MAX_SVG_BYTES &&
    SVG_OPEN_TAG_RE.test(svg) &&
    !SVG_FORBIDDEN_DECL_RE.test(svg)
  );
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
  .refine((entry) => entry.passed <= entry.total, {
    path: ["passed"],
    message: "passed_exceeds_total",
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
    const entries = Object.entries(raw as Record<string, unknown>);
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

export const communitySubmissionInputSchema = z
  .object({
    schema_version: z.literal(COMMUNITY_SUBMISSION_SCHEMA_VERSION),
    source_manifest_sha256: z.string().regex(/^[a-f0-9]{64}$/),
    artifact_id: z.string().trim().min(1).max(160),
    model_source_ref: z.string().trim().max(320).optional().default(""),
    model_title: z.string().trim().max(160).optional().default(""),
    model_quantization: z.string().trim().max(64).optional().default(""),
    model_publisher: z.string().trim().max(120).optional().default(""),
    binding_confidence: z.enum(BINDING_CONFIDENCES).optional().default("catalog_matched"),
    engine: z.string().trim().min(1).max(64),
    backend: z.string().trim().min(1).max(64),
    suite: z.string().trim().min(1).max(64),
    bundle_version: z.string().trim().min(1).max(32),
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
    hardware_label: z.string().trim().min(1).max(160),
    hardware_class: z.string().trim().min(1).max(120),
    visibility: z.enum(SUBMISSION_VISIBILITIES).optional().default("public"),
    note: z.string().trim().max(280).optional().default(""),
    svg_outputs: z.array(svgOutputSchema).max(MAX_SVG_OUTPUTS).optional().default([]),
    category_scores: categoryScoresSchema,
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
    if (val.svg_outputs.length > 0 && val.suite !== SVG_SUITE) {
      ctx.addIssue({ code: "custom", path: ["svg_outputs"], message: "svg_outputs_not_allowed" });
    }
    if (new Set(val.svg_outputs.map((o) => o.case_id)).size !== val.svg_outputs.length) {
      ctx.addIssue({ code: "custom", path: ["svg_outputs"], message: "invalid_svg_outputs" });
    }
  });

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

export interface ReportMetrics {
  peak_mem_bytes: number | null;
  peak_gpu_mem_bytes: number | null;
  decode_tps: number | null;
  output_tps: number | null;
  latency_p50_ms: number | null;
  latency_p95_ms: number | null;
  context_size: number | null;
}

export interface MyBenchmarkSubmission extends ReportMetrics {
  id: number;
  artifact_id: string;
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
  binding_confidence: BindingConfidence;
  visibility: SubmissionVisibility;
  note: string;
  note_updated_at: string | null;
  status: SubmissionStatus;
  reject_reason: string | null;
  reviewed_at: string | null;
  created_at: string;
  category_scores?: CategoryScoresRecord | null;
}

export interface PublicBenchmarkSubmission extends ReportMetrics {
  id: number;
  artifact_id: string;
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
  submitter_login: string | null;
  submitter_avatar_url: string | null;
  verified_at: string;
  created_at: string;
  model_title?: string | null;
  model_quantization?: string | null;
  model_publisher?: string | null;
  category_scores?: CategoryScoresRecord | null;
}

export interface PublicCommunityAggregate {
  artifact_id: string;
  hardware_class: string;
  engine: string;
  backend: string;
  suite: string;
  bundle_version: string;
  scorer_version: string;
  reasoning_mode: ReasoningMode;
  speed_metric: SpeedMetric;
  median_tps: number | null;
  p25_tps: number | null;
  p75_tps: number | null;
  median_pass_rate: number | null;
  sample_count: number;
  contributor_count: number;
  updated_at: string;
  median_peak_mem_bytes: number | null;
  median_peak_gpu_mem_bytes: number | null;
  median_latency_p50_ms: number | null;
  median_category_pass_rates?: Record<string, number> | null;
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

export interface PublicBenchmarkSvg {
  submission_id: number;
  case_id: string;
  svg: string;
  artifact_id: string;
  engine: string;
  backend: string;
  bundle_version: string;
  reasoning_mode: ReasoningMode;
  speed_metric: SpeedMetric;
  speed_tps: number | null;
  hardware_label: string;
  hardware_class: string;
  submitter_login: string | null;
  submitter_avatar_url: string | null;
  verified_at: string;
  model_title?: string | null;
  model_quantization?: string | null;
  model_publisher?: string | null;
  category_scores?: CategoryScoresRecord | null;
}

import { z } from "zod";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { localizePath } from "@/lib/i18n/routing";
import {
  FEEDBACK_ADMIN_REPLY_MAX_LEN,
  FEEDBACK_APP_VERSION_MAX_LEN,
  FEEDBACK_ATTACHMENT_CONTENT_TYPES,
  FEEDBACK_ATTACHMENTS_BUCKET,
  FEEDBACK_CATEGORIES,
  FEEDBACK_DESCRIPTION_MAX_LEN,
  FEEDBACK_ERROR_CODE_MAX_LEN,
  FEEDBACK_GITHUB_REPOS,
  FEEDBACK_HARDWARE_CLASS_MAX_LEN,
  FEEDBACK_HARDWARE_LABEL_MAX_LEN,
  FEEDBACK_MAX_BODY_BYTES,
  FEEDBACK_MAX_TICKETS_PER_HOUR,
  FEEDBACK_OS_PLATFORM_MAX_LEN,
  FEEDBACK_SOURCES,
  FEEDBACK_STATUSES,
  FEEDBACK_TICKET_SCHEMA_VERSION,
  FEEDBACK_TITLE_MAX_LEN,
  MAX_FEEDBACK_ATTACHMENT_BYTES,
  MAX_FEEDBACK_ATTACHMENT_FILENAME_LEN,
  MAX_FEEDBACK_ATTACHMENTS,
  MAX_FEEDBACK_MULTIPART_BYTES,
  codePointLength,
  defaultGitHubRepoForSource,
  sanitizeMultiline as sanitizeMultilineText,
  sanitizeSingleLine as sanitizeSingleLineText,
  type FeedbackAttachment,
  type FeedbackAttachmentContentType,
  type FeedbackCategory,
  type FeedbackGitHubRepo,
  type FeedbackSource,
  type FeedbackStatus,
} from "../../../supabase/functions/_shared/contracts/feedback.ts";

export {
  FEEDBACK_ADMIN_REPLY_MAX_LEN,
  FEEDBACK_APP_VERSION_MAX_LEN,
  FEEDBACK_ATTACHMENT_CONTENT_TYPES,
  FEEDBACK_ATTACHMENTS_BUCKET,
  FEEDBACK_CATEGORIES,
  FEEDBACK_DESCRIPTION_MAX_LEN,
  FEEDBACK_ERROR_CODE_MAX_LEN,
  FEEDBACK_GITHUB_REPOS,
  FEEDBACK_HARDWARE_CLASS_MAX_LEN,
  FEEDBACK_HARDWARE_LABEL_MAX_LEN,
  FEEDBACK_MAX_BODY_BYTES,
  FEEDBACK_MAX_TICKETS_PER_HOUR,
  FEEDBACK_OS_PLATFORM_MAX_LEN,
  FEEDBACK_SOURCES,
  FEEDBACK_STATUSES,
  FEEDBACK_TICKET_SCHEMA_VERSION,
  FEEDBACK_TITLE_MAX_LEN,
  MAX_FEEDBACK_ATTACHMENT_BYTES,
  MAX_FEEDBACK_ATTACHMENT_FILENAME_LEN,
  MAX_FEEDBACK_ATTACHMENTS,
  MAX_FEEDBACK_MULTIPART_BYTES,
  codePointLength,
  defaultGitHubRepoForSource,
  sanitizeMultilineText,
  sanitizeSingleLineText,
  type FeedbackAttachment,
  type FeedbackAttachmentContentType,
  type FeedbackCategory,
  type FeedbackGitHubRepo,
  type FeedbackSource,
  type FeedbackStatus,
};

export const FEEDBACK_CATEGORY_LABEL: Record<FeedbackCategory, string> = {
  bug: "Bug 反馈",
  feature: "功能建议",
  model_request: "模型或引擎需求",
  other: "其他",
};

export const FEEDBACK_CATEGORY_LABEL_EN: Record<FeedbackCategory, string> = {
  bug: "Bug report",
  feature: "Feature request",
  model_request: "Model or engine request",
  other: "Other",
};

export function getFeedbackCategoryLabel(
  category: FeedbackCategory,
  locale: Locale = DEFAULT_LOCALE,
): string {
  return locale === "zh" ? FEEDBACK_CATEGORY_LABEL[category] : FEEDBACK_CATEGORY_LABEL_EN[category];
}

export const FEEDBACK_STATUS_LABEL: Record<FeedbackStatus, string> = {
  open: "待排查",
  investigating: "排查中",
  resolved: "已解决",
  closed: "已关闭",
};

export const FEEDBACK_STATUS_LABEL_EN: Record<FeedbackStatus, string> = {
  open: "Open",
  investigating: "Investigating",
  resolved: "Resolved",
  closed: "Closed",
};

export function getFeedbackStatusLabel(
  status: FeedbackStatus,
  locale: Locale = DEFAULT_LOCALE,
): string {
  return locale === "zh" ? FEEDBACK_STATUS_LABEL[status] : FEEDBACK_STATUS_LABEL_EN[status];
}

export const FEEDBACK_SOURCE_LABEL: Record<FeedbackSource, string> = {
  studio: "Studio",
  cli: "CLI",
  web: "网页",
};

export const FEEDBACK_SOURCE_LABEL_EN: Record<FeedbackSource, string> = {
  studio: "Studio",
  cli: "CLI",
  web: "Web",
};

export function getFeedbackSourceLabel(
  source: FeedbackSource,
  locale: Locale = DEFAULT_LOCALE,
): string {
  return locale === "zh" ? FEEDBACK_SOURCE_LABEL[source] : FEEDBACK_SOURCE_LABEL_EN[source];
}

const ME_FEEDBACK_HASH_RE = /^#feedback-\d+$/;

export function resolveMeSignInNextPath(hash: string, locale: Locale = DEFAULT_LOCALE): string {
  const basePath = localizePath("/me", locale);
  return ME_FEEDBACK_HASH_RE.test(hash) ? `${basePath}${hash}` : basePath;
}

const singleLineOptional = (maxLen: number) =>
  z
    .string()
    .transform(sanitizeSingleLineText)
    .refine((value) => codePointLength(value) <= maxLen, { message: "too_long" })
    .optional()
    .default("");

export const feedbackTicketInputSchema = z.object({
  schema_version: z.literal(FEEDBACK_TICKET_SCHEMA_VERSION),
  source: z.enum(FEEDBACK_SOURCES),
  category: z.enum(FEEDBACK_CATEGORIES),
  title: z
    .string()
    .transform(sanitizeSingleLineText)
    .refine(
      (value) => {
        const len = codePointLength(value);
        return len >= 1 && len <= FEEDBACK_TITLE_MAX_LEN;
      },
      { message: "invalid_title_length" },
    ),
  description: z
    .string()
    .transform(sanitizeMultilineText)
    .refine((value) => codePointLength(value) <= FEEDBACK_DESCRIPTION_MAX_LEN, {
      message: "too_long",
    })
    .optional()
    .default(""),
  error_code: singleLineOptional(FEEDBACK_ERROR_CODE_MAX_LEN),
  app_version: singleLineOptional(FEEDBACK_APP_VERSION_MAX_LEN),
  os_platform: singleLineOptional(FEEDBACK_OS_PLATFORM_MAX_LEN),
  hardware_label: singleLineOptional(FEEDBACK_HARDWARE_LABEL_MAX_LEN),
  hardware_class: singleLineOptional(FEEDBACK_HARDWARE_CLASS_MAX_LEN),
  diagnostics: z.record(z.string(), z.unknown()).nullable().optional().default(null),
});

export type FeedbackTicketInput = z.infer<typeof feedbackTicketInputSchema>;

export const feedbackAttachmentSchema = z.object({
  path: z.string().min(1),
  filename: z.string().min(1).max(MAX_FEEDBACK_ATTACHMENT_FILENAME_LEN),
  content_type: z.enum(FEEDBACK_ATTACHMENT_CONTENT_TYPES),
  size_bytes: z.number().int().positive().max(MAX_FEEDBACK_ATTACHMENT_BYTES),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
});

function isSafeWorkspaceUrl(value: string): boolean {
  if (!value || /[\u0000-\u0020\u007F]/.test(value)) return false;
  if (value.startsWith("/")) {
    return !value.startsWith("//") && !value.startsWith("/\\");
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export const feedbackSubmitResultSchema = z.object({
  outcome: z.literal("created"),
  ticket_id: z.number().int().positive(),
  status: z.enum(FEEDBACK_STATUSES),
  workspace_url: z.string().refine(isSafeWorkspaceUrl, { message: "invalid_workspace_url" }),
  attachments_count: z.number().int().min(0).max(MAX_FEEDBACK_ATTACHMENTS).optional(),
});

export type FeedbackSubmitResult = z.infer<typeof feedbackSubmitResultSchema>;

export const myFeedbackTicketSchema = z.object({
  id: z.number().int().positive(),
  schema_version: z.string(),
  source: z.enum(FEEDBACK_SOURCES),
  category: z.enum(FEEDBACK_CATEGORIES),
  title: z.string(),
  description: z.string(),
  status: z.enum(FEEDBACK_STATUSES),
  error_code: z.string(),
  app_version: z.string(),
  os_platform: z.string(),
  hardware_label: z.string(),
  hardware_class: z.string(),
  diagnostics: z.record(z.string(), z.unknown()).nullable(),
  attachments: z.array(feedbackAttachmentSchema).max(MAX_FEEDBACK_ATTACHMENTS).default([]),
  admin_reply: z.string(),
  admin_replied_at: z.string().nullable(),
  admin_replied_by: z.string().nullable(),
  github_issue_repo: z.string().nullable(),
  github_issue_number: z.number().int().positive().nullable(),
  github_issue_url: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export type MyFeedbackTicket = z.infer<typeof myFeedbackTicketSchema>;

export interface AdminFeedbackTicket extends MyFeedbackTicket {
  user_id: string;
  github_login: string;
  avatar_url: string;
}

export type FeedbackStatusCounts = Record<FeedbackStatus, number>;

export interface AdminFeedbackDraft {
  status: FeedbackStatus;
  adminReply: string;
  githubIssueUrl: string;
}

export interface AdminFeedbackUpdatePatch {
  id: number;
  status?: FeedbackStatus;
  adminReply?: string;
  githubIssueUrl?: string;
}

export function buildAdminFeedbackPatch(
  item: Pick<AdminFeedbackTicket, "id" | "status" | "admin_reply" | "github_issue_url">,
  draft: AdminFeedbackDraft,
): AdminFeedbackUpdatePatch | null {
  const patch: AdminFeedbackUpdatePatch = { id: item.id };
  let changed = false;

  if (draft.status !== item.status) {
    patch.status = draft.status;
    changed = true;
  }

  const normalizedReply = draft.adminReply.replace(/\r\n?/g, "\n").trim();
  if (normalizedReply !== item.admin_reply) {
    patch.adminReply = normalizedReply;
    changed = true;
  }

  const normalizedIssueUrl = draft.githubIssueUrl.trim();
  if (normalizedIssueUrl !== (item.github_issue_url ?? "")) {
    patch.githubIssueUrl = normalizedIssueUrl;
    changed = true;
  }

  return changed ? patch : null;
}

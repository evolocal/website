import { z } from "zod";

export const FEEDBACK_TICKET_SCHEMA_VERSION = "feedback-ticket.v1" as const;

export const FEEDBACK_SOURCES = ["studio", "cli", "web"] as const;
export type FeedbackSource = (typeof FEEDBACK_SOURCES)[number];

export const FEEDBACK_CATEGORIES = ["bug", "feature", "model_request", "other"] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export const FEEDBACK_STATUSES = ["open", "investigating", "resolved", "closed"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const FEEDBACK_GITHUB_REPOS = ["sunny0826/inferyard", "local-ai-club/website"] as const;
export type FeedbackGitHubRepo = (typeof FEEDBACK_GITHUB_REPOS)[number];

export const FEEDBACK_MAX_BODY_BYTES = 64 * 1024;
export const FEEDBACK_MAX_TICKETS_PER_HOUR = 10;

export const FEEDBACK_TITLE_MAX_LEN = 140;
export const FEEDBACK_DESCRIPTION_MAX_LEN = 4000;
export const FEEDBACK_ERROR_CODE_MAX_LEN = 120;
export const FEEDBACK_APP_VERSION_MAX_LEN = 64;
export const FEEDBACK_OS_PLATFORM_MAX_LEN = 64;
export const FEEDBACK_HARDWARE_LABEL_MAX_LEN = 160;
export const FEEDBACK_HARDWARE_CLASS_MAX_LEN = 120;
export const FEEDBACK_ADMIN_REPLY_MAX_LEN = 2000;

export const FEEDBACK_CATEGORY_LABEL: Record<FeedbackCategory, string> = {
  bug: "Bug 反馈",
  feature: "功能建议",
  model_request: "模型或引擎需求",
  other: "其他",
};

export const FEEDBACK_STATUS_LABEL: Record<FeedbackStatus, string> = {
  open: "待排查",
  investigating: "排查中",
  resolved: "已解决",
  closed: "已关闭",
};

export const FEEDBACK_SOURCE_LABEL: Record<FeedbackSource, string> = {
  studio: "Studio",
  cli: "CLI",
  web: "网页",
};

const SINGLE_LINE_CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const MULTILINE_CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const GITHUB_ISSUE_URL_RE =
  /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/issues\/([1-9]\d*)\/?$/;

export function sanitizeSingleLineText(value: string): string {
  return value.replace(/[\r\n\t]+/g, " ").replace(SINGLE_LINE_CTRL_RE, "").trim();
}

export function sanitizeMultilineText(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(MULTILINE_CTRL_RE, "").trim();
}

const singleLineOptional = (maxLen: number) =>
  z
    .string()
    .transform(sanitizeSingleLineText)
    .pipe(z.string().max(maxLen))
    .optional()
    .default("");

export const feedbackTicketInputSchema = z.object({
  schema_version: z.literal(FEEDBACK_TICKET_SCHEMA_VERSION),
  source: z.enum(FEEDBACK_SOURCES),
  category: z.enum(FEEDBACK_CATEGORIES),
  title: z
    .string()
    .transform(sanitizeSingleLineText)
    .pipe(z.string().min(1).max(FEEDBACK_TITLE_MAX_LEN)),
  description: z
    .string()
    .transform(sanitizeMultilineText)
    .pipe(z.string().max(FEEDBACK_DESCRIPTION_MAX_LEN))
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

export const feedbackSubmitResultSchema = z.object({
  outcome: z.literal("created"),
  ticket_id: z.number().int().positive(),
  status: z.enum(FEEDBACK_STATUSES),
  workspace_url: z.string().url(),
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

export function defaultGitHubRepoForSource(source: FeedbackSource): FeedbackGitHubRepo {
  switch (source) {
    case "web":
      return "local-ai-club/website";
    case "studio":
    case "cli":
      return "sunny0826/inferyard";
    default: {
      const _exhaustive: never = source;
      return _exhaustive;
    }
  }
}

export interface ParsedGitHubIssueUrl {
  repo: string;
  issueNumber: number;
  url: string;
}

export function parseGitHubIssueUrl(raw: string): ParsedGitHubIssueUrl | null {
  const trimmed = raw.trim();
  const match = GITHUB_ISSUE_URL_RE.exec(trimmed);
  if (!match) return null;
  const repo = `${match[1]}/${match[2]}`;
  const issueNumber = Number(match[3]);
  if (!Number.isSafeInteger(issueNumber) || issueNumber <= 0) return null;
  return {
    repo,
    issueNumber,
    url: `https://github.com/${repo}/issues/${issueNumber}`,
  };
}

export interface FeedbackIssueSummaryInput {
  id: number;
  category: FeedbackCategory;
  source: FeedbackSource;
  title: string;
  description: string;
  error_code?: string;
  app_version?: string;
  os_platform?: string;
  hardware_label?: string;
  hardware_class?: string;
  github_login?: string;
  diagnostics?: Record<string, unknown> | null;
}

function defaultGitHubLabelForCategory(category: FeedbackCategory): string | null {
  switch (category) {
    case "bug":
      return "bug";
    case "feature":
    case "model_request":
      return "enhancement";
    case "other":
      return null;
    default: {
      const _exhaustive: never = category;
      return _exhaustive;
    }
  }
}

function escapeTableCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

export function buildFeedbackIssueMarkdown(
  ticket: FeedbackIssueSummaryInput,
  options?: { siteUrl?: string; maxDiagnosticsChars?: number },
): string {
  const siteUrl = (options?.siteUrl ?? "https://local-ai.guoxudong.io").replace(/\/+$/, "");
  const maxDiagChars = options?.maxDiagnosticsChars ?? 16_000;
  const rows: Array<[string, string]> = [
    ["反馈编号", `#${ticket.id}`],
    ["分类", `${FEEDBACK_CATEGORY_LABEL[ticket.category]} (${ticket.category})`],
    ["来源", `${FEEDBACK_SOURCE_LABEL[ticket.source]} (${ticket.source})`],
  ];
  if (ticket.github_login) rows.push(["提交者", `@${ticket.github_login}`]);
  if (ticket.error_code) rows.push(["错误码", `\`${ticket.error_code}\``]);
  if (ticket.app_version) rows.push(["应用版本", ticket.app_version]);
  if (ticket.os_platform) rows.push(["操作系统", ticket.os_platform]);
  if (ticket.hardware_label || ticket.hardware_class) {
    const hw = [ticket.hardware_label, ticket.hardware_class ? `(${ticket.hardware_class})` : ""]
      .filter(Boolean)
      .join(" ");
    rows.push(["硬件环境", hw]);
  }

  const lines: string[] = [
    "| 字段 | 值 |",
    "| --- | --- |",
    ...rows.map(([k, v]) => `| ${k} | ${escapeTableCell(v)} |`),
    "",
  ];

  if (ticket.description.trim()) {
    lines.push("## 详细说明", "", ticket.description.trim(), "");
  }

  if (ticket.diagnostics && Object.keys(ticket.diagnostics).length > 0) {
    const rawJson = JSON.stringify(ticket.diagnostics, null, 2);
    const truncated =
      rawJson.length > maxDiagChars
        ? `${rawJson.slice(0, maxDiagChars)}\n... [truncated, see admin console]`
        : rawJson;
    lines.push(
      "<details>",
      "<summary>诊断信息（已脱敏）</summary>",
      "",
      "```json",
      truncated,
      "```",
      "",
      "</details>",
      "",
    );
  }

  lines.push(`---`, `来源后台：${siteUrl}/admin/feedback?q=%23${ticket.id}`);
  return lines.join("\n");
}

export function buildPrefilledGitHubIssueUrl(
  repo: FeedbackGitHubRepo,
  ticket: FeedbackIssueSummaryInput,
  siteUrl = "https://local-ai.guoxudong.io",
): string {
  const title = `[${FEEDBACK_CATEGORY_LABEL[ticket.category]}] ${ticket.title}`;
  // Bound query payload so the prefilled URL stays within browser/GitHub limits (~8 KiB).
  const body = buildFeedbackIssueMarkdown(ticket, { siteUrl, maxDiagnosticsChars: 1800 });
  const params = new URLSearchParams({ title, body });
  const label = defaultGitHubLabelForCategory(ticket.category);
  if (label) {
    params.set("labels", label);
  }
  return `https://github.com/${repo}/issues/new?${params.toString()}`;
}

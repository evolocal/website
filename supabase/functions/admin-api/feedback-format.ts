export const ALLOWED_GITHUB_REPOS = ["evolocal/inferyard", "evolocal/website"] as const;
export type AllowedGitHubRepo = (typeof ALLOWED_GITHUB_REPOS)[number];

export type FeedbackAttachmentContentType = "image/png" | "image/jpeg" | "image/webp";

export interface FeedbackAttachment {
  path: string;
  filename: string;
  content_type: FeedbackAttachmentContentType;
  size_bytes: number;
  width: number | null;
  height: number | null;
}

export interface ParsedGitHubIssueLink {
  repo: string;
  issueNumber: number;
  url: string;
}

export interface FeedbackTicketDiagnostics {
  diagnostics: Record<string, unknown> | null;
  attachments?: FeedbackAttachment[];
}

export interface FeedbackTicketAdminReply {
  admin_reply: string;
  admin_replied_at: string | null;
  admin_replied_by: string | null;
}

export interface FeedbackTicketGitHubLink {
  github_issue_repo: string | null;
  github_issue_number: number | null;
  github_issue_url: string | null;
}

export interface FeedbackTicketRow
  extends FeedbackTicketDiagnostics,
    FeedbackTicketAdminReply,
    FeedbackTicketGitHubLink {
  id: number;
  user_id: string;
  schema_version: string;
  source: string;
  category: string;
  title: string;
  description: string;
  status: string;
  error_code: string;
  app_version: string;
  os_platform: string;
  hardware_label: string;
  hardware_class: string;
  created_at: string;
  updated_at: string;
}

export interface HydratedFeedbackTicket extends Omit<FeedbackTicketRow, "attachments"> {
  attachments: FeedbackAttachment[];
  github_login: string;
  avatar_url: string;
}

export const DEFAULT_SITE_URL = "https://evolocal.ai";

const ALLOWED_GITHUB_REPO_SET = new Set<string>(ALLOWED_GITHUB_REPOS);
const GITHUB_ISSUE_URL_RE = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/issues\/([1-9]\d*)\/?$/;
const MAX_FALLBACK_URL_BYTES = 6000;
const URL_TRUNCATED_MARKER = "…（完整内容请查看管理后台）";
const PRIVATE_ATTACHMENT_URL_RE =
  /https?:\/\/[^\s)>'"\]]+\/storage\/v1\/object\/(?:sign|authenticated|public)\/feedback-attachments\/[^\s)>'"\]]+/gi;
const REDACTED_ATTACHMENT_URL = "[私有截图链接已隐藏]";
const CATEGORY_LABELS: Record<string, string> = {
  bug: "Bug 反馈",
  feature: "功能建议",
  model_request: "模型或引擎需求",
  other: "其他",
};
const SOURCE_LABELS: Record<string, string> = {
  studio: "Studio",
  cli: "CLI",
  web: "网页",
};

const escapeCell = (v: string): string => v.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

export function isAllowedGitHubRepo(value: unknown): value is AllowedGitHubRepo {
  return typeof value === "string" && ALLOWED_GITHUB_REPO_SET.has(value);
}

export function parseGitHubIssueUrl(raw: string): ParsedGitHubIssueLink | null {
  const match = GITHUB_ISSUE_URL_RE.exec(raw.trim());
  if (!match) return null;
  const repo = `${match[1]}/${match[2]}`;
  const issueNumber = Number(match[3]);
  return Number.isSafeInteger(issueNumber) && issueNumber > 0
    ? { repo, issueNumber, url: `https://github.com/${repo}/issues/${issueNumber}` }
    : null;
}

export const redactPrivateAttachmentUrls = (text: string): string =>
  text.replace(PRIVATE_ATTACHMENT_URL_RE, REDACTED_ATTACHMENT_URL);

export function defaultLabelForCategory(category: string): string | null {
  return category === "bug"
    ? "bug"
    : category === "feature" || category === "model_request"
      ? "enhancement"
      : null;
}

export function issueTitleFor(ticket: HydratedFeedbackTicket): string {
  return redactPrivateAttachmentUrls(`[${CATEGORY_LABELS[ticket.category] ?? ticket.category}] ${ticket.title}`);
}

export function formatGitHubIssueMarkdown(
  ticket: HydratedFeedbackTicket,
  options?: { siteUrl?: string },
): string {
  const siteUrl = (options?.siteUrl?.trim() || DEFAULT_SITE_URL).replace(/\/+$/, "");
  const attachmentCount = Array.isArray(ticket.attachments) ? ticket.attachments.length : 0;
  const rows: Array<[string, string]> = [
    ["反馈编号", `#${ticket.id}`],
    ["分类", `${CATEGORY_LABELS[ticket.category] ?? ticket.category} (${ticket.category})`],
    ["来源", `${SOURCE_LABELS[ticket.source] ?? ticket.source} (${ticket.source})`],
  ];
  const submitterLogin = redactPrivateAttachmentUrls(ticket.github_login.trim());
  if (submitterLogin && submitterLogin !== "unknown") rows.push(["提交者", `@${submitterLogin}`]);
  if (ticket.error_code) rows.push(["错误码", `\`${redactPrivateAttachmentUrls(ticket.error_code)}\``]);
  if (ticket.app_version) rows.push(["应用版本", redactPrivateAttachmentUrls(ticket.app_version)]);
  if (ticket.os_platform) rows.push(["操作系统", redactPrivateAttachmentUrls(ticket.os_platform)]);
  if (ticket.hardware_label || ticket.hardware_class) {
    const hw = [ticket.hardware_label, ticket.hardware_class ? `(${ticket.hardware_class})` : ""]
      .filter(Boolean)
      .join(" ");
    rows.push(["硬件环境", redactPrivateAttachmentUrls(hw)]);
  }
  if (attachmentCount > 0) rows.push(["截图附件", `${attachmentCount} 张（仅后台可见）`]);

  const lines: string[] = [
    "| 字段 | 值 |",
    "| --- | --- |",
    ...rows.map(([k, v]) => `| ${k} | ${escapeCell(v)} |`),
    "",
  ];
  const description = redactPrivateAttachmentUrls(ticket.description.trim());
  if (description) lines.push("## 详细说明", "", description, "");
  const privacyNote =
    attachmentCount > 0
      ? `> 详细脱敏诊断包与私有截图附件请在管理后台工单 #${ticket.id} 查看，未自动公开。`
      : `> 详细脱敏诊断包请在管理后台工单 #${ticket.id} 查看，未自动公开。`;
  lines.push(privacyNote, "", "---", `来源后台：${siteUrl}/admin/feedback?q=%23${ticket.id}`);
  return lines.join("\n");
}

export function fitWithinUrlCap(maxLen: number, buildUrl: (prefixLen: number) => string): string {
  let lo = 0;
  let hi = maxLen;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (buildUrl(mid).length <= MAX_FALLBACK_URL_BYTES) lo = mid;
    else hi = mid - 1;
  }
  return buildUrl(lo);
}

export function buildGitHubIssueFallbackUrl(
  repo: AllowedGitHubRepo,
  ticket: HydratedFeedbackTicket,
  siteUrl = DEFAULT_SITE_URL,
): string {
  const title = issueTitleFor(ticket);
  const label = defaultLabelForCategory(ticket.category);
  const makeUrl = (body: string): string => {
    const params = new URLSearchParams({ title, body });
    if (label) params.set("labels", label);
    return `https://github.com/${repo}/issues/new?${params.toString()}`;
  };

  const fullBody = formatGitHubIssueMarkdown(ticket, { siteUrl });
  const fullUrl = makeUrl(fullBody);
  if (fullUrl.length <= MAX_FALLBACK_URL_BYTES) return fullUrl;

  const descChars = Array.from(redactPrivateAttachmentUrls(ticket.description.trim()));
  const buildDescUrl = (n: number) =>
    makeUrl(
      formatGitHubIssueMarkdown(
        { ...ticket, description: `${descChars.slice(0, n).join("")}${URL_TRUNCATED_MARKER}` },
        { siteUrl },
      ),
    );
  if (descChars.length > 0 && buildDescUrl(0).length <= MAX_FALLBACK_URL_BYTES) {
    return fitWithinUrlCap(descChars.length, buildDescUrl);
  }
  const bodyChars = Array.from(fullBody);
  return fitWithinUrlCap(bodyChars.length, (n) =>
    makeUrl(`${bodyChars.slice(0, n).join("")}${URL_TRUNCATED_MARKER}`),
  );
}

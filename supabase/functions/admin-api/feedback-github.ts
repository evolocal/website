import {
  FEEDBACK_ADMIN_REPLY_MAX_LEN,
  FEEDBACK_CATEGORIES as FEEDBACK_CATEGORY_LIST,
  FEEDBACK_SOURCES as FEEDBACK_SOURCE_LIST,
  FEEDBACK_STATUSES as FEEDBACK_STATUS_LIST,
  codePointLength,
} from "../_shared/contracts/feedback.ts";
import { isRecord, parsePosInt, trimmedStr } from "./feedback-db.ts";
import {
  DEFAULT_SITE_URL,
  buildGitHubIssueFallbackUrl,
  defaultLabelForCategory,
  formatGitHubIssueMarkdown,
  isAllowedGitHubRepo,
  issueTitleFor,
  parseGitHubIssueUrl,
  type AllowedGitHubRepo,
  type HydratedFeedbackTicket,
  type ParsedGitHubIssueLink,
} from "./feedback-format.ts";

export const FEEDBACK_STATUSES: ReadonlySet<string> = new Set(FEEDBACK_STATUS_LIST);
export const FEEDBACK_SOURCES: ReadonlySet<string> = new Set(FEEDBACK_SOURCE_LIST);
export const FEEDBACK_CATEGORIES: ReadonlySet<string> = new Set(FEEDBACK_CATEGORY_LIST);

export interface FeedbackHandlerEnv {
  GITHUB_ISSUES_TOKEN?: string;
  SITE_URL?: string;
}

export interface ValidFeedbackUpdate {
  id: number;
  status?: string;
  adminReply?: string;
  hasGitHubIssueUrl: boolean;
  githubIssue: ParsedGitHubIssueLink | null;
}

export type CreateGitHubIssueOutcome =
  | { ok: true; created: false; alreadyLinked: true; ticket: HydratedFeedbackTicket; message: string }
  | { ok: true; created: false; fallbackUrl: string; message: string }
  | { ok: true; created: true; issueRepo: AllowedGitHubRepo; issueNumber: number; issueUrl: string }
  | { ok: false; status: number; error: string };

export function validateFeedbackUpdate(
  payload: Record<string, unknown>,
): { ok: true; data: ValidFeedbackUpdate } | { ok: false; error: string } {
  const id = parsePosInt(payload.id);
  if (!id) return { ok: false, error: "无效的反馈 ID" };

  let status: string | undefined;
  if (payload.status !== undefined) {
    if (typeof payload.status !== "string" || !FEEDBACK_STATUSES.has(payload.status)) {
      return { ok: false, error: "反馈状态不合法" };
    }
    status = payload.status;
  }

  let adminReply: string | undefined;
  if (payload.adminReply !== undefined) {
    if (typeof payload.adminReply !== "string") return { ok: false, error: "管理员回复必须为文本" };
    const trimmed = payload.adminReply.replace(/\r\n?/g, "\n").trim();
    if (codePointLength(trimmed) > FEEDBACK_ADMIN_REPLY_MAX_LEN) {
      return { ok: false, error: `管理员回复不超过 ${FEEDBACK_ADMIN_REPLY_MAX_LEN} 字` };
    }
    adminReply = trimmed;
  }

  const hasGitHubIssueUrl = Object.prototype.hasOwnProperty.call(payload, "githubIssueUrl");
  let githubIssue: ParsedGitHubIssueLink | null = null;
  if (hasGitHubIssueUrl) {
    if (payload.githubIssueUrl !== null && typeof payload.githubIssueUrl !== "string") {
      return { ok: false, error: "GitHub Issue 链接格式不合法" };
    }
    const rawUrl = trimmedStr(payload.githubIssueUrl);
    if (rawUrl.length > 0) {
      githubIssue = parseGitHubIssueUrl(rawUrl);
      if (!githubIssue) {
        return {
          ok: false,
          error: "GitHub Issue 链接必须形如 https://github.com/<owner>/<repo>/issues/<number>",
        };
      }
    }
  }
  if (status === undefined && adminReply === undefined && !hasGitHubIssueUrl) {
    return { ok: false, error: "未提供需要更新的字段" };
  }
  return { ok: true, data: { id, status, adminReply, hasGitHubIssueUrl, githubIssue } };
}

export async function createGitHubIssueForTicket(
  ticket: HydratedFeedbackTicket,
  repo: string,
  env: FeedbackHandlerEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<CreateGitHubIssueOutcome> {
  if (!isAllowedGitHubRepo(repo)) {
    return { ok: false, status: 400, error: "目标 GitHub 仓库不在允许列表中。" };
  }
  if (ticket.github_issue_url) {
    return { ok: true, created: false, alreadyLinked: true, ticket, message: "该反馈已关联 GitHub Issue。" };
  }

  const siteUrl = (env.SITE_URL?.trim() || DEFAULT_SITE_URL).replace(/\/+$/, "");
  const token = env.GITHUB_ISSUES_TOKEN?.trim() ?? "";
  if (!token) {
    return {
      ok: true,
      created: false,
      fallbackUrl: buildGitHubIssueFallbackUrl(repo, ticket, siteUrl),
      message: "未配置 GITHUB_ISSUES_TOKEN，已生成预填 GitHub Issue 链接，提交后请把链接粘贴保存。",
    };
  }

  const label = defaultLabelForCategory(ticket.category);
  const requestBody: Record<string, unknown> = {
    title: issueTitleFor(ticket),
    body: formatGitHubIssueMarkdown(ticket, { siteUrl }),
    ...(label ? { labels: [label] } : {}),
  };

  try {
    const response = await fetchImpl(`https://api.github.com/repos/${repo}/issues`, {
      method: "POST",
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        "user-agent": "local-ai-admin",
        "x-github-api-version": "2022-11-28",
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      return {
        ok: false,
        status: 502,
        error: `创建 GitHub Issue 失败（HTTP ${response.status}）${detail ? `：${detail.slice(0, 140)}` : ""}`,
      };
    }
    const rawData: unknown = await response.json();
    const data = isRecord(rawData) ? rawData : {};
    const issueNumber = parsePosInt(data.number);
    const issueUrl = trimmedStr(data.html_url);
    if (!issueNumber || !issueUrl) {
      return { ok: false, status: 502, error: "GitHub 返回了不完整的 Issue 信息。" };
    }
    return { ok: true, created: true, issueRepo: repo, issueNumber, issueUrl };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: `请求 GitHub API 失败：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

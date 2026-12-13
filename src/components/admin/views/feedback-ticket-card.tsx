"use client";

import { ArrowUpRight, Check, Copy } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/forms";
import {
  createAdminFeedbackGitHubIssue,
  updateAdminFeedback,
} from "@/modules/admin/feedback-client-api";
import type { ActionState } from "@/modules/admin/schemas";
import {
  FEEDBACK_ADMIN_REPLY_MAX_LEN,
  FEEDBACK_CATEGORY_LABEL,
  FEEDBACK_GITHUB_REPOS,
  FEEDBACK_SOURCE_LABEL,
  FEEDBACK_STATUSES,
  FEEDBACK_STATUS_LABEL,
  buildAdminFeedbackPatch,
  codePointLength,
  defaultGitHubRepoForSource,
  type AdminFeedbackTicket,
  type FeedbackGitHubRepo,
  type FeedbackStatus,
} from "@/modules/community/feedback-contracts";

import { errorToActionState, formatDateTime, okActionState } from "./admin-view-helpers";

function statusClass(status: FeedbackStatus): string {
  switch (status) {
    case "open":
      return "border-amber text-amber";
    case "investigating":
      return "border-seal text-seal";
    case "resolved":
      return "border-ink text-ink";
    case "closed":
      return "border-rule text-ink-3";
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

export function FeedbackTicketCard({
  item,
  githubIssuesConfigured,
  onMutated,
}: {
  item: AdminFeedbackTicket;
  githubIssuesConfigured: boolean;
  onMutated: (nextTicket: AdminFeedbackTicket | null, state: ActionState) => void;
}) {
  const [statusDraft, setStatusDraft] = useState<FeedbackStatus | null>(null);
  const [replyDraft, setReplyDraft] = useState<string | null>(null);
  const [issueUrlDraft, setIssueUrlDraft] = useState<string | null>(null);
  const [repo, setRepo] = useState<FeedbackGitHubRepo>(() => defaultGitHubRepoForSource(item.source));
  const [saving, setSaving] = useState(false);
  const [creatingIssue, setCreatingIssue] = useState(false);
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  const serverIssueUrl = item.github_issue_url ?? "";
  const status = statusDraft ?? item.status;
  const adminReply = replyDraft ?? item.admin_reply;
  const issueUrl = issueUrlDraft ?? serverIssueUrl;
  const replyLen = codePointLength(adminReply);

  const hasDiagnostics = item.diagnostics !== null && Object.keys(item.diagnostics).length > 0;
  const hasEnvMeta = Boolean(
    item.app_version || item.os_platform || item.hardware_label || item.hardware_class || item.error_code,
  );
  const updatePatch = buildAdminFeedbackPatch(item, {
    status,
    adminReply,
    githubIssueUrl: issueUrl,
  });
  const dirty = updatePatch !== null;

  const handleCopyDiagnostics = async () => {
    if (!item.diagnostics) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(item.diagnostics, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onMutated(null, errorToActionState(new Error("复制失败，请手动选中诊断 JSON 复制。")));
    }
  };

  const handleSave = async () => {
    if (!updatePatch) return;
    if (
      updatePatch.adminReply !== undefined &&
      codePointLength(updatePatch.adminReply) > FEEDBACK_ADMIN_REPLY_MAX_LEN
    ) {
      onMutated(
        null,
        errorToActionState(new Error(`管理员回复不能超过 ${FEEDBACK_ADMIN_REPLY_MAX_LEN} 字`)),
      );
      return;
    }
    setSaving(true);
    try {
      const res = await updateAdminFeedback(updatePatch);
      if (updatePatch.status !== undefined) setStatusDraft(null);
      if (updatePatch.adminReply !== undefined) setReplyDraft(null);
      if (updatePatch.githubIssueUrl !== undefined) setIssueUrlDraft(null);
      if (res.ticket.github_issue_url) setFallbackUrl(null);
      onMutated(res.ticket, okActionState(`#${item.id} ${res.message}`));
    } catch (err) {
      onMutated(null, errorToActionState(err, "保存反馈更新失败"));
    } finally {
      setSaving(false);
    }
  };

  const handleCreateGitHubIssue = async () => {
    setCreatingIssue(true);
    try {
      const res = await createAdminFeedbackGitHubIssue(item.id, repo);
      if (res.created) {
        setIssueUrlDraft(null);
        setFallbackUrl(null);
        onMutated(res.ticket, okActionState(res.message));
      } else if ("alreadyLinked" in res) {
        setIssueUrlDraft(null);
        onMutated(res.ticket, okActionState(res.message));
      } else {
        setFallbackUrl(res.fallbackUrl);
        window.open(res.fallbackUrl, "_blank", "noopener,noreferrer");
        onMutated(null, okActionState(res.message));
      }
    } catch (err) {
      onMutated(null, errorToActionState(err, "创建 GitHub Issue 失败"));
    } finally {
      setCreatingIssue(false);
    }
  };

  return (
    <article className="border-t border-rule py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-semibold text-ink">#{item.id}</span>
          <h3 className="text-base font-semibold text-ink">{item.title}</h3>
          <span className="border border-rule px-1.5 py-0.5 font-mono text-xs text-ink-2">
            {FEEDBACK_CATEGORY_LABEL[item.category]}
          </span>
          <span className="border border-rule px-1.5 py-0.5 font-mono text-xs text-ink-3">
            {FEEDBACK_SOURCE_LABEL[item.source]}
          </span>
          <span className={`border px-1.5 py-0.5 font-mono text-xs ${statusClass(item.status)}`}>
            {FEEDBACK_STATUS_LABEL[item.status]}
          </span>
          {item.error_code && (
            <span className="border border-amber px-1.5 py-0.5 font-mono text-xs text-amber">
              {item.error_code}
            </span>
          )}
        </div>
        <span className="font-mono text-xs text-ink-3">
          @{item.github_login} · {formatDateTime(item.created_at)}
        </span>
      </div>

      {hasEnvMeta && (
        <dl className="mt-3 grid grid-cols-2 gap-3 border border-rule p-3 font-mono text-xs sm:grid-cols-4">
          <div>
            <dt className="text-ink-3">错误码</dt>
            <dd className="mt-1 text-ink">{item.error_code || "—"}</dd>
          </div>
          <div>
            <dt className="text-ink-3">客户端版本</dt>
            <dd className="mt-1 text-ink">{item.app_version || "—"}</dd>
          </div>
          <div>
            <dt className="text-ink-3">操作系统</dt>
            <dd className="mt-1 text-ink">{item.os_platform || "—"}</dd>
          </div>
          <div>
            <dt className="text-ink-3">硬件环境</dt>
            <dd className="mt-1 text-ink">
              {item.hardware_label || item.hardware_class
                ? `${item.hardware_label}${item.hardware_class ? ` (${item.hardware_class})` : ""}`
                : "—"}
            </dd>
          </div>
        </dl>
      )}

      {item.description && (
        <p className="mt-3 text-sm leading-relaxed whitespace-pre-wrap text-ink-2">
          {item.description}
        </p>
      )}

      {hasDiagnostics && (
        <div className="mt-3 border border-rule p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-xs text-ink-2">诊断信息（JSON）</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyDiagnostics()}
                className="inline-flex cursor-pointer items-center gap-1.5 border border-rule-strong px-2 py-1 font-mono text-xs text-ink transition-colors hover:border-ink hover:bg-seal-tint hover:text-seal"
              >
                {copied ? (
                  <>
                    <Check size={13} strokeWidth={1.5} aria-hidden="true" />
                    已复制
                  </>
                ) : (
                  <>
                    <Copy size={13} strokeWidth={1.5} aria-hidden="true" />
                    复制诊断
                  </>
                )}
              </button>
              <button
                type="button"
                aria-expanded={showDiagnostics}
                onClick={() => setShowDiagnostics((prev) => !prev)}
                className="inline-flex cursor-pointer items-center border border-rule px-2 py-1 font-mono text-xs text-ink-2 transition-colors hover:border-ink hover:text-ink"
              >
                {showDiagnostics ? "收起诊断" : "展开诊断"}
              </button>
            </div>
          </div>
          {showDiagnostics && (
            <pre className="mt-3 max-h-80 overflow-auto border-t border-rule pt-3 font-mono text-xs leading-5 text-ink-2">
              {JSON.stringify(item.diagnostics, null, 2)}
            </pre>
          )}
        </div>
      )}

      <div className="mt-4 space-y-3 border-t border-rule pt-4">
        <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
          <div>
            <label htmlFor={`fb-status-${item.id}`} className="block font-mono text-xs text-ink-3">
              处理状态
            </label>
            <Select
              id={`fb-status-${item.id}`}
              value={status}
              onChange={(e) => {
                const next = e.target.value as FeedbackStatus;
                setStatusDraft(next === item.status ? null : next);
              }}
              className="mt-1 h-9 text-xs"
            >
              {FEEDBACK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {FEEDBACK_STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label
              htmlFor={`fb-issue-url-${item.id}`}
              className="block font-mono text-xs text-ink-3"
            >
              关联 GitHub Issue 链接（可选，留空可清除）
            </label>
            <Input
              id={`fb-issue-url-${item.id}`}
              value={issueUrl}
              onChange={(e) =>
                setIssueUrlDraft(e.target.value === serverIssueUrl ? null : e.target.value)
              }
              placeholder="https://github.com/sunny0826/inferyard/issues/12"
              className="mt-1 h-9 font-mono text-xs"
            />
          </div>
        </div>

        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <label htmlFor={`fb-reply-${item.id}`} className="font-mono text-xs text-ink-3">
              管理员回复（用户可在 /me 查看）
            </label>
            <div className="flex flex-wrap items-baseline gap-3 font-mono text-xs">
              <span className={replyLen > FEEDBACK_ADMIN_REPLY_MAX_LEN ? "text-red" : "text-ink-3"}>
                {replyLen} / {FEEDBACK_ADMIN_REPLY_MAX_LEN}
              </span>
              {item.admin_replied_by && (
                <span className="text-ink-3">
                  上次回复：@{item.admin_replied_by} · {formatDateTime(item.admin_replied_at)}
                </span>
              )}
            </div>
          </div>
          <Textarea
            id={`fb-reply-${item.id}`}
            rows={3}
            value={adminReply}
            onChange={(e) =>
              setReplyDraft(e.target.value === item.admin_reply ? null : e.target.value)
            }
            placeholder="记录排查结论、版本修复计划或需要用户补充的信息..."
            className="mt-1 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            variant="solid"
            size="sm"
            disabled={saving || !dirty}
            onClick={() => void handleSave()}
          >
            {saving ? "保存中..." : "保存更新"}
          </Button>

          <div className="flex flex-wrap items-center gap-2">
            {item.github_issue_url ? (
              <a
                href={item.github_issue_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1.5 border border-seal px-3 font-mono text-xs text-seal no-underline transition-colors hover:bg-seal-tint"
              >
                <span>
                  {item.github_issue_repo && item.github_issue_number
                    ? `${item.github_issue_repo}#${item.github_issue_number}`
                    : "已关联 Issue"}
                </span>
                <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" />
                <span className="sr-only">（在新标签页打开）</span>
              </a>
            ) : (
              <>
                <Select
                  value={repo}
                  onChange={(e) => setRepo(e.target.value as FeedbackGitHubRepo)}
                  aria-label={`选择 #${item.id} 目标 GitHub 仓库`}
                  className="h-8 w-52 font-mono text-xs"
                >
                  {FEEDBACK_GITHUB_REPOS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </Select>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={creatingIssue}
                  onClick={() => void handleCreateGitHubIssue()}
                >
                  {creatingIssue
                    ? "处理中..."
                    : githubIssuesConfigured
                      ? "转为 GitHub Issue"
                      : "预填 GitHub Issue"}
                </Button>
              </>
            )}
          </div>
        </div>

        {fallbackUrl && !item.github_issue_url && (
          <p className="border border-rule px-3 py-2 font-mono text-xs text-ink-2">
            若浏览器拦截了新标签页，可手动打开{" "}
            <a
              href={fallbackUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-seal underline underline-offset-4"
            >
              预填的 GitHub Issue 页面
            </a>{" "}
            ，创建后将链接粘贴到上方「关联 GitHub Issue 链接」并保存。
          </p>
        )}
      </div>
    </article>
  );
}

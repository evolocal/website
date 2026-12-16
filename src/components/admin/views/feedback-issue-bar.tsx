"use client";

import { ArrowUpRight, Link2, Pencil } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/forms";
import {
  createAdminFeedbackGitHubIssue,
  updateAdminFeedback,
} from "@/modules/admin/feedback-client-api";
import type { ActionState } from "@/modules/admin/schemas";
import {
  FEEDBACK_GITHUB_REPOS,
  defaultGitHubRepoForSource,
  type AdminFeedbackTicket,
  type FeedbackGitHubRepo,
} from "@/modules/community/feedback-contracts";

import { errorToActionState, okActionState } from "./admin-view-helpers";

export function FeedbackIssueBar({
  item,
  githubIssuesConfigured,
  onMutated,
}: {
  item: AdminFeedbackTicket;
  githubIssuesConfigured: boolean;
  onMutated: (nextTicket: AdminFeedbackTicket | null, state: ActionState) => void;
}) {
  const [repo, setRepo] = useState<FeedbackGitHubRepo>(() => defaultGitHubRepoForSource(item.source));
  const [editingLink, setEditingLink] = useState(false);
  const [issueUrlDraft, setIssueUrlDraft] = useState<string | null>(null);
  const [savingLink, setSavingLink] = useState(false);
  const [creatingIssue, setCreatingIssue] = useState(false);
  const [fallbackUrl, setFallbackUrl] = useState<string | null>(null);

  const serverIssueUrl = item.github_issue_url ?? "";
  const issueUrl = issueUrlDraft ?? serverIssueUrl;
  const issueDirty = issueUrl.trim() !== serverIssueUrl;

  const handleSaveIssueLink = async () => {
    if (!issueDirty || savingLink) return;
    setSavingLink(true);
    try {
      const cleaned = issueUrl.trim();
      const res = await updateAdminFeedback({ id: item.id, githubIssueUrl: cleaned });
      setIssueUrlDraft(null);
      setEditingLink(false);
      if (res.ticket.github_issue_url) setFallbackUrl(null);
      onMutated(
        res.ticket,
        okActionState(cleaned ? `#${item.id} 已关联 GitHub Issue` : `#${item.id} 已解除 GitHub Issue 关联`),
      );
    } catch (err) {
      onMutated(null, errorToActionState(err, "保存 GitHub Issue 链接失败"));
    } finally {
      setSavingLink(false);
    }
  };

  const handleCreateGitHubIssue = async () => {
    setCreatingIssue(true);
    try {
      const res = await createAdminFeedbackGitHubIssue(item.id, repo);
      if (res.created) {
        setIssueUrlDraft(null);
        setEditingLink(false);
        setFallbackUrl(null);
        onMutated(res.ticket, okActionState(res.message));
      } else if ("alreadyLinked" in res) {
        setIssueUrlDraft(null);
        setEditingLink(false);
        onMutated(res.ticket, okActionState(res.message));
      } else {
        setFallbackUrl(res.fallbackUrl);
        setEditingLink(true);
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
    <div className="border-t border-rule pt-4">
      <div className="flex flex-wrap items-center justify-between gap-rel-group">
        <div className="flex items-center gap-rel-tight">
          <span className="font-mono text-xs text-ink-3">GitHub Issue</span>
          {item.github_issue_url ? (
            <a
              href={item.github_issue_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-rel-atomic border border-seal/45 bg-seal-tint/50 px-inset-control-compact-x py-inset-control-compact-y font-mono text-xs text-seal no-underline transition-colors hover:border-seal hover:bg-seal-tint"
            >
              <Link2 size={14} strokeWidth={1.5} aria-hidden="true" />
              <span>
                {item.github_issue_repo && item.github_issue_number
                  ? `${item.github_issue_repo}#${item.github_issue_number}`
                  : "查看已关联 Issue"}
              </span>
              <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" />
              <span className="sr-only">（在新标签页打开）</span>
            </a>
          ) : (
            <span className="font-mono text-xs text-ink-3/80">未关联</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {item.github_issue_url ? (
            <button
              type="button"
              onClick={() => setEditingLink((prev) => !prev)}
              className="inline-flex cursor-pointer items-center gap-1 font-mono text-xs text-ink-2 underline underline-offset-4 hover:text-ink"
            >
              <Pencil size={14} strokeWidth={1.5} aria-hidden="true" />
              {editingLink ? "收起编辑" : "修改关联"}
            </button>
          ) : (
            <>
              <Select
                value={repo}
                onChange={(e) => setRepo(e.target.value as FeedbackGitHubRepo)}
                aria-label={`选择 #${item.id} 目标 GitHub 仓库`}
                className="h-8 w-44 bg-paper font-mono text-xs"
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
                title={
                  githubIssuesConfigured
                    ? "自动在所选仓库创建 GitHub Issue 并关联到当前工单"
                    : "打开预填好正文的 GitHub 新建 Issue 页面，创建后可回填链接"
                }
                onClick={() => void handleCreateGitHubIssue()}
              >
                {creatingIssue
                  ? "处理中..."
                  : githubIssuesConfigured
                    ? "转为 Issue"
                    : "预填 Issue ↗"}
              </Button>
              <button
                type="button"
                onClick={() => setEditingLink((prev) => !prev)}
                className="cursor-pointer px-1 font-mono text-xs text-ink-2 underline underline-offset-4 hover:text-ink"
              >
                {editingLink ? "收起" : "粘贴链接"}
              </button>
            </>
          )}
        </div>
      </div>

      {editingLink && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Input
            value={issueUrl}
            onChange={(e) =>
              setIssueUrlDraft(e.target.value === serverIssueUrl ? null : e.target.value)
            }
            onKeyDown={(e) => {
              if (e.key === "Enter" && issueDirty && !savingLink) {
                e.preventDefault();
                void handleSaveIssueLink();
              }
            }}
            placeholder="粘贴 GitHub Issue 链接（留空保存可解除关联）"
            aria-label="关联 GitHub Issue 链接"
            className="h-8 min-w-[240px] flex-1 bg-paper font-mono text-xs"
          />
          <Button
            variant="solid"
            size="sm"
            disabled={savingLink || !issueDirty}
            onClick={() => void handleSaveIssueLink()}
          >
            {savingLink ? "保存中..." : "保存链接"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={savingLink}
            onClick={() => {
              setIssueUrlDraft(null);
              setEditingLink(false);
            }}
          >
            取消
          </Button>
        </div>
      )}

      {fallbackUrl && !item.github_issue_url && (
        <p className="mt-rel-group border border-rule bg-paper px-inset-nested-sm py-inset-row-compact-y font-mono text-xs leading-5 text-ink-2">
          已打开预填页面（若被拦截可{" "}
          <a
            href={fallbackUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-seal underline underline-offset-4"
          >
            手动前往新建 Issue
          </a>
          ），创建后将链接粘贴到上方输入框保存即可关联。
        </p>
      )}
    </div>
  );
}

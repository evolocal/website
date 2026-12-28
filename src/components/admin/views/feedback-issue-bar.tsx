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

type IssuePanelMode = "closed" | "create" | "link";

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
  const [panelMode, setPanelMode] = useState<IssuePanelMode>("closed");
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
      setPanelMode("closed");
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
        setPanelMode("closed");
        setFallbackUrl(null);
        onMutated(res.ticket, okActionState(res.message));
      } else if ("alreadyLinked" in res) {
        setIssueUrlDraft(null);
        setPanelMode("closed");
        onMutated(res.ticket, okActionState(res.message));
      } else {
        setFallbackUrl(res.fallbackUrl);
        setPanelMode("link");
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
    <div className="border-t border-rule pt-rel-group">
      <div className="flex flex-wrap items-center justify-between gap-rel-tight">
        <div className="flex items-center gap-rel-tight">
          <span className="font-mono text-xs text-ink-3">GitHub Issue</span>
          {item.github_issue_url ? (
            <a
              href={item.github_issue_url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-rel-atomic bg-seal-tint/60 px-inset-micro-x py-inset-micro-y font-mono text-xs text-seal no-underline transition-colors hover:bg-seal-tint"
            >
              <Link2 size={13} strokeWidth={1.5} aria-hidden="true" />
              <span>
                {item.github_issue_repo && item.github_issue_number
                  ? `${item.github_issue_repo}#${item.github_issue_number}`
                  : "查看已关联 Issue"}
              </span>
              <ArrowUpRight size={13} strokeWidth={1.5} aria-hidden="true" />
              <span className="sr-only">（在新标签页打开）</span>
            </a>
          ) : (
            <span className="font-mono text-xs text-ink-3">未关联</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-rel-atomic">
          {item.github_issue_url ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setPanelMode((curr) => (curr === "link" ? "closed" : "link"))}
              className="text-xs text-ink-2"
            >
              <Pencil size={13} strokeWidth={1.5} aria-hidden="true" />
              {panelMode === "link" ? "收起编辑" : "修改关联"}
            </Button>
          ) : (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setPanelMode((curr) => (curr === "create" ? "closed" : "create"))}
                className="text-xs text-ink-2"
              >
                {panelMode === "create"
                  ? "收起"
                  : githubIssuesConfigured
                    ? "转为 Issue"
                    : "预填 Issue ↗"}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setPanelMode((curr) => (curr === "link" ? "closed" : "link"))}
                className="text-xs text-ink-2"
              >
                {panelMode === "link" ? "收起" : "粘贴链接"}
              </Button>
            </>
          )}
        </div>
      </div>

      {panelMode === "create" && !item.github_issue_url && (
        <div className="mt-rel-tight flex flex-wrap items-center gap-rel-tight">
          <Select
            controlSize="sm"
            value={repo}
            onChange={(e) => {
              const matched = FEEDBACK_GITHUB_REPOS.find((item) => item === e.target.value);
              if (matched) setRepo(matched);
            }}
            aria-label={`选择 #${item.id} 目标 GitHub 仓库`}
            className="w-48 bg-paper font-mono text-xs"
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
            className="h-9"
            disabled={creatingIssue}
            title={
              githubIssuesConfigured
                ? "自动在所选仓库创建 GitHub Issue 并关联到当前工单"
                : "打开预填好正文的 GitHub 新建 Issue 页面，创建后可回填链接"
            }
            onClick={async () => { await handleCreateGitHubIssue(); }}
          >
            {creatingIssue
              ? "处理中..."
              : githubIssuesConfigured
                ? "创建并关联"
                : "打开预填页 ↗"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-9"
            disabled={creatingIssue}
            onClick={() => setPanelMode("closed")}
          >
            取消
          </Button>
        </div>
      )}

      {panelMode === "link" && (
        <div className="mt-rel-tight flex flex-wrap items-center gap-rel-tight">
          <Input
            controlSize="sm"
            value={issueUrl}
            onChange={(e) =>
              setIssueUrlDraft(e.target.value === serverIssueUrl ? null : e.target.value)
            }
            onKeyDown={async (e) => {
              if (e.key === "Enter" && issueDirty && !savingLink) {
                e.preventDefault();
                await handleSaveIssueLink();
              }
            }}
            placeholder="粘贴 GitHub Issue 链接（留空保存可解除关联）"
            aria-label="关联 GitHub Issue 链接"
            className="min-w-60 flex-1 bg-paper font-mono text-xs"
          />
          <Button
            variant="outline"
            size="sm"
            className="h-9"
            disabled={savingLink || !issueDirty}
            onClick={async () => { await handleSaveIssueLink(); }}
          >
            {savingLink ? "保存中..." : "保存链接"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-9"
            disabled={savingLink}
            onClick={() => {
              setIssueUrlDraft(null);
              setPanelMode("closed");
            }}
          >
            取消
          </Button>
        </div>
      )}

      {fallbackUrl && !item.github_issue_url && (
        <p className="mt-rel-tight bg-surface-subtle px-inset-nested-sm py-inset-row-compact-y font-mono text-xs leading-5 text-ink-2">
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

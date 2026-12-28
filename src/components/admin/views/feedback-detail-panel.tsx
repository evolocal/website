"use client";

import { ArrowLeft, ArrowUpRight, ChevronDown, ChevronUp, Copy } from "lucide-react";
import { useEffect, useState } from "react";

import { FeedbackAttachmentGallery } from "@/components/site/feedback-attachment-gallery";
import { ActionMenu, type ActionMenuItem } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";
import { FactGrid, type FactItemData } from "@/components/ui/fact-grid";
import { Textarea } from "@/components/ui/forms";
import { IconButton } from "@/components/ui/icon-button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { StatusSelect, type StatusDotTone, type StatusOption } from "@/components/ui/status-select";
import {
  fetchAdminFeedbackAttachmentUrls,
  updateAdminFeedback,
} from "@/modules/admin/feedback-client-api";
import type { ActionState } from "@/modules/admin/schemas";
import {
  FEEDBACK_ADMIN_REPLY_MAX_LEN,
  FEEDBACK_CATEGORY_LABEL,
  FEEDBACK_SOURCE_LABEL,
  FEEDBACK_STATUSES,
  FEEDBACK_STATUS_LABEL,
  codePointLength,
  type AdminFeedbackTicket,
  type FeedbackStatus,
} from "@/modules/community/feedback-contracts";

import { errorToActionState, formatDateTime, okActionState } from "./admin-view-helpers";
import { formatCompactHardware } from "./feedback-diagnostics";
import { FeedbackDiagnosticsBox } from "./feedback-diagnostics-box";
import { FeedbackIssueBar } from "./feedback-issue-bar";

interface CachedAttachmentUrls {
  urls: Record<string, string>;
  expiresAt: number;
}

const ADMIN_ATTACHMENT_URL_CACHE = new Map<number, CachedAttachmentUrls>();
const CACHE_SAFETY_MARGIN_MS = 5 * 60 * 1000;

const FEEDBACK_STATUS_TONE: Record<FeedbackStatus, StatusDotTone> = {
  open: "amber",
  investigating: "seal",
  resolved: "ink",
  closed: "muted",
};

const FEEDBACK_STATUS_OPTIONS: readonly StatusOption<FeedbackStatus>[] = FEEDBACK_STATUSES.map((s) => ({
  value: s,
  label: FEEDBACK_STATUS_LABEL[s],
  tone: FEEDBACK_STATUS_TONE[s],
}));

function readCachedAttachmentUrls(ticketId: number): Record<string, string> | null {
  const entry = ADMIN_ATTACHMENT_URL_CACHE.get(ticketId);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    ADMIN_ATTACHMENT_URL_CACHE.delete(ticketId);
    return null;
  }
  return entry.urls;
}

export function FeedbackDetailPanel({
  item,
  index,
  total,
  githubIssuesConfigured,
  replyDraft,
  onReplyDraftChange,
  onMutated,
  onStep,
  onMobileBack,
}: {
  item: AdminFeedbackTicket;
  index: number;
  total: number;
  githubIssuesConfigured: boolean;
  replyDraft: string | undefined;
  onReplyDraftChange: (next: string | undefined) => void;
  onMutated: (nextTicket: AdminFeedbackTicket | null, state: ActionState) => void;
  onStep: (delta: -1 | 1) => void;
  onMobileBack: () => void;
}) {
  const [statusSaving, setStatusSaving] = useState<FeedbackStatus | null>(null);
  const [replySaving, setReplySaving] = useState(false);
  const [attachmentFetch, setAttachmentFetch] = useState<{
    ticketId: number;
    urls: Record<string, string>;
    error: string | null;
  } | null>(null);

  const attachments = item.attachments ?? [];
  const hasAttachments = attachments.length > 0;
  const cachedAttachmentUrls = hasAttachments ? readCachedAttachmentUrls(item.id) : null;

  useEffect(() => {
    if (!hasAttachments || cachedAttachmentUrls) return;
    let cancelled = false;
    void fetchAdminFeedbackAttachmentUrls(item.id)
      .then((res) => {
        const ttlMs = Math.max((res.expires_in || 3600) * 1000 - CACHE_SAFETY_MARGIN_MS, 30_000);
        ADMIN_ATTACHMENT_URL_CACHE.set(item.id, {
          urls: res.urls,
          expiresAt: Date.now() + ttlMs,
        });
        if (!cancelled) {
          setAttachmentFetch({ ticketId: item.id, urls: res.urls, error: null });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setAttachmentFetch({
            ticketId: item.id,
            urls: {},
            error: err instanceof Error ? err.message : "加载截图附件失败",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [cachedAttachmentUrls, hasAttachments, item.id]);

  const attachmentUrls =
    cachedAttachmentUrls ??
    (attachmentFetch?.ticketId === item.id ? attachmentFetch.urls : {});
  const attachmentsLoading =
    hasAttachments && !cachedAttachmentUrls && attachmentFetch?.ticketId !== item.id;
  const attachmentsError =
    attachmentFetch?.ticketId === item.id ? attachmentFetch.error : null;

  const adminReply = replyDraft ?? item.admin_reply;
  const replyLen = codePointLength(adminReply);
  const normalizedReply = adminReply.replace(/\r\n?/g, "\n").trim();
  const replyDirty = normalizedReply !== item.admin_reply;
  const replyTooLong = replyLen > FEEDBACK_ADMIN_REPLY_MAX_LEN;

  const hardware = formatCompactHardware(item);
  const hasDiagnostics = item.diagnostics !== null && Object.keys(item.diagnostics).length > 0;

  const envFacts: FactItemData[] = [];
  if (item.error_code) {
    envFacts.push({
      key: "error_code",
      label: "错误码",
      value: item.error_code,
      mono: true,
      tone: "amber",
    });
  }
  if (item.app_version) {
    envFacts.push({
      key: "app_version",
      label: "版本",
      value: item.app_version,
      mono: true,
    });
  }
  if (item.os_platform) {
    envFacts.push({
      key: "os_platform",
      label: "系统",
      value: item.os_platform,
      mono: true,
    });
  }
  if (hardware) {
    envFacts.push({
      key: "hardware",
      label: "硬件",
      value: hardware,
      hint:
        item.hardware_class && item.hardware_class !== hardware
          ? item.hardware_class
          : undefined,
      mono: true,
    });
  }

  const handleStatusChange = async (nextStatus: FeedbackStatus) => {
    if (nextStatus === item.status || statusSaving) return;
    setStatusSaving(nextStatus);
    try {
      const res = await updateAdminFeedback({ id: item.id, status: nextStatus });
      onMutated(res.ticket, okActionState(`#${item.id} 状态已更新为「${FEEDBACK_STATUS_LABEL[nextStatus]}」`));
    } catch (err) {
      onMutated(null, errorToActionState(err, "更新反馈状态失败"));
    } finally {
      setStatusSaving(null);
    }
  };

  const handleSaveReply = async () => {
    if (!replyDirty || replySaving) return;
    if (replyTooLong) {
      onMutated(
        null,
        errorToActionState(new Error(`管理员回复不能超过 ${FEEDBACK_ADMIN_REPLY_MAX_LEN} 字`)),
      );
      return;
    }
    setReplySaving(true);
    try {
      const res = await updateAdminFeedback({ id: item.id, adminReply: normalizedReply });
      onReplyDraftChange(undefined);
      onMutated(res.ticket, okActionState(`#${item.id} 回复已保存`));
    } catch (err) {
      onMutated(null, errorToActionState(err, "保存管理员回复失败"));
    } finally {
      setReplySaving(false);
    }
  };

  const copyToClipboard = async (text: string, okMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onMutated(null, okActionState(okMsg));
    } catch {
      onMutated(null, errorToActionState(new Error("复制失败，请手动复制。")));
    }
  };

  const menuItems: ActionMenuItem[] = [
    {
      id: "copy-link",
      label: "复制工单链接",
      icon: <Copy size={14} strokeWidth={1.5} />,
      onClick: async () => {
        await copyToClipboard(
          `${window.location.origin}/admin/feedback?id=${item.id}`,
          `已复制 #${item.id} 工单链接`,
        );
      },
    },
  ];
  if (hasDiagnostics && item.diagnostics) {
    const diagPayload = item.diagnostics;
    menuItems.push({
      id: "copy-diag",
      label: "复制诊断 JSON",
      icon: <Copy size={14} strokeWidth={1.5} />,
      onClick: async () => {
        await copyToClipboard(JSON.stringify(diagPayload, null, 2), `已复制 #${item.id} 诊断 JSON`);
      },
    });
  }
  if (item.github_issue_url) {
    menuItems.push({
      id: "open-issue",
      label: "打开 GitHub Issue",
      icon: <ArrowUpRight size={14} strokeWidth={1.5} />,
      href: item.github_issue_url,
      external: true,
      dividerBefore: true,
    });
  }

  return (
    <article className="flex min-h-0 flex-1 flex-col bg-paper">
      <header className="shrink-0 border-b border-rule px-5 py-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-rel-group">
          <div className="flex min-w-0 flex-wrap items-center gap-rel-tight font-mono text-xs text-ink-3">
            <IconButton
              variant="outline"
              size="sm"
              label="返回反馈列表"
              onClick={onMobileBack}
              className="lg:hidden"
            >
              <ArrowLeft size={15} strokeWidth={1.5} aria-hidden="true" />
            </IconButton>
            <span className="font-semibold text-ink tabular-nums">#{item.id}</span>
            <span aria-hidden="true">·</span>
            <span>{FEEDBACK_CATEGORY_LABEL[item.category]}</span>
            <span aria-hidden="true">·</span>
            <span>{FEEDBACK_SOURCE_LABEL[item.source]}</span>
            <span aria-hidden="true">·</span>
            <span>@{item.github_login}</span>
            <span aria-hidden="true">·</span>
            <time dateTime={item.created_at} className="tabular-nums">
              {formatDateTime(item.created_at)}
            </time>
          </div>

          <div className="flex shrink-0 items-center gap-rel-tight">
            <StatusSelect
              value={item.status}
              options={FEEDBACK_STATUS_OPTIONS}
              onChange={async (next) => { await handleStatusChange(next); }}
              aria-label="切换工单处理状态"
              pending={statusSaving !== null}
              controlSize="sm"
              className="w-28"
            />
            {total > 1 && (
              <div className="flex items-center gap-rel-atomic">
                <span className="me-1 font-mono text-[11px] text-ink-3 tabular-nums">
                  {index + 1}/{total}
                </span>
                <IconButton
                  variant="outline"
                  size="sm"
                  label="上一条反馈"
                  title="上一条 (K)"
                  disabled={index <= 0}
                  onClick={() => onStep(-1)}
                >
                  <ChevronUp size={15} strokeWidth={1.5} aria-hidden="true" />
                </IconButton>
                <IconButton
                  variant="outline"
                  size="sm"
                  label="下一条反馈"
                  title="下一条 (J)"
                  disabled={index >= total - 1}
                  onClick={() => onStep(1)}
                >
                  <ChevronDown size={15} strokeWidth={1.5} aria-hidden="true" />
                </IconButton>
              </div>
            )}
            <ActionMenu items={menuItems} triggerVariant="ghost" triggerSize="sm" align="end" />
          </div>
        </div>

        <h2 className="mt-rel-group text-xl leading-snug tracking-[-0.015em] text-balance text-ink">
          <strong>{item.title}</strong>
        </h2>
      </header>

      <ScrollArea axis="y" overscrollContain fill className="min-h-0 min-w-0 flex-1">
        <div className="space-y-rel-block px-5 py-5 sm:px-6">
          {envFacts.length > 0 && (
            <FactGrid items={envFacts} columns={3} surface="subtle" density="compact" />
          )}

          <section aria-label="用户描述">
            {item.description.trim() ? (
              <div className="border-s-2 border-s-seal bg-surface-subtle p-inset-nested text-[15px] leading-7 text-pretty whitespace-pre-wrap text-ink">
                {item.description}
              </div>
            ) : (
              <p className="text-sm text-ink-3">
                用户未填写文字说明
                {hasAttachments || hasDiagnostics ? "，请结合下方附件与诊断信息排查。" : "。"}
              </p>
            )}
          </section>

          {hasAttachments && (
            <FeedbackAttachmentGallery
              attachments={attachments}
              urls={attachmentUrls}
              loading={attachmentsLoading}
              error={attachmentsError}
              locale="zh"
            />
          )}

          {hasDiagnostics && item.diagnostics && (
            <FeedbackDiagnosticsBox
              diagnostics={item.diagnostics}
              onCopyError={(msg) => onMutated(null, errorToActionState(new Error(msg)))}
            />
          )}
        </div>
      </ScrollArea>

      <footer className="sticky bottom-0 z-10 shrink-0 space-y-rel-group border-t border-rule bg-paper px-5 py-4 sm:px-6">
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-rel-tight">
            <div className="flex items-baseline gap-rel-tight">
              <label htmlFor={`fb-reply-${item.id}`} className="text-sm font-medium text-ink">
                管理员回复
              </label>
              <span className="font-mono text-[11px] text-ink-3">用户可在 /me 查看</span>
            </div>
            <div className="flex flex-wrap items-baseline gap-rel-group font-mono text-[11px] tabular-nums">
              {item.admin_replied_by && (
                <span className="text-ink-3">
                  上次回复 @{item.admin_replied_by} · {formatDateTime(item.admin_replied_at)}
                </span>
              )}
              <span className={replyTooLong ? "text-red" : "text-ink-3"}>
                {replyLen} / {FEEDBACK_ADMIN_REPLY_MAX_LEN}
              </span>
            </div>
          </div>

          <Textarea
            id={`fb-reply-${item.id}`}
            rows={2}
            value={adminReply}
            onChange={(e) => {
              const next = e.target.value;
              onReplyDraftChange(next === item.admin_reply ? undefined : next);
            }}
            onKeyDown={async (e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && replyDirty && !replySaving) {
                e.preventDefault();
                await handleSaveReply();
              }
            }}
            placeholder="填写排查结论、修复版本或需要用户补充的信息..."
            invalid={replyTooLong}
            className="mt-rel-tight bg-paper text-sm"
          />

          <div className="mt-rel-tight flex flex-wrap items-center justify-between gap-rel-tight">
            <div className="flex items-center gap-rel-tight">
              <span className="hidden font-mono text-[11px] text-ink-3 sm:inline">
                ⌘/Ctrl + Enter 快速保存
              </span>
              {replyDirty && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={replySaving}
                  onClick={() => onReplyDraftChange(undefined)}
                >
                  撤销
                </Button>
              )}
            </div>

            <Button
              variant="solid"
              size="sm"
              disabled={replySaving || !replyDirty || replyTooLong}
              onClick={async () => { await handleSaveReply(); }}
            >
              {replySaving ? "保存中..." : "保存回复"}
            </Button>
          </div>
        </div>

        <FeedbackIssueBar
          item={item}
          githubIssuesConfigured={githubIssuesConfigured}
          onMutated={onMutated}
        />
      </footer>
    </article>
  );
}

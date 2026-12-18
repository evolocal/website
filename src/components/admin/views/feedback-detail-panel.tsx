"use client";

import { ArrowLeft, ChevronDown, ChevronUp } from "lucide-react";
import { useEffect, useState } from "react";

import { FeedbackAttachmentGallery } from "@/components/site/feedback-attachment-gallery";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/forms";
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
import { FEEDBACK_STATUS_STYLE, formatCompactHardware } from "./feedback-diagnostics";
import { FeedbackDiagnosticsBox } from "./feedback-diagnostics-box";
import { FeedbackIssueBar } from "./feedback-issue-bar";

interface CachedAttachmentUrls {
  urls: Record<string, string>;
  expiresAt: number;
}

const ADMIN_ATTACHMENT_URL_CACHE = new Map<number, CachedAttachmentUrls>();
const CACHE_SAFETY_MARGIN_MS = 5 * 60 * 1000;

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
  const hasEnvBar = Boolean(item.error_code || item.app_version || item.os_platform || hardware);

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

  return (
    <article className="flex min-h-full flex-col bg-paper">
      <header className="border-b border-rule px-5 py-4 sm:px-6 sm:py-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-ink-3">
            <button
              type="button"
              onClick={onMobileBack}
              className="mr-1 inline-flex cursor-pointer items-center gap-rel-atomic border border-rule px-inset-micro-x py-inset-control-compact-y text-ink hover:border-ink lg:hidden"
            >
              <ArrowLeft size={14} strokeWidth={1.5} aria-hidden="true" />
              列表
            </button>
            <span className="font-semibold text-ink">#{item.id}</span>
            <span>·</span>
            <span>{FEEDBACK_CATEGORY_LABEL[item.category]}</span>
            <span>·</span>
            <span>{FEEDBACK_SOURCE_LABEL[item.source]}</span>
            <span>·</span>
            <span>@{item.github_login}</span>
            <span>·</span>
            <time dateTime={item.created_at} className="tabular-nums">
              {formatDateTime(item.created_at)}
            </time>
          </div>

          {total > 1 && (
            <div className="flex items-center gap-1 font-mono text-[11px] text-ink-3">
              <span className="mr-1 tabular-nums">
                {index + 1} / {total}
              </span>
              <button
                type="button"
                disabled={index <= 0}
                onClick={() => onStep(-1)}
                aria-label="上一条反馈"
                title="上一条 (K)"
                className="inline-flex h-6 w-6 cursor-pointer items-center justify-center border border-rule text-ink-2 transition-colors hover:border-ink hover:text-ink disabled:pointer-events-none disabled:opacity-40"
              >
                <ChevronUp size={14} strokeWidth={1.5} aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={index >= total - 1}
                onClick={() => onStep(1)}
                aria-label="下一条反馈"
                title="下一条 (J)"
                className="inline-flex h-6 w-6 cursor-pointer items-center justify-center border border-rule text-ink-2 transition-colors duration-150 hover:border-ink hover:text-ink disabled:pointer-events-none disabled:opacity-40"
              >
                <ChevronDown size={14} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
          )}
        </div>

        <h2 className="mt-rel-group text-xl leading-snug tracking-[-0.015em] text-balance text-ink">
          <strong>{item.title}</strong>
        </h2>

        <div className="mt-rel-cluster flex flex-wrap items-center gap-rel-tight">
          <span className="font-mono text-[11px] tracking-[0.06em] text-ink-3">处理状态</span>
          <div className="inline-flex flex-wrap gap-rel-tight" role="group" aria-label="切换工单处理状态">
            {FEEDBACK_STATUSES.map((s) => {
              const active = s === item.status;
              const style = FEEDBACK_STATUS_STYLE[s];
              const isSavingThis = statusSaving === s;
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={active}
                  disabled={statusSaving !== null}
                  onClick={() => void handleStatusChange(s)}
                  className={`inline-flex cursor-pointer items-center gap-rel-atomic border px-inset-control-compact-x py-inset-control-compact-y font-mono text-xs transition-colors duration-150 disabled:cursor-wait ${
                    active
                      ? style.segmentActive
                      : "border-rule bg-transparent text-ink-2 hover:border-ink hover:text-ink"
                  }`}
                >
                  {!active && (
                    <span className={`h-[7px] w-[7px] rounded-full ${style.dot}`} aria-hidden="true" />
                  )}
                  <span>{isSavingThis ? "更新中..." : FEEDBACK_STATUS_LABEL[s]}</span>
                </button>
              );
            })}
          </div>
        </div>

        {hasEnvBar && (
          <dl className="mt-rel-cluster flex flex-wrap items-center gap-x-rel-cluster gap-y-rel-tight border-t border-rule/75 pt-rel-group font-mono text-xs">
            {item.error_code && (
              <div className="flex items-center gap-rel-atomic">
                <dt className="sr-only">错误码</dt>
                <dd className="bg-amber/12 px-inset-micro-x py-inset-micro-y text-amber">{item.error_code}</dd>
              </div>
            )}
            {item.app_version && (
              <div className="flex items-center gap-1 text-ink-2">
                <dt className="text-ink-3">版本</dt>
                <dd>{item.app_version}</dd>
              </div>
            )}
            {item.os_platform && (
              <div className="flex items-center gap-1 text-ink-2">
                <dt className="text-ink-3">系统</dt>
                <dd>{item.os_platform}</dd>
              </div>
            )}
            {hardware && (
              <div
                className="flex items-center gap-1 text-ink-2"
                title={
                  item.hardware_class && item.hardware_class !== hardware
                    ? `硬件分级：${item.hardware_class}`
                    : undefined
                }
              >
                <dt className="text-ink-3">硬件</dt>
                <dd>{hardware}</dd>
              </div>
            )}
          </dl>
        )}
      </header>

      <div className="flex-1 space-y-5 px-5 py-5 sm:px-6">
        <section aria-label="用户描述">
          <p className="font-mono text-[11px] tracking-[0.08em] text-ink-3 uppercase">用户描述</p>
          {item.description.trim() ? (
            <div className="mt-rel-tight border-l-2 border-l-seal bg-ink/[0.025] p-inset-nested text-[15px] leading-7 text-pretty whitespace-pre-wrap text-ink">
              {item.description}
            </div>
          ) : (
            <p className="mt-rel-tight text-sm text-ink-3">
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

      <footer className="space-y-4 border-t border-rule-strong bg-ink/[0.025] px-5 py-5 sm:px-6">
        <div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-2">
              <label htmlFor={`fb-reply-${item.id}`} className="text-sm font-medium text-ink">
                管理员回复
              </label>
              <span className="font-mono text-[11px] text-ink-3">用户可在 /me 查看</span>
            </div>
            <div className="flex flex-wrap items-baseline gap-3 font-mono text-[11px]">
              {item.admin_replied_by && (
                <span className="text-ink-3">
                  上次回复 @{item.admin_replied_by} · {formatDateTime(item.admin_replied_at)}
                </span>
              )}
              <span className={replyTooLong ? "text-red" : "text-ink-3 tabular-nums"}>
                {replyLen} / {FEEDBACK_ADMIN_REPLY_MAX_LEN}
              </span>
            </div>
          </div>

          <Textarea
            id={`fb-reply-${item.id}`}
            rows={3}
            value={adminReply}
            onChange={(e) => {
              const next = e.target.value;
              onReplyDraftChange(next === item.admin_reply ? undefined : next);
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && replyDirty && !replySaving) {
                e.preventDefault();
                void handleSaveReply();
              }
            }}
            placeholder="填写排查结论、修复版本或需要用户补充的信息..."
            invalid={replyTooLong}
            className="mt-2 bg-paper text-sm"
          />

          <div className="mt-rel-group flex flex-wrap items-center justify-between gap-rel-tight">
            <div className="flex items-center gap-2">
              <Button
                variant="solid"
                size="sm"
                disabled={replySaving || !replyDirty || replyTooLong}
                onClick={() => void handleSaveReply()}
              >
                {replySaving ? "保存中..." : "保存回复"}
              </Button>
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
            <span className="hidden font-mono text-[11px] text-ink-3 sm:inline">
              ⌘/Ctrl + Enter 快速保存
            </span>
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

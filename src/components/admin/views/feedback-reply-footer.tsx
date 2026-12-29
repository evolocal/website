"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/forms";
import { updateAdminFeedback } from "@/modules/admin/feedback-client-api";
import type { ActionState } from "@/modules/admin/schemas";
import {
  FEEDBACK_ADMIN_REPLY_MAX_LEN,
  codePointLength,
  type AdminFeedbackTicket,
} from "@/modules/community/feedback-contracts";

import { errorToActionState, formatDateTime, okActionState } from "./admin-view-helpers";
import { FeedbackIssueBar } from "./feedback-issue-bar";

interface FeedbackReplyFooterProps {
  item: AdminFeedbackTicket;
  githubIssuesConfigured: boolean;
  replyDraft: string | undefined;
  onReplyDraftChange: (next: string | undefined) => void;
  onMutated: (nextTicket: AdminFeedbackTicket | null, state: ActionState) => void;
}

export function FeedbackReplyFooter({
  item,
  githubIssuesConfigured,
  replyDraft,
  onReplyDraftChange,
  onMutated,
}: FeedbackReplyFooterProps) {
  const [replySaving, setReplySaving] = useState(false);

  const adminReply = replyDraft ?? item.admin_reply;
  const replyLen = codePointLength(adminReply);
  const normalizedReply = adminReply.replace(/\r\n?/g, "\n").trim();
  const replyDirty = normalizedReply !== item.admin_reply;
  const replyTooLong = replyLen > FEEDBACK_ADMIN_REPLY_MAX_LEN;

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
                className="max-sm:min-h-11"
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
            className="max-sm:min-h-11"
            disabled={replySaving || !replyDirty || replyTooLong}
            onClick={async () => {
              await handleSaveReply();
            }}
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
  );
}

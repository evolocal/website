"use client";

import { Image as ImageIcon, Link2, MessageSquareText, Terminal } from "lucide-react";

import {
  FEEDBACK_SOURCE_LABEL,
  FEEDBACK_STATUS_LABEL,
  type AdminFeedbackTicket,
} from "@/modules/community/feedback-contracts";

import { formatDateTime } from "./admin-view-helpers";
import {
  FEEDBACK_CATEGORY_SHORT_LABEL,
  FEEDBACK_STATUS_STYLE,
  formatCompactHardware,
  formatCompactRelativeTime,
  getTicketPreview,
} from "./feedback-diagnostics";

export function FeedbackListItem({
  item,
  selected,
  showStatusBadge,
  hasUnsavedDraft,
  onSelect,
}: {
  item: AdminFeedbackTicket;
  selected: boolean;
  showStatusBadge: boolean;
  hasUnsavedDraft: boolean;
  onSelect: () => void;
}) {
  const statusStyle = FEEDBACK_STATUS_STYLE[item.status];
  const preview = getTicketPreview(item);
  const hardware = formatCompactHardware(item);
  const hasDiagnostics = item.diagnostics !== null && Object.keys(item.diagnostics).length > 0;
  const attachmentCount = item.attachments?.length ?? 0;
  const hasReply = item.admin_reply.trim().length > 0;

  const sourceVersion = [
    FEEDBACK_SOURCE_LABEL[item.source],
    item.app_version ? item.app_version : "",
  ]
    .filter(Boolean)
    .join(" ");

  const envCompact = [sourceVersion, hardware].filter(Boolean).join(" · ");

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={selected ? "true" : undefined}
      className={`group block w-full cursor-pointer border-b border-rule border-l-[3px] px-inset-nested py-inset-row-y text-left transition-colors duration-150 last:border-b-0 focus-visible:outline-offset-[-2px] ${
        selected
          ? "border-l-seal bg-paper"
          : "border-l-transparent bg-transparent hover:bg-paper/75"
      }`}
    >
      <div className="flex items-center justify-between gap-rel-tight">
        <div className="flex min-w-0 items-center gap-rel-tight">
          <span
            className={`h-[7px] w-[7px] shrink-0 rounded-full ${statusStyle.dot}`}
            title={FEEDBACK_STATUS_LABEL[item.status]}
            aria-hidden="true"
          />
          <span className="font-mono text-[11px] font-medium text-ink-3">#{item.id}</span>
          <span className="font-mono text-[11px] text-ink-3">
            {FEEDBACK_CATEGORY_SHORT_LABEL[item.category]}
          </span>
          {showStatusBadge && (
            <span
              className={`border px-inset-micro-x py-inset-micro-y font-mono text-[10px] leading-none ${statusStyle.badge}`}
            >
              {FEEDBACK_STATUS_LABEL[item.status]}
            </span>
          )}
          {hasUnsavedDraft && (
            <span className="bg-amber/15 px-inset-micro-x py-inset-micro-y font-mono text-[10px] leading-none text-amber">
              草稿
            </span>
          )}
        </div>
        <time
          dateTime={item.created_at}
          title={formatDateTime(item.created_at)}
          className="shrink-0 font-mono text-[11px] text-ink-3 tabular-nums"
        >
          {formatCompactRelativeTime(item.created_at)}
        </time>
      </div>

      <strong
        className={`mt-rel-tight line-clamp-1 text-[14px] leading-snug font-semibold ${
          selected ? "text-ink" : "text-ink/90 group-hover:text-ink"
        }`}
      >
        {item.title}
      </strong>

      <p
        className={`mt-rel-atomic line-clamp-1 text-xs leading-5 ${
          preview.kind === "description"
            ? "text-ink-2"
            : preview.kind === "diagnostic"
              ? "text-ink-3"
              : "text-ink-3/70"
        }`}
      >
        {preview.kind === "diagnostic" && (
          <span className="mr-1 font-mono text-[10px] text-amber">[诊断]</span>
        )}
        {preview.text}
      </p>

      <div className="mt-rel-group flex items-center justify-between gap-rel-tight">
        <div className="flex min-w-0 items-center gap-rel-tight overflow-hidden">
          {item.error_code && (
            <span className="shrink-0 bg-amber/12 px-inset-micro-x py-inset-micro-y font-mono text-[11px] leading-none text-amber">
              {item.error_code}
            </span>
          )}
          {envCompact && (
            <span className="truncate font-mono text-[11px] text-ink-3" title={envCompact}>
              {envCompact}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-rel-tight">
          {attachmentCount > 0 && (
            <span
              className="inline-flex items-center gap-rel-atomic border border-rule px-inset-micro-x py-inset-micro-y font-mono text-[10px] leading-none text-ink-2 tabular-nums"
              title={`附带 ${attachmentCount} 张截图`}
            >
              <ImageIcon size={11} strokeWidth={1.5} aria-hidden="true" />
              {attachmentCount}
            </span>
          )}
          {hasDiagnostics && (
            <span className="text-ink-3/80" title="附带诊断信息">
              <Terminal size={14} strokeWidth={1.5} aria-hidden="true" />
            </span>
          )}
          {item.github_issue_url && (
            <span
              className="inline-flex items-center gap-rel-atomic bg-seal-tint px-inset-micro-x py-inset-micro-y font-mono text-[10px] leading-none text-seal"
              title={item.github_issue_url}
            >
              <Link2 size={11} strokeWidth={1.5} aria-hidden="true" />
              {item.github_issue_number ? `#${item.github_issue_number}` : "Issue"}
            </span>
          )}
          {hasReply && (
            <span
              className="inline-flex items-center gap-rel-atomic border border-ink/25 bg-ink/[0.05] px-inset-micro-x py-inset-micro-y font-mono text-[10px] leading-none text-ink"
              title="已有管理员回复"
            >
              <MessageSquareText size={11} strokeWidth={1.5} aria-hidden="true" />
              已复
            </span>
          )}
        </div>
      </div>
    </button>
  );
}

"use client";

import { TagList, type TagListItem } from "@/components/ui/tag";
import {
  FEEDBACK_STATUS_LABEL,
  type AdminFeedbackTicket,
} from "@/modules/community/feedback-contracts";

import { formatDateTime } from "./admin-view-helpers";
import {
  FEEDBACK_STATUS_STYLE,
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
  const attachmentCount = item.attachments?.length ?? 0;
  const hasReply = item.admin_reply.trim().length > 0;
  const relativeTime = formatCompactRelativeTime(item.created_at);

  const indicators: TagListItem[] = [];
  if (hasUnsavedDraft) {
    indicators.push({ key: "draft", label: "草稿", tone: "amber" });
  }
  if (item.github_issue_url) {
    indicators.push({
      key: "issue",
      label: item.github_issue_number ? `#${item.github_issue_number}` : "Issue",
      tone: "seal",
    });
  }
  if (attachmentCount > 0) {
    indicators.push({ key: "attachments", label: `${attachmentCount}图`, tone: "neutral" });
  }
  if (hasReply) {
    indicators.push({ key: "reply", label: "已复", tone: "neutral" });
  }

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={selected ? "true" : undefined}
      className={`group block w-full cursor-pointer border-b border-rule border-s-2 px-inset-nested py-inset-row-y text-start transition-colors duration-150 last:border-b-0 focus-visible:outline-offset-[-2px] ${
        selected
          ? "border-s-seal bg-surface-selected"
          : "border-s-transparent bg-transparent hover:bg-surface-hover"
      }`}
    >
      <div className="flex items-baseline justify-between gap-rel-tight">
        <strong
          className={`min-w-0 flex-1 line-clamp-1 text-sm leading-5 font-semibold ${
            selected ? "text-ink" : "text-ink/90 group-hover:text-ink"
          }`}
        >
          {item.title}
        </strong>

        {showStatusBadge ? (
          <span className="inline-flex shrink-0 items-center gap-rel-atomic font-mono text-[11px] leading-4 text-ink-2">
            <span
              className={`h-[7px] w-[7px] shrink-0 rounded-full ${statusStyle.dot}`}
              aria-hidden="true"
            />
            {FEEDBACK_STATUS_LABEL[item.status]}
          </span>
        ) : (
          <time
            dateTime={item.created_at}
            title={formatDateTime(item.created_at)}
            className="shrink-0 font-mono text-[11px] leading-4 text-ink-3 tabular-nums"
          >
            {relativeTime}
          </time>
        )}
      </div>

      <p
        className={`mt-rel-atomic line-clamp-1 text-xs leading-5 ${
          preview.kind === "description"
            ? "text-ink-2"
            : preview.kind === "diagnostic"
              ? "text-ink-3"
              : "text-ink-3/70"
        }`}
      >
        {preview.text}
      </p>

      <div className="mt-rel-tight flex items-center justify-between gap-rel-tight">
        <div className="min-w-0 truncate font-mono text-[11px] leading-4 text-ink-3 tabular-nums">
          <span>#{item.id}</span>
          <span aria-hidden="true"> · </span>
          <span>@{item.github_login}</span>
          {showStatusBadge && (
            <>
              <span aria-hidden="true"> · </span>
              <time dateTime={item.created_at} title={formatDateTime(item.created_at)}>
                {relativeTime}
              </time>
            </>
          )}
        </div>

        {indicators.length > 0 && (
          <TagList
            items={indicators}
            max={2}
            variant="subtle"
            className="shrink-0"
            tagClassName="text-[11px] leading-4 tracking-[0.04em]"
          />
        )}
      </div>
    </button>
  );
}

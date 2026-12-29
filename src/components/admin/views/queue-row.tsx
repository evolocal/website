"use client";

import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/forms";
import { Tag } from "@/components/ui/tag";
import { asRoute } from "@/lib/routes";
import type { AdminQueueItemRow } from "@/modules/admin/client-types";
import { FEED_ITEM_TYPE_LABELS, type FeedItemStatus } from "@/modules/content/contracts";

import { extractTriage, formatShortDate } from "./admin-view-helpers";

interface QueueRowProps {
  item: AdminQueueItemRow;
  status: FeedItemStatus;
  checked: boolean;
  busy: boolean;
  editHref: string;
  onOpenEdit: () => void;
  onToggleSelect: (checked: boolean) => void;
  onSetStatus: (nextStatus: FeedItemStatus) => Promise<void>;
}

export function QueueRow({
  item,
  status,
  checked,
  busy,
  editHref,
  onOpenEdit,
  onToggleSelect,
  onSetStatus,
}: QueueRowProps) {
  const triage = extractTriage(item.raw);
  const displayTitle = item.title_zh || item.title;

  return (
    <div className="flex flex-wrap items-start gap-rel-group py-inset-nested">
      {status === "pending" && (
        <label className="inline-flex shrink-0 cursor-pointer items-center justify-center max-sm:min-h-11 max-sm:min-w-11 sm:mt-1">
          <Checkbox
            aria-label={`选择 ${displayTitle}`}
            checked={checked}
            disabled={busy}
            onChange={(e) => onToggleSelect(e.target.checked)}
          />
        </label>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-rel-tight">
          <Link
            href={asRoute(editHref)}
            onClick={onOpenEdit}
            className="text-sm font-medium text-ink no-underline hover:text-seal hover:underline"
          >
            {displayTitle}
          </Link>
          {triage?.verdict && (
            <Tag
              tone={
                triage.verdict === "approve"
                  ? "seal"
                  : triage.verdict === "reject"
                    ? "red"
                    : "amber"
              }
              className="bg-surface-subtle px-inset-micro-x uppercase"
            >
              {triage.verdict}
            </Tag>
          )}
        </div>
        {item.title_zh && item.title_zh !== item.title && (
          <p className="mt-rel-atomic text-xs text-ink-3">{item.title}</p>
        )}
        {item.summary_zh && (
          <p className="mt-rel-atomic line-clamp-2 text-xs leading-relaxed text-ink-2">
            {item.summary_zh}
          </p>
        )}
        <p className="mt-rel-tight font-mono text-xs text-ink-3 tabular-nums">
          {item.source_name} · {FEED_ITEM_TYPE_LABELS[item.item_type]} · 分数 {item.score} ·{" "}
          {formatShortDate(item.published_at)}
        </p>
      </div>

      <div className="flex shrink-0 flex-wrap gap-rel-tight">
        {status === "pending" && (
          <>
            <Button
              variant="outline"
              size="sm"
              className="max-sm:min-h-11"
              disabled={busy}
              onClick={async () => {
                await onSetStatus("approved");
              }}
            >
              通过
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="max-sm:min-h-11"
              disabled={busy}
              onClick={async () => {
                await onSetStatus("rejected");
              }}
            >
              拒绝
            </Button>
          </>
        )}
        {status === "approved" && (
          <>
            <Button
              variant="outline"
              size="sm"
              className="max-sm:min-h-11"
              disabled={busy}
              onClick={async () => {
                await onSetStatus("archived");
              }}
            >
              归档
            </Button>
            <Button
              variant="danger"
              size="sm"
              className="max-sm:min-h-11"
              disabled={busy}
              onClick={async () => {
                await onSetStatus("rejected");
              }}
            >
              拒绝
            </Button>
          </>
        )}
        {(status === "rejected" || status === "archived") && (
          <Button
            variant="outline"
            size="sm"
            className="max-sm:min-h-11"
            disabled={busy}
            onClick={async () => {
              await onSetStatus("pending");
            }}
          >
            恢复待审
          </Button>
        )}
      </div>
    </div>
  );
}

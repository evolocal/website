"use client";

import type { Ref } from "react";

import { FeedbackListItem } from "@/components/admin/views/feedback-list-item";
import { Pagination } from "@/components/ui/pagination";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import type { AdminFeedbackTicket } from "@/modules/community/feedback-contracts";
import { totalPages } from "@/modules/content/filters";

interface FeedbackMasterPanePagingProps {
  total: number;
  page: number;
  pageSize: number;
  initialLoading: boolean;
  refreshing: boolean;
}

interface FeedbackMasterPaneSelectionProps {
  selectedId: number | null;
  showStatusBadge: boolean;
  mobileDetailOpen: boolean;
  replyDrafts: Record<number, string>;
}

interface FeedbackMasterPaneProps
  extends FeedbackMasterPanePagingProps,
    FeedbackMasterPaneSelectionProps {
  items: AdminFeedbackTicket[];
  listRef: Ref<HTMLDivElement>;
  onSelectTicket: (id: number) => void;
  onPageChange: (nextPage: number) => void;
}

export function FeedbackMasterPane({
  items,
  total,
  page,
  pageSize,
  initialLoading,
  refreshing,
  selectedId,
  showStatusBadge,
  mobileDetailOpen,
  replyDrafts,
  listRef,
  onSelectTicket,
  onPageChange,
}: FeedbackMasterPaneProps) {
  return (
    <aside
      aria-label="反馈工单列表"
      className={cn(
        "min-w-0 bg-paper lg:flex lg:max-h-[calc(100dvh-13rem)] lg:flex-col lg:overflow-hidden lg:border-e lg:border-rule",
        mobileDetailOpen ? "hidden lg:flex" : "flex flex-col overflow-hidden",
      )}
    >
      <div className="flex shrink-0 items-center justify-between border-b border-rule px-4 py-2 font-mono text-[11px] text-ink-3">
        <span className="tabular-nums">共 {total} 条</span>
        <span className="hidden lg:inline">J / K 切换</span>
      </div>

      <ScrollArea
        axis="y"
        variant="menu"
        overscrollContain
        fill
        label="反馈工单列表"
        viewportRef={listRef}
        className={cn(
          "min-h-0 min-w-0 flex-1 transition-opacity",
          refreshing && "pointer-events-none opacity-60",
        )}
      >
        {items.length === 0 ? (
          <div className="p-6 text-center text-xs text-ink-3">当前筛选下暂无工单。</div>
        ) : (
          items.map((item) => (
            <div key={item.id} data-ticket-id={item.id} className="min-w-0">
              <FeedbackListItem
                item={item}
                selected={selectedId === item.id}
                showStatusBadge={showStatusBadge}
                hasUnsavedDraft={
                  item.id in replyDrafts &&
                  replyDrafts[item.id].replace(/\r\n?/g, "\n").trim() !== item.admin_reply
                }
                onSelect={() => onSelectTicket(item.id)}
              />
            </div>
          ))
        )}
      </ScrollArea>

      <Pagination
        variant="module"
        locale="zh"
        label="反馈工单分页"
        total={total}
        page={page}
        pageSize={pageSize}
        totalPages={totalPages(total, pageSize)}
        onPageChange={onPageChange}
        ready={!initialLoading}
        busy={refreshing}
      />
    </aside>
  );
}

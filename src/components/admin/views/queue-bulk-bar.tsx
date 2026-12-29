"use client";

import { Sparkles } from "lucide-react";
import { useEffect, useRef } from "react";

import { ActionMenu } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/forms";

interface QueueBulkBarCounts {
  pageItemCount: number;
  pageSelectedCount: number;
  effectiveSelectedCount: number;
  totalMatching: number;
  excludedCount: number;
  aiApproveCount: number;
  aiRejectCount: number;
}

interface QueueBulkBarCallbacks {
  onTogglePageAll: (checked: boolean) => void;
  onSelectAllMatching: () => void;
  onClearSelection: () => void;
  onSelectAiApprove: () => void;
  onSelectAiReject: () => void;
  onApproveAndDeploy: () => Promise<void>;
  onBulkApprove: () => Promise<void>;
  onBulkReject: () => Promise<void>;
}

interface QueueBulkBarProps extends QueueBulkBarCounts, QueueBulkBarCallbacks {
  selectAllMatching: boolean;
  busy: boolean;
}

export function QueueBulkBar({
  pageItemCount,
  pageSelectedCount,
  effectiveSelectedCount,
  totalMatching,
  excludedCount,
  aiApproveCount,
  aiRejectCount,
  selectAllMatching,
  busy,
  onTogglePageAll,
  onSelectAllMatching,
  onClearSelection,
  onSelectAiApprove,
  onSelectAiReject,
  onApproveAndDeploy,
  onBulkApprove,
  onBulkReject,
}: QueueBulkBarProps) {
  const headerCheckboxRef = useRef<HTMLInputElement | null>(null);
  const allOnPageSelected = pageItemCount > 0 && pageSelectedCount === pageItemCount;
  const someOnPageSelected = pageSelectedCount > 0 && pageSelectedCount < pageItemCount;

  useEffect(() => {
    if (headerCheckboxRef.current) {
      headerCheckboxRef.current.indeterminate = someOnPageSelected;
    }
  }, [someOnPageSelected]);

  const checkboxSummary = selectAllMatching
    ? `已选全部 ${effectiveSelectedCount} 条`
    : effectiveSelectedCount === 0
      ? `全选本页（${pageItemCount} 条）`
      : effectiveSelectedCount === pageSelectedCount
        ? `已选 ${pageSelectedCount} 条（本页）`
        : `已选 ${effectiveSelectedCount} 条（本页 ${pageSelectedCount} 条）`;

  const showSelectAllBanner =
    selectAllMatching ||
    (allOnPageSelected && totalMatching > pageItemCount) ||
    effectiveSelectedCount > pageSelectedCount;

  return (
    <div className="border-b border-rule bg-surface-subtle">
      <div className="flex flex-wrap items-center gap-rel-group px-inset-nested py-inset-row-compact-y">
        <label className="inline-flex cursor-pointer items-center gap-rel-tight font-mono text-xs text-ink tabular-nums max-sm:min-h-11">
          <Checkbox
            ref={headerCheckboxRef}
            checked={allOnPageSelected}
            disabled={busy}
            aria-label={allOnPageSelected ? "取消选择本页条目" : "选择本页全部条目"}
            onChange={(e) => onTogglePageAll(e.target.checked)}
          />
          <span>{checkboxSummary}</span>
        </label>

        <div className="inline-flex items-center gap-rel-tight">
          <ActionMenu
            label="AI 选择"
            triggerIcon={<Sparkles size={14} strokeWidth={1.5} aria-hidden="true" />}
            triggerVariant="outline"
            triggerSize="sm"
            align="start"
            disabled={busy || (aiApproveCount === 0 && aiRejectCount === 0)}
            items={[
              {
                id: "select-ai-approve",
                label: `勾选 AI 推荐 (${aiApproveCount})`,
                disabled: aiApproveCount === 0,
                onClick: onSelectAiApprove,
              },
              {
                id: "select-ai-reject",
                label: `勾选 AI 建议拒绝 (${aiRejectCount})`,
                disabled: aiRejectCount === 0,
                onClick: onSelectAiReject,
              },
            ]}
          />
          <span className="font-mono text-xs text-ink-3">AI 选择</span>
        </div>

        <div className="ms-auto flex flex-wrap items-center gap-rel-tight">
          <Button
            variant="solid"
            size="sm"
            className="max-sm:min-h-11"
            disabled={busy || effectiveSelectedCount === 0}
            onClick={async () => {
              await onApproveAndDeploy();
            }}
          >
            通过并发布到线上
          </Button>
          <ActionMenu
            label="更多批量操作"
            triggerVariant="outline"
            triggerSize="sm"
            align="end"
            disabled={busy || effectiveSelectedCount === 0}
            items={[
              {
                id: "bulk-approve",
                label: "仅批量通过",
                onClick: async () => {
                  await onBulkApprove();
                },
              },
              {
                id: "bulk-reject",
                label: "批量拒绝",
                tone: "danger",
                dividerBefore: true,
                onClick: async () => {
                  await onBulkReject();
                },
              },
            ]}
          />
        </div>
      </div>

      {showSelectAllBanner && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-rel-tight border-t border-rule px-inset-nested py-2 font-mono text-xs text-ink-2 tabular-nums"
        >
          {selectAllMatching ? (
            <>
              <span>
                已选全部 {effectiveSelectedCount} 条
                {excludedCount > 0 ? `（已排除 ${excludedCount} 条）` : ""}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="max-sm:min-h-11"
                disabled={busy}
                onClick={onClearSelection}
              >
                取消全选
              </Button>
            </>
          ) : allOnPageSelected && totalMatching > pageItemCount ? (
            <>
              <span>已选本页全部 {pageItemCount} 条。</span>
              <div className="flex flex-wrap items-center gap-rel-tight">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="max-sm:min-h-11"
                  disabled={busy}
                  onClick={onSelectAllMatching}
                >
                  全选当前筛选下全部 {totalMatching} 条
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="max-sm:min-h-11"
                  disabled={busy}
                  onClick={onClearSelection}
                >
                  清空选择
                </Button>
              </div>
            </>
          ) : (
            <>
              <span>已跨页选择 {effectiveSelectedCount} 条。</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="max-sm:min-h-11"
                disabled={busy}
                onClick={onClearSelection}
              >
                清空选择
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

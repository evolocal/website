"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { PageTitle } from "@/components/admin/form-layout";
import { FormStatus } from "@/components/admin/form-status";
import {
  ListEmptyState,
  ListErrorStrip,
  OfflineNotice,
} from "@/components/ui/list-state-feedback";
import { Pagination } from "@/components/ui/pagination";
import { TabBar, type TabBarButtonItem, type TabDotTone } from "@/components/ui/tab-bar";
import { scrollToListTop } from "@/lib/list-return-state";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import {
  approveAndDeployQueue,
  approveAndDeployQueueAllMatching,
  fetchQueue,
  setQueueStatus,
  setQueueStatusAllMatching,
  type QueueSelectAllFilter,
} from "@/modules/admin/client-api";
import type { AdminQueueItemRow, SourceRef } from "@/modules/admin/client-types";
import type { ActionState } from "@/modules/admin/schemas";
import {
  ALLOWED_PAGE_SIZES,
  FEED_ITEM_STATUSES,
  FEED_ITEM_STATUS_LABELS,
  FEED_ITEM_TYPES,
  type FeedItemStatus,
} from "@/modules/content/contracts";
import { parsePositiveId, totalPages } from "@/modules/content/filters";

import {
  buildAdminListUrl,
  buildAdminQueryString,
  errorMessageOf,
  errorToActionState,
  extractTriage,
  okActionState,
  parseAdminPage,
  parseAdminPageSize,
  saveAdminReturnQuery,
} from "./admin-view-helpers";
import { QueueBulkBar } from "./queue-bulk-bar";
import { QueueEditView } from "./queue-edit-view";
import { QueueFilterBar } from "./queue-filter-bar";
import { QueueRow } from "./queue-row";
import { useQueueSelection } from "./use-queue-selection";

const QUEUE_STATUS_DOT_TONE: Record<FeedItemStatus, TabDotTone> = {
  pending: "amber",
  approved: "seal",
  rejected: "red",
  archived: "muted",
};

export function QueueView() {
  const searchParams = useSearchParams();
  const editId = parsePositiveId(searchParams.get("id"));
  if (editId !== undefined) {
    return <QueueEditView id={editId} returnQuery={searchParams.get("return")} />;
  }
  return <QueueListView />;
}

function QueueListView() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const rawStatus = searchParams.get("status");
  const status: FeedItemStatus =
    FEED_ITEM_STATUSES.find((item) => item === rawStatus) ?? "pending";
  const page = parseAdminPage(searchParams.get("page"));
  const pageSize = parseAdminPageSize(searchParams.get("pageSize"));
  const sourceId = parsePositiveId(searchParams.get("source"));
  const rawType = searchParams.get("type");
  const itemType = FEED_ITEM_TYPES.find((t) => t === rawType) ?? "";
  const qParam = searchParams.get("q") ?? "";

  const filterKey = `${status}|${sourceId ?? ""}|${itemType}|${qParam}`;

  const [items, setItems] = useState<AdminQueueItemRow[]>([]);
  const [total, setTotal] = useState(0);
  const [resolvedPage, setResolvedPage] = useState(page);
  const [counts, setCounts] = useState<Record<FeedItemStatus, number>>({
    pending: 0,
    approved: 0,
    rejected: 0,
    archived: 0,
  });
  const [sources, setSources] = useState<SourceRef[]>([]);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [fetchedKey, setFetchedKey] = useState<string | null>(null);
  const [lastSuccessViewKey, setLastSuccessViewKey] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<{ key: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionState, setActionState] = useState<ActionState | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const requestSeqRef = useRef(0);
  const listTopRef = useRef<HTMLDivElement | null>(null);

  const selection = useQueueSelection({ filterKey, items, total });

  const currentViewKey = JSON.stringify({
    status,
    page,
    pageSize,
    sourceId: sourceId ?? null,
    itemType,
    qParam,
  });

  const queryKey = JSON.stringify({
    status,
    page,
    pageSize,
    sourceId: sourceId ?? null,
    itemType,
    qParam,
    reloadTick,
  });

  const isPending = fetchedKey !== queryKey;
  const initialLoading = !hasLoadedOnce && isPending;
  const refreshing = hasLoadedOnce && isPending;
  const activeLoadError = loadError && loadError.key === queryKey ? loadError.message : null;
  const viewMatchesQuery =
    hasLoadedOnce && !refreshing && !activeLoadError && lastSuccessViewKey === currentViewKey;
  const interactionsLocked = busy || !viewMatchesQuery;

  const navigate = (overrides: Record<string, string | number | undefined>) => {
    const url = buildAdminListUrl("/admin/queue", {
      status,
      page: 1,
      pageSize,
      source: sourceId,
      type: itemType || undefined,
      q: qParam || undefined,
      ...overrides,
    });
    router.push(asRoute(url));
  };

  useEffect(() => {
    const seq = ++requestSeqRef.current;
    void fetchQueue({
      status,
      page,
      pageSize,
      sourceId,
      itemType: itemType || undefined,
      q: qParam || undefined,
    })
      .then((res) => {
        if (requestSeqRef.current !== seq) return;
        setItems(res.items);
        setTotal(res.total);
        setResolvedPage(res.page);
        setCounts(res.counts);
        setSources(res.sources);
        setHasLoadedOnce(true);
        setLoadError(null);
        setFetchedKey(queryKey);
        setLastSuccessViewKey(
          JSON.stringify({
            status,
            page: res.page,
            pageSize,
            sourceId: sourceId ?? null,
            itemType,
            qParam,
          }),
        );
        if (res.page !== page) {
          const syncedUrl = buildAdminListUrl("/admin/queue", {
            status,
            page: res.page,
            pageSize,
            source: sourceId,
            type: itemType || undefined,
            q: qParam || undefined,
          });
          router.replace(asRoute(syncedUrl), { scroll: false });
        }
      })
      .catch((err) => {
        if (requestSeqRef.current !== seq) return;
        setLoadError({ key: queryKey, message: errorMessageOf(err, "加载待审池失败") });
        setFetchedKey(queryKey);
      });
  }, [status, page, pageSize, sourceId, itemType, qParam, reloadTick, queryKey, router]);

  const reload = () => {
    setReloadTick((n) => n + 1);
  };

  const buildSelectAllFilter = (): QueueSelectAllFilter => ({
    status,
    sourceId,
    itemType: itemType || undefined,
    q: qParam || undefined,
    excludeIds: selection.excludedIds.size > 0 ? [...selection.excludedIds] : undefined,
  });

  const runMutation = async (fn: () => Promise<{ message: string }>, reloadOnError = false) => {
    if (interactionsLocked) return;
    setBusy(true);
    setActionState(null);
    try {
      const res = await fn();
      setActionState(okActionState(res.message));
      selection.resetSelection();
      reload();
    } catch (err) {
      setActionState(errorToActionState(err));
      if (reloadOnError) {
        selection.resetSelection();
        reload();
      }
    } finally {
      setBusy(false);
    }
  };

  const aiApproveIds = items
    .filter((i) => extractTriage(i.raw)?.verdict === "approve")
    .map((i) => i.id);
  const aiRejectIds = items
    .filter((i) => extractTriage(i.raw)?.verdict === "reject")
    .map((i) => i.id);
  const hasFilters = Boolean(sourceId || itemType || qParam);
  const clearFilters = () => navigate({ source: undefined, type: undefined, q: undefined, page: 1 });

  const currentListQuery = buildAdminQueryString({
    status,
    page: resolvedPage,
    pageSize,
    source: sourceId,
    type: itemType || undefined,
    q: qParam || undefined,
  });

  const tabs: TabBarButtonItem<FeedItemStatus>[] = FEED_ITEM_STATUSES.map((tab) => ({
    id: tab,
    label: FEED_ITEM_STATUS_LABELS[tab],
    count: counts[tab] ?? 0,
    dotTone: QUEUE_STATUS_DOT_TONE[tab],
  }));

  return (
    <div ref={listTopRef} className="space-y-6">
      <PageTitle title="待审池" note="审核抓取动态、查看 AI 初审建议并一键通过发布" />

      <OfflineNotice locale="zh" />

      <TabBar
        active={status}
        items={tabs}
        onChange={(tab) => navigate({ status: tab, page: 1 })}
        ariaLabel="按状态筛选待审池"
      />

      <QueueFilterBar
        sourceId={sourceId}
        itemType={itemType}
        qParam={qParam}
        sources={sources}
        hasFilters={hasFilters}
        onSourceChange={(source) => navigate({ source, page: 1 })}
        onTypeChange={(type) => navigate({ type, page: 1 })}
        onSearchSubmit={(q) => navigate({ q, page: 1 })}
        onReset={clearFilters}
      />

      {activeLoadError && (
        <ListErrorStrip message={activeLoadError} onRetry={reload} locale="zh" />
      )}

      <FormStatus state={actionState} />

      {status === "pending" && items.length > 0 && (
        <QueueBulkBar
          pageItemCount={items.length}
          pageSelectedCount={selection.pageSelectedCount}
          effectiveSelectedCount={selection.effectiveSelectedCount}
          totalMatching={total}
          excludedCount={selection.excludedIds.size}
          aiApproveCount={aiApproveIds.length}
          aiRejectCount={aiRejectIds.length}
          selectAllMatching={selection.mode === "all-matching"}
          busy={interactionsLocked}
          onTogglePageAll={(checked) => {
            if (!interactionsLocked) selection.togglePageAll(checked);
          }}
          onSelectAllMatching={() => {
            if (!interactionsLocked) selection.selectAllMatching();
          }}
          onClearSelection={selection.resetSelection}
          onSelectAiApprove={() => {
            if (!interactionsLocked) selection.selectSpecificIds(aiApproveIds);
          }}
          onSelectAiReject={() => {
            if (!interactionsLocked) selection.selectSpecificIds(aiRejectIds);
          }}
          onApproveAndDeploy={async () => {
            await runMutation(
              () =>
                selection.mode === "all-matching"
                  ? approveAndDeployQueueAllMatching(buildSelectAllFilter())
                  : approveAndDeployQueue([...selection.selectedIds]),
              true,
            );
          }}
          onBulkApprove={async () => {
            await runMutation(() =>
              selection.mode === "all-matching"
                ? setQueueStatusAllMatching(buildSelectAllFilter(), "approved")
                : setQueueStatus([...selection.selectedIds], "approved"),
            );
          }}
          onBulkReject={async () => {
            await runMutation(() =>
              selection.mode === "all-matching"
                ? setQueueStatusAllMatching(buildSelectAllFilter(), "rejected")
                : setQueueStatus([...selection.selectedIds], "rejected"),
            );
          }}
        />
      )}

      {initialLoading ? (
        <div className="border border-rule p-6 font-mono text-xs text-ink-3">正在加载队列...</div>
      ) : items.length === 0 ? (
        !activeLoadError && (
          <ListEmptyState
            kind={hasFilters ? "no-match" : "empty"}
            message={
              hasFilters
                ? "当前筛选条件下暂无条目。"
                : `当前「${FEED_ITEM_STATUS_LABELS[status]}」状态下暂无条目。`
            }
            onReset={hasFilters ? clearFilters : undefined}
            locale="zh"
          />
        )
      ) : (
        <div
          aria-busy={refreshing || undefined}
          className={cn(
            "divide-y divide-rule border-t border-b border-ink transition-opacity",
            !viewMatchesQuery && "pointer-events-none opacity-60",
          )}
        >
          {items.map((item) => {
            const editHref = currentListQuery
              ? `/admin/queue?id=${item.id}&return=${encodeURIComponent(currentListQuery)}`
              : `/admin/queue?id=${item.id}`;
            return (
              <QueueRow
                key={item.id}
                item={item}
                status={status}
                checked={selection.isRowSelected(item.id)}
                busy={interactionsLocked}
                editHref={editHref}
                onOpenEdit={() => saveAdminReturnQuery("queue", currentListQuery)}
                onToggleSelect={(checked) => {
                  if (!interactionsLocked) selection.toggleRow(item.id, checked);
                }}
                onSetStatus={async (nextStatus) => {
                  await runMutation(() => setQueueStatus([item.id], nextStatus));
                }}
              />
            );
          })}
        </div>
      )}

      <Pagination
        locale="zh"
        label="待审池分页"
        total={total}
        page={resolvedPage}
        pageSize={pageSize}
        totalPages={totalPages(total, pageSize)}
        pageSizeOptions={ALLOWED_PAGE_SIZES}
        onPageChange={(nextPage) => {
          scrollToListTop(listTopRef.current);
          navigate({ page: nextPage });
        }}
        onPageSizeChange={(nextSize) => {
          scrollToListTop(listTopRef.current);
          navigate({ pageSize: nextSize, page: 1 });
        }}
        ready={!initialLoading}
        busy={refreshing}
      />
    </div>
  );
}

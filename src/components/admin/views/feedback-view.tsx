"use client";

import { X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { PageTitle } from "@/components/admin/form-layout";
import { FormStatus } from "@/components/admin/form-status";
import { FeedbackDetailPanel } from "@/components/admin/views/feedback-detail-panel";
import { FeedbackFilterBar } from "@/components/admin/views/feedback-filter-bar";
import { FeedbackMasterPane } from "@/components/admin/views/feedback-master-pane";
import { IconButton } from "@/components/ui/icon-button";
import {
  ListEmptyState,
  ListErrorStrip,
  OfflineNotice,
} from "@/components/ui/list-state-feedback";
import { TabBar, type TabBarButtonItem } from "@/components/ui/tab-bar";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import type { ActionState } from "@/modules/admin/schemas";
import {
  FEEDBACK_STATUSES,
  FEEDBACK_STATUS_LABEL,
  type AdminFeedbackTicket,
} from "@/modules/community/feedback-contracts";

import {
  FEEDBACK_STATUS_DOT_TONE,
  buildFeedbackUrl,
  isEditableTarget,
  parseFeedbackUrlState,
  type FeedbackNavigationTarget,
  type FeedbackStatusTab,
} from "./feedback-url-helpers";
import { useFeedbackListData } from "./use-feedback-list-data";

export function FeedbackView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlState = parseFeedbackUrlState(searchParams);
  const {
    status: statusTab,
    source: sourceParam,
    category: categoryParam,
    q: qParam,
    pageSize,
    id: urlTicketId,
  } = urlState;

  const [searchDraft, setSearchDraft] = useState<{ base: string; value: string }>({
    base: qParam,
    value: qParam,
  });
  const searchInput = searchDraft.base === qParam ? searchDraft.value : qParam;

  const [statusMsg, setStatusMsg] = useState<ActionState | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});

  const listRef = useRef<HTMLDivElement | null>(null);
  const detailHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const detailPushDepthRef = useRef(0);
  const lastOpenedTicketIdRef = useRef<number | null>(urlTicketId);
  const prevMobileOpenRef = useRef<boolean>(urlTicketId !== null);

  const mobileDetailOpen = urlTicketId !== null;

  const data = useFeedbackListData({
    urlState,
    reloadTick,
    onSyncClampedPage: (clampedPage) => {
      router.replace(asRoute(buildFeedbackUrl(urlState, { page: clampedPage })), { scroll: false });
    },
    onDirectError: (message) => {
      setStatusMsg({ ok: false, error: message });
    },
  });

  const {
    counts,
    items,
    total,
    resolvedPage,
    githubIssuesConfigured,
    initialLoading,
    refreshing,
    activeLoadError,
    directTicket,
    urlTargetMissing,
    selectedItem,
    applyTicketUpdate,
  } = data;

  const selectedIndex =
    selectedItem !== null ? items.findIndex((row) => row.id === selectedItem.id) : -1;

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTo({ top: 0 });
    }
  }, [resolvedPage]);

  useEffect(() => {
    if (urlTicketId !== null) {
      lastOpenedTicketIdRef.current = urlTicketId;
    } else {
      detailPushDepthRef.current = 0;
    }
  }, [urlTicketId]);

  useEffect(() => {
    const isMobile =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(max-width: 1023px)").matches;
    const wasOpen = prevMobileOpenRef.current;
    prevMobileOpenRef.current = mobileDetailOpen;
    if (!isMobile) return;

    if (mobileDetailOpen && selectedItem) {
      const raf = window.requestAnimationFrame(() => {
        detailHeadingRef.current?.focus({ preventScroll: true });
      });
      return () => window.cancelAnimationFrame(raf);
    }

    if (wasOpen && !mobileDetailOpen) {
      const targetId = lastOpenedTicketIdRef.current;
      if (targetId !== null) {
        const raf = window.requestAnimationFrame(() => {
          const btn = listRef.current?.querySelector<HTMLButtonElement>(
            `[data-ticket-id="${targetId}"] button`,
          );
          btn?.focus();
        });
        return () => window.cancelAnimationFrame(raf);
      }
    }
  }, [mobileDetailOpen, selectedItem]);

  const selectTicket = (id: number) => {
    lastOpenedTicketIdRef.current = id;
    setStatusMsg((prev) => (prev?.ok ? null : prev));
    if (id === urlTicketId) return;
    detailPushDepthRef.current += 1;
    router.push(asRoute(buildFeedbackUrl(urlState, { id })), { scroll: false });
  };

  const handleMobileBack = () => {
    if (detailPushDepthRef.current === 1) {
      detailPushDepthRef.current = 0;
      router.back();
      return;
    }
    detailPushDepthRef.current = 0;
    router.replace(asRoute(buildFeedbackUrl(urlState, { id: null })), { scroll: false });
  };

  const stepSelection = (delta: -1 | 1) => {
    if (items.length === 0 || selectedIndex < 0) return;
    const nextIndex = Math.min(Math.max(selectedIndex + delta, 0), items.length - 1);
    if (nextIndex === selectedIndex) return;
    const nextItem = items[nextIndex];
    if (!nextItem) return;
    lastOpenedTicketIdRef.current = nextItem.id;
    setStatusMsg((prev) => (prev?.ok ? null : prev));
    const nextUrl = buildFeedbackUrl(urlState, { id: nextItem.id });
    if (urlTicketId === null) {
      detailPushDepthRef.current += 1;
      router.push(asRoute(nextUrl), { scroll: false });
    } else {
      router.replace(asRoute(nextUrl), { scroll: false });
    }
    const targetBtn = listRef.current?.querySelector<HTMLElement>(
      `[data-ticket-id="${nextItem.id}"]`,
    );
    targetBtn?.scrollIntoView({ block: "nearest" });
  };

  const stepSelectionRef = useRef(stepSelection);
  useEffect(() => {
    stepSelectionRef.current = stepSelection;
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        isEditableTarget(e.target) ||
        document.querySelector("dialog[open]")
      ) {
        return;
      }
      if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        stepSelectionRef.current(1);
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        stepSelectionRef.current(-1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const navigateWith = (next: FeedbackNavigationTarget) => {
    detailPushDepthRef.current = 0;
    const url = buildFeedbackUrl(urlState, {
      q: searchInput,
      page: 1,
      id: null,
      ...next,
    });
    router.push(asRoute(url));
  };

  const reload = () => {
    setReloadTick((n) => n + 1);
  };

  const totalCount = counts.open + counts.investigating + counts.resolved + counts.closed;
  const hasActiveFilters = Boolean(statusTab !== "all" || sourceParam || categoryParam || qParam);

  const handleResetFilters = () => {
    detailPushDepthRef.current = 0;
    setSearchDraft({ base: "", value: "" });
    router.push(asRoute("/admin/feedback"));
  };

  const handleMutated = (nextTicket: AdminFeedbackTicket | null, state: ActionState) => {
    setStatusMsg(state);
    if (nextTicket) {
      applyTicketUpdate(nextTicket);
      reload();
    }
  };

  const handleReplyDraftChange = (ticketId: number, next: string | undefined) => {
    setReplyDrafts((prev) => {
      if (next === undefined) {
        if (!(ticketId in prev)) return prev;
        const copy = { ...prev };
        delete copy[ticketId];
        return copy;
      }
      return { ...prev, [ticketId]: next };
    });
  };

  const tabs: TabBarButtonItem<FeedbackStatusTab>[] = [
    { id: "all", label: "全部", count: totalCount },
    ...FEEDBACK_STATUSES.map((s) => ({
      id: s,
      label: FEEDBACK_STATUS_LABEL[s],
      count: counts[s],
      dotTone: FEEDBACK_STATUS_DOT_TONE[s],
    })),
  ];

  const showEmptyModule =
    !initialLoading &&
    items.length === 0 &&
    !directTicket &&
    !(urlTicketId !== null && !urlTargetMissing);

  const selectedId = selectedItem ? selectedItem.id : null;

  return (
    <div className="space-y-4">
      <PageTitle
        title="用户反馈"
        note="排查 InferYard Studio、CLI 与网页提交的故障报告与需求"
      />

      <OfflineNotice locale="zh" />

      <div className="space-y-rel-group">
        <TabBar
          active={statusTab}
          items={tabs}
          onChange={(next) => navigateWith({ status: next, page: 1, id: null })}
          ariaLabel="按状态筛选反馈"
        />

        <FeedbackFilterBar
          source={sourceParam}
          category={categoryParam}
          searchInput={searchInput}
          hasActiveFilters={hasActiveFilters}
          onSourceChange={(next) => navigateWith({ source: next, page: 1, id: null })}
          onCategoryChange={(next) => navigateWith({ category: next, page: 1, id: null })}
          onSearchChange={(next) => setSearchDraft({ base: qParam, value: next })}
          onClearSearch={() => {
            setSearchDraft({ base: qParam, value: "" });
            if (qParam) navigateWith({ q: "", page: 1, id: null });
          }}
          onSubmit={(e) => {
            e.preventDefault();
            navigateWith({ q: searchInput, page: 1, id: null });
          }}
          onReset={handleResetFilters}
        />
      </div>

      {activeLoadError && (
        <ListErrorStrip message={activeLoadError} onRetry={reload} locale="zh" />
      )}

      {statusMsg && (
        <div className="relative">
          <FormStatus state={statusMsg} className="pe-12" />
          <IconButton
            variant="ghost"
            size="sm"
            label="关闭提示"
            onClick={() => setStatusMsg(null)}
            className="absolute top-1/2 end-2 -translate-y-1/2 max-sm:min-h-11 max-sm:min-w-11"
          >
            <X size={14} strokeWidth={1.5} aria-hidden="true" />
          </IconButton>
        </div>
      )}

      {initialLoading ? (
        <div className="border border-rule p-8 font-mono text-xs text-ink-3">
          正在加载反馈列表...
        </div>
      ) : showEmptyModule ? (
        !activeLoadError && (
          <ListEmptyState
            kind={hasActiveFilters || urlTargetMissing ? "no-match" : "empty"}
            message={
              urlTargetMissing
                ? `未找到反馈工单 #${urlTicketId}，可能已被删除。`
                : "当前筛选条件下暂无反馈记录。"
            }
            onReset={hasActiveFilters || urlTargetMissing ? handleResetFilters : undefined}
            locale="zh"
          />
        )
      ) : (
        <div className="grid grid-cols-1 border border-rule-strong bg-paper lg:grid-cols-[minmax(300px,360px)_minmax(0,1fr)] xl:grid-cols-[380px_minmax(0,1fr)]">
          <FeedbackMasterPane
            items={items}
            total={total}
            page={resolvedPage}
            pageSize={pageSize}
            initialLoading={initialLoading}
            refreshing={refreshing}
            selectedId={selectedId}
            showStatusBadge={statusTab === "all"}
            mobileDetailOpen={mobileDetailOpen}
            replyDrafts={replyDrafts}
            listRef={listRef}
            onSelectTicket={selectTicket}
            onPageChange={(nextPage) => {
              if (listRef.current) listRef.current.scrollTo({ top: 0 });
              navigateWith({ page: nextPage, id: null });
            }}
          />

          <section
            aria-label="反馈工单详情"
            className={cn(
              "min-w-0 lg:flex lg:max-h-[calc(100dvh-13rem)] lg:min-h-[28rem] lg:flex-col",
              mobileDetailOpen ? "flex flex-col" : "hidden lg:flex",
            )}
          >
            {selectedItem ? (
              <FeedbackDetailPanel
                key={selectedItem.id}
                item={selectedItem}
                index={selectedIndex}
                total={items.length}
                githubIssuesConfigured={githubIssuesConfigured}
                replyDraft={replyDrafts[selectedItem.id]}
                headingRef={detailHeadingRef}
                onReplyDraftChange={(next) => handleReplyDraftChange(selectedItem.id, next)}
                onMutated={handleMutated}
                onStep={stepSelection}
                onMobileBack={handleMobileBack}
              />
            ) : (
              <div className="flex h-full min-h-64 flex-col items-center justify-center gap-3 p-8 text-center text-sm text-ink-3">
                <p>
                  {urlTargetMissing
                    ? `未找到反馈工单 #${urlTicketId}，可能已被删除；可从左侧选择其他工单。`
                    : urlTicketId !== null
                      ? `正在加载反馈工单 #${urlTicketId}...`
                      : "从左侧选择一条反馈查看详情。"}
                </p>
                {mobileDetailOpen && (
                  <button
                    type="button"
                    onClick={handleMobileBack}
                    className="min-h-11 cursor-pointer border border-rule bg-paper px-inset-control-compact-x py-inset-control-y font-mono text-xs text-ink hover:border-rule-strong lg:hidden"
                  >
                    返回列表
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

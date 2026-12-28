"use client";

import { Search, X } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { PageTitle } from "@/components/admin/form-layout";
import { FormStatus } from "@/components/admin/form-status";
import { FeedbackDetailPanel } from "@/components/admin/views/feedback-detail-panel";
import { FeedbackListItem } from "@/components/admin/views/feedback-list-item";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/forms";
import { IconButton } from "@/components/ui/icon-button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { TabBar, type TabBarButtonItem, type TabDotTone } from "@/components/ui/tab-bar";
import { asRoute } from "@/lib/routes";
import { fetchAdminFeedback } from "@/modules/admin/feedback-client-api";
import type { ActionState } from "@/modules/admin/schemas";
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_CATEGORY_LABEL,
  FEEDBACK_SOURCES,
  FEEDBACK_SOURCE_LABEL,
  FEEDBACK_STATUSES,
  FEEDBACK_STATUS_LABEL,
  type AdminFeedbackTicket,
  type FeedbackCategory,
  type FeedbackSource,
  type FeedbackStatus,
  type FeedbackStatusCounts,
} from "@/modules/community/feedback-contracts";

import { errorToActionState } from "./admin-view-helpers";

type StatusTab = "all" | FeedbackStatus;

function parseStatusTab(raw: string | null): StatusTab {
  if (raw && FEEDBACK_STATUSES.includes(raw as FeedbackStatus)) {
    return raw as FeedbackStatus;
  }
  return "all";
}

function parseSource(raw: string | null): FeedbackSource | "" {
  return raw && FEEDBACK_SOURCES.includes(raw as FeedbackSource) ? (raw as FeedbackSource) : "";
}

function parseCategory(raw: string | null): FeedbackCategory | "" {
  return raw && FEEDBACK_CATEGORIES.includes(raw as FeedbackCategory) ? (raw as FeedbackCategory) : "";
}

function parsePositiveId(raw: string | null): number | null {
  if (!raw) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

const FEEDBACK_STATUS_DOT_TONE: Record<FeedbackStatus, TabDotTone> = {
  open: "amber",
  investigating: "seal",
  resolved: "ink",
  closed: "muted",
};

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) {
    return true;
  }
  return Boolean(
    target.closest('[role="menu"], [role="menuitem"], [role="tablist"], [aria-haspopup="menu"]'),
  );
}

interface FeedbackNavigationFilterPatch {
  status?: StatusTab;
  source?: FeedbackSource | "";
  category?: FeedbackCategory | "";
}

interface FeedbackNavigationQueryPatch {
  q?: string;
}

type FeedbackNavigationTarget = FeedbackNavigationFilterPatch & FeedbackNavigationQueryPatch;

export function FeedbackView() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const statusTab = parseStatusTab(searchParams.get("status"));
  const sourceParam = parseSource(searchParams.get("source"));
  const categoryParam = parseCategory(searchParams.get("category"));
  const qParam = searchParams.get("q") ?? "";
  const urlTicketId = parsePositiveId(searchParams.get("id"));

  const [searchDraft, setSearchDraft] = useState<{ base: string; value: string }>({
    base: qParam,
    value: qParam,
  });
  const searchInput = searchDraft.base === qParam ? searchDraft.value : qParam;

  const [counts, setCounts] = useState<FeedbackStatusCounts>({
    open: 0,
    investigating: 0,
    resolved: 0,
    closed: 0,
  });
  const [items, setItems] = useState<AdminFeedbackTicket[]>([]);
  const [githubIssuesConfigured, setGithubIssuesConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<ActionState | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [selectedId, setSelectedId] = useState<number | null>(urlTicketId);
  const [missingUrlTicketId, setMissingUrlTicketId] = useState<number | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(Boolean(urlTicketId));
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});

  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetchAdminFeedback({
          status: statusTab,
          source: sourceParam,
          category: categoryParam,
          q: qParam,
        });
        if (cancelled) return;
        let nextItems = res.items;
        let missingId: number | null = null;
        if (urlTicketId !== null && !nextItems.some((row) => row.id === urlTicketId)) {
          const direct = await fetchAdminFeedback({ status: "all", q: `#${urlTicketId}` });
          if (cancelled) return;
          const exact = direct.items.find((row) => row.id === urlTicketId);
          if (exact) {
            nextItems = [exact, ...nextItems.filter((row) => row.id !== exact.id)];
          } else {
            missingId = urlTicketId;
          }
        }
        setCounts(res.counts);
        setItems(nextItems);
        setMissingUrlTicketId(missingId);
        setGithubIssuesConfigured(res.githubIssuesConfigured);
      } catch (err) {
        if (!cancelled) setStatusMsg(errorToActionState(err, "加载用户反馈失败"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [statusTab, sourceParam, categoryParam, qParam, urlTicketId, reloadTick]);

  const urlTargetMissing =
    missingUrlTicketId !== null &&
    missingUrlTicketId === urlTicketId &&
    (selectedId === null || selectedId === urlTicketId);

  const effectiveSelectedId =
    selectedId !== null && items.some((row) => row.id === selectedId)
      ? selectedId
      : urlTargetMissing
        ? null
        : urlTicketId !== null && items.some((row) => row.id === urlTicketId)
          ? urlTicketId
          : (items[0]?.id ?? null);

  const selectedIndex =
    effectiveSelectedId !== null ? items.findIndex((row) => row.id === effectiveSelectedId) : -1;
  const selectedItem = selectedIndex >= 0 ? items[selectedIndex] : null;

  const selectTicket = useCallback((id: number, openMobile = false) => {
    setSelectedId(id);
    if (openMobile) setMobileDetailOpen(true);
    setStatusMsg((prev) => (prev?.ok ? null : prev));
  }, []);

  const stepSelection = useCallback(
    (delta: -1 | 1) => {
      if (items.length === 0 || selectedIndex < 0) return;
      const nextIndex = Math.min(Math.max(selectedIndex + delta, 0), items.length - 1);
      if (nextIndex === selectedIndex) return;
      const nextItem = items[nextIndex];
      if (!nextItem) return;
      selectTicket(nextItem.id);
      const listEl = listRef.current;
      const targetBtn = listEl?.querySelector<HTMLElement>(`[data-ticket-id="${nextItem.id}"]`);
      targetBtn?.scrollIntoView({ block: "nearest" });
    },
    [items, selectedIndex, selectTicket],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        isEditableElement(e.target) ||
        document.querySelector("dialog[open]")
      ) {
        return;
      }
      if (e.key === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        stepSelection(1);
      } else if (e.key === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        stepSelection(-1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [stepSelection]);

  const navigateWith = (next: FeedbackNavigationTarget) => {
    const params = new URLSearchParams();
    const s = next.status ?? statusTab;
    const src = next.source ?? sourceParam;
    const cat = next.category ?? categoryParam;
    const q = (next.q ?? searchInput).trim();
    if (s !== "all") params.set("status", s);
    if (src) params.set("source", src);
    if (cat) params.set("category", cat);
    if (q) params.set("q", q);
    const qs = params.toString();
    setMobileDetailOpen(false);
    router.push(asRoute(qs ? `/admin/feedback?${qs}` : "/admin/feedback"));
  };

  const totalCount = counts.open + counts.investigating + counts.resolved + counts.closed;
  const hasActiveFilters = Boolean(statusTab !== "all" || sourceParam || categoryParam || qParam);

  const handleApplyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    navigateWith({ q: searchInput });
  };

  const handleResetFilters = () => {
    setSearchDraft({ base: "", value: "" });
    setMobileDetailOpen(false);
    router.push(asRoute("/admin/feedback"));
  };

  const handleMutated = (nextTicket: AdminFeedbackTicket | null, state: ActionState) => {
    setStatusMsg(state);
    if (nextTicket) {
      setItems((prev) => prev.map((row) => (row.id === nextTicket.id ? nextTicket : row)));
      setReloadTick((n) => n + 1);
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

  const tabs: TabBarButtonItem<StatusTab>[] = [
    { id: "all", label: "全部", count: totalCount },
    ...FEEDBACK_STATUSES.map((s) => ({
      id: s,
      label: FEEDBACK_STATUS_LABEL[s],
      count: counts[s] ?? 0,
      dotTone: FEEDBACK_STATUS_DOT_TONE[s],
    })),
  ];

  return (
    <div className="space-y-4">
      <PageTitle
        title="用户反馈"
        note="排查 InferYard Studio、CLI 与网页提交的故障报告与需求"
      />

      <div className="space-y-rel-group">
        <TabBar
          active={statusTab}
          items={tabs}
          onChange={(next) => navigateWith({ status: next })}
          ariaLabel="按状态筛选反馈"
        />

        <form
          onSubmit={handleApplyFilters}
          className="grid gap-rel-group sm:grid-cols-[140px_165px_minmax(0,1fr)_auto]"
        >
          <Select
            controlSize="sm"
            value={sourceParam}
            onChange={(e) => navigateWith({ source: e.target.value as FeedbackSource | "" })}
            aria-label="按来源筛选"
            className="text-xs"
          >
            <option value="">全部来源</option>
            {FEEDBACK_SOURCES.map((s) => (
              <option key={s} value={s}>
                {FEEDBACK_SOURCE_LABEL[s]}
              </option>
            ))}
          </Select>

          <Select
            controlSize="sm"
            value={categoryParam}
            onChange={(e) => navigateWith({ category: e.target.value as FeedbackCategory | "" })}
            aria-label="按分类筛选"
            className="text-xs"
          >
            <option value="">全部分类</option>
            {FEEDBACK_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {FEEDBACK_CATEGORY_LABEL[c]}
              </option>
            ))}
          </Select>

          <div className="relative">
            <Search
              size={14}
              strokeWidth={1.5}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 start-3 -translate-y-1/2 text-ink-3"
            />
            <Input
              controlSize="sm"
              value={searchInput}
              onChange={(e) => setSearchDraft({ base: qParam, value: e.target.value })}
              placeholder="搜索标题、正文、错误码或 #编号..."
              className="pe-8 ps-8 text-xs"
            />
            {searchInput && (
              <button
                type="button"
                aria-label="清空搜索词"
                onClick={() => {
                  setSearchDraft({ base: qParam, value: "" });
                  if (qParam) navigateWith({ q: "" });
                }}
                className="absolute top-1/2 end-2 -translate-y-1/2 cursor-pointer p-1 text-ink-3 hover:text-ink"
              >
                <X size={14} strokeWidth={1.5} aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-rel-tight">
            <Button type="submit" variant="outline" size="sm" className="h-9">
              搜索
            </Button>
            {hasActiveFilters && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-9"
                onClick={handleResetFilters}
              >
                重置
              </Button>
            )}
          </div>
        </form>
      </div>

      {statusMsg && (
        <div className="relative">
          <FormStatus state={statusMsg} className="pe-12" />
          <IconButton
            variant="ghost"
            size="sm"
            label="关闭提示"
            onClick={() => setStatusMsg(null)}
            className="absolute top-1/2 end-2 -translate-y-1/2"
          >
            <X size={14} strokeWidth={1.5} aria-hidden="true" />
          </IconButton>
        </div>
      )}

      {loading ? (
        <div className="border border-rule p-8 font-mono text-xs text-ink-3">
          正在加载反馈列表...
        </div>
      ) : items.length === 0 ? (
        <div className="border border-rule p-8 text-sm text-ink-3">
          {urlTargetMissing
            ? `未找到反馈工单 #${missingUrlTicketId}，可能已被删除。`
            : "当前筛选条件下暂无反馈记录。"}
        </div>
      ) : (
        <div className="grid grid-cols-1 border border-rule-strong bg-paper lg:grid-cols-[minmax(300px,360px)_minmax(0,1fr)] xl:grid-cols-[380px_minmax(0,1fr)]">
          <aside
            aria-label="反馈工单列表"
            className={`min-w-0 bg-paper lg:flex lg:max-h-[calc(100dvh-13rem)] lg:flex-col lg:border-e lg:border-rule ${
              mobileDetailOpen ? "hidden lg:flex" : "block"
            }`}
          >
            <div className="flex shrink-0 items-center justify-between border-b border-rule px-4 py-2 font-mono text-[11px] text-ink-3">
              <span className="tabular-nums">共 {items.length} 条</span>
              <span className="hidden lg:inline">J / K 切换</span>
            </div>

            <ScrollArea
              axis="y"
              variant="menu"
              overscrollContain
              fill
              viewportRef={listRef}
              className="min-w-0 lg:flex-1"
            >
              {items.map((item) => (
                <div key={item.id} data-ticket-id={item.id} className="min-w-0">
                  <FeedbackListItem
                    item={item}
                    selected={item.id === effectiveSelectedId}
                    showStatusBadge={statusTab === "all"}
                    hasUnsavedDraft={
                      item.id in replyDrafts &&
                      replyDrafts[item.id].replace(/\r\n?/g, "\n").trim() !== item.admin_reply
                    }
                    onSelect={() => selectTicket(item.id, true)}
                  />
                </div>
              ))}
            </ScrollArea>
          </aside>

          <section
            aria-label="反馈工单详情"
            className={`min-w-0 lg:flex lg:max-h-[calc(100dvh-13rem)] lg:min-h-[28rem] lg:flex-col ${
              mobileDetailOpen ? "flex flex-col" : "hidden lg:flex"
            }`}
          >
            {selectedItem ? (
              <FeedbackDetailPanel
                key={selectedItem.id}
                item={selectedItem}
                index={selectedIndex}
                total={items.length}
                githubIssuesConfigured={githubIssuesConfigured}
                replyDraft={replyDrafts[selectedItem.id]}
                onReplyDraftChange={(next) => handleReplyDraftChange(selectedItem.id, next)}
                onMutated={handleMutated}
                onStep={stepSelection}
                onMobileBack={() => setMobileDetailOpen(false)}
              />
            ) : (
              <div className="flex h-full min-h-64 flex-col items-center justify-center gap-3 p-8 text-center text-sm text-ink-3">
                <p>
                  {urlTargetMissing
                    ? `未找到反馈工单 #${missingUrlTicketId}，可能已被删除；可从左侧选择其他工单。`
                    : "从左侧选择一条反馈查看详情。"}
                </p>
                {mobileDetailOpen && (
                  <button
                    type="button"
                    onClick={() => setMobileDetailOpen(false)}
                    className="cursor-pointer border border-rule bg-paper px-inset-control-compact-x py-inset-control-y font-mono text-xs text-ink hover:border-rule-strong lg:hidden"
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

"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { PageTitle } from "@/components/admin/form-layout";
import { FormStatus } from "@/components/admin/form-status";
import { FeedbackTicketCard } from "@/components/admin/views/feedback-ticket-card";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/forms";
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

export function FeedbackView() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const statusTab = parseStatusTab(searchParams.get("status"));
  const sourceParam = parseSource(searchParams.get("source"));
  const categoryParam = parseCategory(searchParams.get("category"));
  const qParam = searchParams.get("q") ?? "";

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

  useEffect(() => {
    let cancelled = false;
    void fetchAdminFeedback({
      status: statusTab,
      source: sourceParam,
      category: categoryParam,
      q: qParam,
    })
      .then((res) => {
        if (cancelled) return;
        setCounts(res.counts);
        setItems(res.items);
        setGithubIssuesConfigured(res.githubIssuesConfigured);
      })
      .catch((err) => {
        if (!cancelled) setStatusMsg(errorToActionState(err, "加载用户反馈失败"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [statusTab, sourceParam, categoryParam, qParam, reloadTick]);

  const navigateWith = (next: {
    status?: StatusTab;
    source?: FeedbackSource | "";
    category?: FeedbackCategory | "";
    q?: string;
  }) => {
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
    router.push(asRoute(qs ? `/admin/feedback?${qs}` : "/admin/feedback"));
  };

  const totalCount = counts.open + counts.investigating + counts.resolved + counts.closed;

  const handleApplyFilters = (e: React.FormEvent) => {
    e.preventDefault();
    navigateWith({ q: searchInput });
  };

  const handleResetFilters = () => {
    setSearchDraft({ base: "", value: "" });
    router.push(asRoute("/admin/feedback"));
  };

  const handleMutated = (nextTicket: AdminFeedbackTicket | null, state: ActionState) => {
    setStatusMsg(state);
    if (nextTicket) {
      setItems((prev) => prev.map((row) => (row.id === nextTicket.id ? nextTicket : row)));
      setReloadTick((n) => n + 1);
    }
  };

  const tabs: Array<{ key: StatusTab; label: string; count: number }> = [
    { key: "all", label: "全部", count: totalCount },
    ...FEEDBACK_STATUSES.map((s) => ({
      key: s,
      label: FEEDBACK_STATUS_LABEL[s],
      count: counts[s] ?? 0,
    })),
  ];

  return (
    <div className="space-y-6">
      <PageTitle
        title="用户反馈"
        note="统一排查 InferYard Studio、CLI 与网页提交的故障报告、功能建议与模型需求"
      />

      <div className="flex flex-wrap gap-2 border-b border-rule-strong pb-3">
        {tabs.map((tab) => {
          const active = tab.key === statusTab;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => navigateWith({ status: tab.key })}
              className={`cursor-pointer border px-3 py-1.5 font-mono text-xs tracking-[0.08em] transition-colors ${
                active
                  ? "border-ink bg-ink text-paper"
                  : "border-rule text-ink-2 hover:border-ink hover:text-ink"
              }`}
            >
              {tab.label} ({tab.count})
            </button>
          );
        })}
      </div>

      <form
        onSubmit={handleApplyFilters}
        className="grid gap-3 border-b border-rule pb-4 sm:grid-cols-[150px_180px_1fr_auto]"
      >
        <Select
          value={sourceParam}
          onChange={(e) => {
            const next = e.target.value as FeedbackSource | "";
            navigateWith({ source: next });
          }}
          aria-label="按来源筛选"
          className="h-9 text-xs"
        >
          <option value="">全部来源</option>
          {FEEDBACK_SOURCES.map((s) => (
            <option key={s} value={s}>
              {FEEDBACK_SOURCE_LABEL[s]}
            </option>
          ))}
        </Select>

        <Select
          value={categoryParam}
          onChange={(e) => {
            const next = e.target.value as FeedbackCategory | "";
            navigateWith({ category: next });
          }}
          aria-label="按分类筛选"
          className="h-9 text-xs"
        >
          <option value="">全部分类</option>
          {FEEDBACK_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {FEEDBACK_CATEGORY_LABEL[c]}
            </option>
          ))}
        </Select>

        <Input
          value={searchInput}
          onChange={(e) => setSearchDraft({ base: qParam, value: e.target.value })}
          placeholder="搜索标题、正文、错误码或 #编号..."
          className="h-9 text-xs"
        />

        <div className="flex items-center gap-2">
          <Button type="submit" variant="outline" size="sm" className="h-9">
            筛选
          </Button>
          {(statusTab !== "all" || sourceParam || categoryParam || qParam) && (
            <Button type="button" variant="ghost" size="sm" className="h-9" onClick={handleResetFilters}>
              重置
            </Button>
          )}
        </div>
      </form>

      {!loading && !githubIssuesConfigured && (
        <p className="border border-rule px-4 py-2.5 font-mono text-xs leading-5 text-ink-3">
          提示：未配置 GITHUB_ISSUES_TOKEN 时，点击「预填 GitHub Issue」会直接打开预填好正文的新建 Issue 页面，创建后可将链接粘贴回工单保存。
        </p>
      )}

      <FormStatus state={statusMsg} />

      {loading ? (
        <div className="border border-rule p-6 font-mono text-xs text-ink-3">正在加载反馈列表...</div>
      ) : items.length === 0 ? (
        <p className="border border-rule p-6 text-sm text-ink-3">当前筛选条件下暂无反馈记录。</p>
      ) : (
        <div className="border-b border-ink">
          {items.map((item) => (
            <FeedbackTicketCard
              key={item.id}
              item={item}
              githubIssuesConfigured={githubIssuesConfigured}
              onMutated={handleMutated}
            />
          ))}
        </div>
      )}
    </div>
  );
}

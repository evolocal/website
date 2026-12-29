"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { PageTitle } from "@/components/admin/form-layout";
import { FormStatus } from "@/components/admin/form-status";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/forms";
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
import { fetchBenchmarks } from "@/modules/admin/client-api";
import type { AdminBenchmarkRow } from "@/modules/admin/client-types";
import type { ActionState } from "@/modules/admin/schemas";
import {
  SUBMISSION_STATUSES,
  SUBMISSION_STATUS_LABEL,
  SUPPORTED_SUITE_MAJORS,
  type SubmissionStatus,
} from "@/modules/community/contracts";
import { ALLOWED_PAGE_SIZES } from "@/modules/content/contracts";
import { totalPages } from "@/modules/content/filters";

import {
  buildAdminListUrl,
  errorMessageOf,
  parseAdminPage,
  parseAdminPageSize,
} from "./admin-view-helpers";
import { BenchmarkCard } from "./benchmark-card";

export { BenchmarkCard } from "./benchmark-card";

const SUBMISSION_STATUS_DOT_TONE: Record<SubmissionStatus, TabDotTone> = {
  pending: "amber",
  approved: "seal",
  rejected: "red",
  withdrawn: "muted",
};

const SUITE_OPTIONS = Object.keys(SUPPORTED_SUITE_MAJORS);

export function BenchmarksView() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const rawStatus = searchParams.get("status");
  const status: SubmissionStatus =
    SUBMISSION_STATUSES.find((item) => item === rawStatus) ?? "pending";
  const rawSuite = searchParams.get("suite");
  const suite = SUITE_OPTIONS.find((item) => item === rawSuite) ?? "";
  const qParam = searchParams.get("q") ?? "";
  const page = parseAdminPage(searchParams.get("page"));
  const pageSize = parseAdminPageSize(searchParams.get("pageSize"));

  const [counts, setCounts] = useState<Record<SubmissionStatus, number>>({
    pending: 0,
    approved: 0,
    rejected: 0,
    withdrawn: 0,
  });
  const [items, setItems] = useState<AdminBenchmarkRow[]>([]);
  const [total, setTotal] = useState(0);
  const [resolvedPage, setResolvedPage] = useState(page);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [fetchedKey, setFetchedKey] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<{ key: string; message: string } | null>(null);
  const [statusMsg, setStatusMsg] = useState<ActionState | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const requestSeqRef = useRef(0);
  const listTopRef = useRef<HTMLDivElement | null>(null);

  const queryKey = JSON.stringify({ status, suite, qParam, page, pageSize, reloadTick });
  const isPending = fetchedKey !== queryKey;
  const initialLoading = !hasLoadedOnce && isPending;
  const refreshing = hasLoadedOnce && isPending;
  const activeLoadError = loadError && loadError.key === queryKey ? loadError.message : null;

  const navigate = (overrides: Record<string, string | number | undefined>) => {
    const url = buildAdminListUrl("/admin/benchmarks", {
      status,
      suite: suite || undefined,
      q: qParam || undefined,
      page: 1,
      pageSize,
      ...overrides,
    });
    router.push(asRoute(url));
  };

  useEffect(() => {
    const seq = ++requestSeqRef.current;
    void fetchBenchmarks({
      status,
      page,
      pageSize,
      suite: suite || undefined,
      q: qParam || undefined,
    })
      .then((res) => {
        if (requestSeqRef.current !== seq) return;
        setCounts(res.counts);
        setItems(res.items);
        setTotal(res.total);
        setResolvedPage(res.page);
        setHasLoadedOnce(true);
        setLoadError(null);
        setFetchedKey(queryKey);
        if (res.page !== page) {
          const syncedUrl = buildAdminListUrl("/admin/benchmarks", {
            status,
            suite: suite || undefined,
            q: qParam || undefined,
            page: res.page,
            pageSize,
          });
          router.replace(asRoute(syncedUrl), { scroll: false });
        }
      })
      .catch((err) => {
        if (requestSeqRef.current !== seq) return;
        setLoadError({ key: queryKey, message: errorMessageOf(err, "加载测评提交失败") });
        setFetchedKey(queryKey);
      });
  }, [status, suite, qParam, page, pageSize, reloadTick, queryKey, router]);

  const reload = () => {
    setReloadTick((n) => n + 1);
  };

  const handleMutated = async (next: ActionState) => {
    setStatusMsg(next);
    reload();
  };

  const hasFilters = Boolean(suite || qParam);
  const clearFilters = () => navigate({ suite: undefined, q: undefined, page: 1 });

  const tabs: TabBarButtonItem<SubmissionStatus>[] = SUBMISSION_STATUSES.map((tab) => ({
    id: tab,
    label: SUBMISSION_STATUS_LABEL[tab],
    count: counts[tab] ?? 0,
    dotTone: SUBMISSION_STATUS_DOT_TONE[tab],
  }));

  return (
    <div ref={listTopRef} className="space-y-6">
      <PageTitle title="测评审核" note="核实社区提交的 InferYard 实测结果并管理提交者信任等级" />

      <OfflineNotice locale="zh" />

      <TabBar
        active={status}
        items={tabs}
        onChange={(tab) => navigate({ status: tab, page: 1 })}
        ariaLabel="按审核状态筛选测评"
      />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const qVal = String(new FormData(e.currentTarget).get("q") ?? "").trim();
          navigate({ q: qVal || undefined, page: 1 });
        }}
        className="flex flex-wrap items-center gap-rel-group"
      >
        <Select
          controlSize="sm"
          value={suite}
          onChange={(e) => navigate({ suite: e.target.value || undefined, page: 1 })}
          className="w-48 font-mono text-xs"
          aria-label="按测试集筛选"
        >
          <option value="">全部测试集</option>
          {SUITE_OPTIONS.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </Select>

        <Input
          key={qParam}
          controlSize="sm"
          name="q"
          defaultValue={qParam}
          placeholder="搜索模型、硬件或提交者..."
          className="w-56 text-xs"
        />

        <Button type="submit" variant="outline" size="sm" className="h-9 max-sm:min-h-11">
          筛选
        </Button>

        {hasFilters && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9 max-sm:min-h-11"
            onClick={clearFilters}
          >
            重置
          </Button>
        )}
      </form>

      {activeLoadError && (
        <ListErrorStrip message={activeLoadError} onRetry={reload} locale="zh" />
      )}

      <FormStatus state={statusMsg} />

      {initialLoading ? (
        <div className="border border-rule p-6 font-mono text-xs text-ink-3">正在加载测评记录...</div>
      ) : items.length === 0 ? (
        !activeLoadError && (
          <ListEmptyState
            kind={hasFilters ? "no-match" : "empty"}
            message={
              hasFilters
                ? "当前筛选条件下暂无匹配的测评记录。"
                : `当前「${SUBMISSION_STATUS_LABEL[status]}」状态下暂无记录。`
            }
            onReset={hasFilters ? clearFilters : undefined}
            locale="zh"
          />
        )
      ) : (
        <div
          aria-busy={refreshing || undefined}
          className={cn(
            "border-b border-ink transition-opacity",
            refreshing && "pointer-events-none opacity-60",
          )}
        >
          {items.map((item) => (
            <BenchmarkCard key={item.id} item={item} onMutated={handleMutated} />
          ))}
        </div>
      )}

      <Pagination
        locale="zh"
        label="测评审核分页"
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

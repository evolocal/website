"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { PageTitle } from "@/components/admin/form-layout";
import { FormStatus } from "@/components/admin/form-status";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/forms";
import {
  ListEmptyState,
  ListErrorStrip,
  OfflineNotice,
} from "@/components/ui/list-state-feedback";
import { Pagination } from "@/components/ui/pagination";
import { ScrollArea } from "@/components/ui/scroll-area";
import { scrollToListTop } from "@/lib/list-return-state";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import {
  fetchSources,
  setSourceAutoApproveApi,
  setSourceEnabledApi,
} from "@/modules/admin/client-api";
import type { AdminSourceRow } from "@/modules/admin/client-types";
import type { ActionState } from "@/modules/admin/schemas";
import {
  ALLOWED_PAGE_SIZES,
  SOURCE_TRUST_LABELS,
  SOURCE_TYPE_LABELS,
} from "@/modules/content/contracts";
import { clampPage, parseStrictPositiveInt, totalPages } from "@/modules/content/filters";

import {
  buildAdminListUrl,
  errorMessageOf,
  errorToActionState,
  formatDateTime,
  parseAdminPage,
  parseAdminPageSize,
} from "./admin-view-helpers";
import { ExpandableErrorCell } from "./expandable-error-cell";
import { SourceEditView } from "./source-edit-view";

const SOURCE_STATUS_FILTERS = ["all", "enabled", "disabled", "error"] as const;
type SourceStatusFilter = (typeof SOURCE_STATUS_FILTERS)[number];

const SOURCE_STATUS_LABELS: Record<SourceStatusFilter, string> = {
  all: "全部状态",
  enabled: "已启用",
  disabled: "已停用",
  error: "存在异常",
};

export function SourcesView() {
  const searchParams = useSearchParams();
  if (searchParams.get("new") === "1") return <SourceEditView />;
  const editId = parseStrictPositiveInt(searchParams.get("id"));
  if (editId !== undefined) return <SourceEditView id={editId} />;
  return <SourcesListView />;
}

function matchesSourceFilter(
  row: AdminSourceRow,
  statusFilter: SourceStatusFilter,
  query: string,
): boolean {
  if (statusFilter === "enabled" && !row.enabled) return false;
  if (statusFilter === "disabled" && row.enabled) return false;
  if (statusFilter === "error" && !(row.last_error && row.last_error.trim())) return false;
  if (!query) return true;
  const haystacks = [
    row.name,
    row.url ?? "",
    row.query ?? "",
    row.last_error ?? "",
    SOURCE_TYPE_LABELS[row.type],
    SOURCE_TRUST_LABELS[row.trust],
  ];
  return haystacks.some((field) => field.toLowerCase().includes(query));
}

function SourcesListView() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const rawStatus = searchParams.get("status");
  const statusFilter: SourceStatusFilter =
    SOURCE_STATUS_FILTERS.find((item) => item === rawStatus) ?? "all";
  const qParam = searchParams.get("q") ?? "";
  const page = parseAdminPage(searchParams.get("page"));
  const pageSize = parseAdminPageSize(searchParams.get("pageSize"));

  const [items, setItems] = useState<AdminSourceRow[]>([]);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [fetchedKey, setFetchedKey] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<{ key: string; message: string } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<ActionState | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const requestSeqRef = useRef(0);
  const listTopRef = useRef<HTMLDivElement | null>(null);

  const fetchKey = String(reloadTick);
  const isPending = fetchedKey !== fetchKey;
  const initialLoading = !hasLoadedOnce && isPending;
  const refreshing = hasLoadedOnce && isPending;
  const activeLoadError = loadError && loadError.key === fetchKey ? loadError.message : null;

  const navigate = (overrides: Record<string, string | number | undefined>) => {
    const nextStatus = overrides.status !== undefined ? overrides.status : statusFilter;
    const url = buildAdminListUrl("/admin/sources", {
      status: nextStatus === "all" ? undefined : nextStatus,
      q: qParam || undefined,
      page: 1,
      pageSize,
      ...overrides,
      ...(overrides.status === "all" ? { status: undefined } : {}),
    });
    router.push(asRoute(url));
  };

  useEffect(() => {
    const seq = ++requestSeqRef.current;
    void fetchSources()
      .then((res) => {
        if (requestSeqRef.current !== seq) return;
        setItems(res.items);
        setHasLoadedOnce(true);
        setLoadError(null);
        setFetchedKey(fetchKey);
      })
      .catch((err) => {
        if (requestSeqRef.current !== seq) return;
        setLoadError({ key: fetchKey, message: errorMessageOf(err, "加载来源列表失败") });
        setFetchedKey(fetchKey);
      });
  }, [reloadTick, fetchKey]);

  const normalizedQuery = qParam.trim().toLowerCase();
  const filteredItems = items.filter((row) =>
    matchesSourceFilter(row, statusFilter, normalizedQuery),
  );

  const filteredTotal = filteredItems.length;
  const resolvedPage = clampPage(page, filteredTotal, pageSize);
  const pageCount = totalPages(filteredTotal, pageSize);
  const pageStart = (resolvedPage - 1) * pageSize;
  const pageItems = filteredItems.slice(pageStart, pageStart + pageSize);

  useEffect(() => {
    if (!hasLoadedOnce || resolvedPage === page) return;
    const syncedUrl = buildAdminListUrl("/admin/sources", {
      status: statusFilter === "all" ? undefined : statusFilter,
      q: qParam || undefined,
      page: resolvedPage,
      pageSize,
    });
    router.replace(asRoute(syncedUrl), { scroll: false });
  }, [hasLoadedOnce, resolvedPage, page, statusFilter, qParam, pageSize, router]);

  const reload = () => {
    setReloadTick((n) => n + 1);
  };

  const handleToggle = async (key: string, fn: () => Promise<unknown>) => {
    setBusyKey(key);
    setStatusMsg(null);
    try {
      await fn();
      reload();
    } catch (err) {
      setStatusMsg(errorToActionState(err));
    } finally {
      setBusyKey(null);
    }
  };

  const hasFilters = Boolean(statusFilter !== "all" || qParam.trim());
  const clearFilters = () => navigate({ status: "all", q: undefined, page: 1 });

  return (
    <div ref={listTopRef} className="space-y-6">
      <PageTitle
        title="抓取来源"
        note={
          hasFilters
            ? `筛选命中 ${filteredTotal} / ${items.length} 个白名单来源`
            : `共 ${items.length} 个白名单来源`
        }
        actions={
          <ButtonLink
            href={asRoute("/admin/sources?new=1")}
            variant="solid"
            size="sm"
            className="max-sm:min-h-11"
          >
            添加来源
          </ButtonLink>
        }
      />

      <OfflineNotice locale="zh" />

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
          value={statusFilter}
          onChange={(e) => {
            const matched = SOURCE_STATUS_FILTERS.find((item) => item === e.target.value) ?? "all";
            navigate({ status: matched, page: 1 });
          }}
          className="w-36 text-xs"
          aria-label="按来源状态筛选"
        >
          {SOURCE_STATUS_FILTERS.map((item) => (
            <option key={item} value={item}>
              {SOURCE_STATUS_LABELS[item]}
            </option>
          ))}
        </Select>

        <Input
          key={qParam}
          controlSize="sm"
          name="q"
          defaultValue={qParam}
          placeholder="搜索来源名称、地址或异常..."
          className="w-60 text-xs"
        />

        <Button type="submit" variant="outline" size="sm" className="h-9 max-sm:min-h-11">
          搜索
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
        <div className="border border-rule p-6 font-mono text-xs text-ink-3">正在加载来源列表...</div>
      ) : pageItems.length === 0 ? (
        !activeLoadError && (
          <ListEmptyState
            kind={hasFilters ? "no-match" : "empty"}
            message={hasFilters ? "当前筛选条件下没有匹配的抓取来源。" : "暂无抓取来源。"}
            onReset={hasFilters ? clearFilters : undefined}
            locale="zh"
          />
        )
      ) : (
        <div
          aria-busy={refreshing || undefined}
          className={cn("transition-opacity", refreshing && "pointer-events-none opacity-60")}
        >
          <ScrollArea axis="x" stickyHorizontal>
            <table className="w-full border-collapse border-t border-b border-ink text-start text-sm">
              <thead>
                <tr className="border-b border-rule-strong font-mono text-xs text-ink-3 uppercase">
                  <th className="py-3 pe-4">名称</th>
                  <th className="py-3 pe-4">类型 / 可信度</th>
                  <th className="py-3 pe-4 text-end">最近抓取</th>
                  <th className="py-3 ps-4 pe-4">自动通过</th>
                  <th className="py-3 text-end">启用</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {pageItems.map((row) => (
                  <tr key={row.id}>
                    <td className="py-3 pe-4 align-top">
                      <Link
                        href={asRoute(`/admin/sources?id=${row.id}`)}
                        className="font-medium text-ink no-underline hover:text-seal hover:underline"
                      >
                        {row.name}
                      </Link>
                      {row.last_error && (
                        <div className="mt-rel-atomic">
                          <ExpandableErrorCell
                            text={row.last_error}
                            label={`${row.name} 异常详情`}
                          />
                        </div>
                      )}
                    </td>
                    <td className="py-3 pe-4 align-top font-mono text-xs text-ink-2">
                      {SOURCE_TYPE_LABELS[row.type]} · {SOURCE_TRUST_LABELS[row.trust]}
                    </td>
                    <td className="py-3 pe-4 align-top text-end font-mono text-xs text-ink-3 whitespace-nowrap tabular-nums">
                      {row.last_status ?? "—"} · {formatDateTime(row.last_fetched_at)}
                    </td>
                    <td className="py-3 ps-4 pe-4 align-top">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="max-sm:min-h-11"
                        disabled={busyKey === `auto-${row.id}`}
                        onClick={async () => {
                          await handleToggle(`auto-${row.id}`, () =>
                            setSourceAutoApproveApi(row.id, !row.auto_approve),
                          );
                        }}
                      >
                        {row.auto_approve ? "是" : "否"}
                      </Button>
                    </td>
                    <td className="py-3 align-top text-end whitespace-nowrap">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="max-sm:min-h-11"
                        disabled={busyKey === `en-${row.id}`}
                        onClick={async () => {
                          await handleToggle(`en-${row.id}`, () =>
                            setSourceEnabledApi(row.id, !row.enabled),
                          );
                        }}
                      >
                        <span className={row.enabled ? "text-seal" : "text-ink-3"}>
                          {row.enabled ? "启用" : "停用"}
                        </span>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollArea>
        </div>
      )}

      <Pagination
        locale="zh"
        label="抓取来源分页"
        total={filteredTotal}
        page={resolvedPage}
        pageSize={pageSize}
        totalPages={pageCount}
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

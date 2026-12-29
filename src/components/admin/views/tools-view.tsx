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
import { Tag } from "@/components/ui/tag";
import { scrollToListTop } from "@/lib/list-return-state";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { fetchTools, setToolPublishedApi } from "@/modules/admin/client-api";
import type { AdminToolSummaryRow } from "@/modules/admin/client-types";
import type { ActionState } from "@/modules/admin/schemas";
import { ALLOWED_PAGE_SIZES, TOOL_CATEGORIES, toolCategory } from "@/modules/content/contracts";
import { parseStrictPositiveInt, totalPages } from "@/modules/content/filters";

import {
  buildAdminListUrl,
  buildAdminQueryString,
  errorMessageOf,
  errorToActionState,
  formatShortDate,
  parseAdminPage,
  parseAdminPageSize,
  saveAdminReturnQuery,
} from "./admin-view-helpers";
import { ToolEditView } from "./tool-edit-view";

export function ToolsView() {
  const searchParams = useSearchParams();
  const returnQuery = searchParams.get("return");
  if (searchParams.get("new") === "1") {
    return <ToolEditView returnQuery={returnQuery} />;
  }
  const editId = parseStrictPositiveInt(searchParams.get("id"));
  if (editId !== undefined) {
    return <ToolEditView id={editId} returnQuery={returnQuery} />;
  }
  return <ToolsListView />;
}

function ToolsListView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const page = parseAdminPage(searchParams.get("page"));
  const pageSize = parseAdminPageSize(searchParams.get("pageSize"));
  const rawCategory = searchParams.get("category");
  const category = TOOL_CATEGORIES.find((c) => c.id === rawCategory)?.id ?? "";
  const qParam = searchParams.get("q") ?? "";

  const [items, setItems] = useState<AdminToolSummaryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [resolvedPage, setResolvedPage] = useState(page);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [fetchedKey, setFetchedKey] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<{ key: string; message: string } | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [statusMsg, setStatusMsg] = useState<ActionState | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const requestSeqRef = useRef(0);
  const listTopRef = useRef<HTMLDivElement | null>(null);

  const queryKey = JSON.stringify({ page, pageSize, category, qParam, reloadTick });
  const isPending = fetchedKey !== queryKey;
  const initialLoading = !hasLoadedOnce && isPending;
  const refreshing = hasLoadedOnce && isPending;
  const activeLoadError = loadError && loadError.key === queryKey ? loadError.message : null;

  const navigate = (overrides: Record<string, string | number | undefined>) => {
    const url = buildAdminListUrl("/admin/tools", {
      page: 1,
      pageSize,
      category: category || undefined,
      q: qParam || undefined,
      ...overrides,
    });
    router.push(asRoute(url));
  };

  useEffect(() => {
    const seq = ++requestSeqRef.current;
    void fetchTools({
      page,
      pageSize,
      category: category || undefined,
      q: qParam || undefined,
    })
      .then((res) => {
        if (requestSeqRef.current !== seq) return;
        setItems(res.items);
        setTotal(res.total);
        setResolvedPage(res.page);
        setHasLoadedOnce(true);
        setLoadError(null);
        setFetchedKey(queryKey);
        if (res.page !== page) {
          const syncedUrl = buildAdminListUrl("/admin/tools", {
            page: res.page,
            pageSize,
            category: category || undefined,
            q: qParam || undefined,
          });
          router.replace(asRoute(syncedUrl), { scroll: false });
        }
      })
      .catch((err) => {
        if (requestSeqRef.current !== seq) return;
        setLoadError({ key: queryKey, message: errorMessageOf(err, "加载工具列表失败") });
        setFetchedKey(queryKey);
      });
  }, [page, pageSize, category, qParam, reloadTick, queryKey, router]);

  const reload = () => {
    setReloadTick((n) => n + 1);
  };

  const handleToggle = async (row: AdminToolSummaryRow) => {
    setBusyId(row.id);
    setStatusMsg(null);
    try {
      await setToolPublishedApi(row.id, !row.published);
      reload();
    } catch (err) {
      setStatusMsg(errorToActionState(err));
    } finally {
      setBusyId(null);
    }
  };

  const hasFilters = Boolean(category || qParam);
  const clearFilters = () => navigate({ category: undefined, q: undefined, page: 1 });

  const currentListQuery = buildAdminQueryString({
    page: resolvedPage,
    pageSize,
    category: category || undefined,
    q: qParam || undefined,
  });

  const buildEditHref = (toolId: number) =>
    currentListQuery
      ? `/admin/tools?id=${toolId}&return=${encodeURIComponent(currentListQuery)}`
      : `/admin/tools?id=${toolId}`;

  const newToolHref = currentListQuery
    ? `/admin/tools?new=1&return=${encodeURIComponent(currentListQuery)}`
    : "/admin/tools?new=1";

  return (
    <div ref={listTopRef} className="space-y-6">
      <PageTitle
        title="工具目录"
        note={`共 ${total} 个条目`}
        actions={
          <ButtonLink
            href={asRoute(newToolHref)}
            variant="solid"
            size="sm"
            className="max-sm:min-h-11"
            onClick={() => saveAdminReturnQuery("tools", currentListQuery)}
          >
            新建工具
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
          value={category}
          onChange={(e) => navigate({ category: e.target.value || undefined, page: 1 })}
          className="w-48 text-xs"
          aria-label="按分类筛选"
        >
          <option value="">全部分类</option>
          {TOOL_CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </Select>
        <Input
          key={qParam}
          controlSize="sm"
          name="q"
          defaultValue={qParam}
          placeholder="搜索工具名称..."
          className="w-56 text-xs"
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
        <div className="border border-rule p-6 font-mono text-xs text-ink-3">正在加载工具列表...</div>
      ) : items.length === 0 ? (
        !activeLoadError && (
          <ListEmptyState
            kind={hasFilters ? "no-match" : "empty"}
            message={hasFilters ? "没有匹配的工具条目。" : "工具目录中暂无条目。"}
            onReset={hasFilters ? clearFilters : undefined}
            locale="zh"
          />
        )
      ) : (
        <div
          aria-busy={refreshing || undefined}
          className={cn("transition-opacity", refreshing && "pointer-events-none opacity-60")}
        >
          <div className="hidden sm:block">
            <ScrollArea axis="x" stickyHorizontal>
              <table className="w-full border-collapse border-t border-b border-ink text-start text-sm">
                <thead>
                  <tr className="border-b border-rule-strong font-mono text-xs text-ink-3 uppercase">
                    <th className="py-3 pe-4">名称</th>
                    <th className="py-3 pe-4">分类</th>
                    <th className="py-3 pe-4 text-end">Stars</th>
                    <th className="py-3 pe-4 text-end">核实日期</th>
                    <th className="py-3 ps-4 pe-4">状态</th>
                    <th className="py-3 text-end">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {items.map((row) => (
                    <tr key={row.id}>
                      <td className="py-3 pe-4">
                        <Link
                          href={asRoute(buildEditHref(row.id))}
                          onClick={() => saveAdminReturnQuery("tools", currentListQuery)}
                          className="font-medium text-ink no-underline hover:text-seal hover:underline"
                        >
                          {row.name}
                        </Link>
                        {row.featured && (
                          <Tag tone="seal" className="ms-2">
                            精选
                          </Tag>
                        )}
                        <p className="mt-rel-atomic text-xs text-ink-3">{row.tagline}</p>
                      </td>
                      <td className="py-3 pe-4 font-mono text-xs text-ink-2">
                        {toolCategory(row.category).label}
                      </td>
                      <td className="py-3 pe-4 text-end font-mono text-xs text-ink-2 tabular-nums">
                        {row.stars !== null ? row.stars.toLocaleString() : "—"}
                      </td>
                      <td className="py-3 pe-4 text-end font-mono text-xs text-ink-3 whitespace-nowrap tabular-nums">
                        {formatShortDate(row.verified_at)}
                      </td>
                      <td className="py-3 ps-4 pe-4 font-mono text-xs whitespace-nowrap">
                        <span className={row.published ? "text-seal" : "text-ink-3"}>
                          {row.published ? "已发布" : "已下架"}
                        </span>
                      </td>
                      <td className="py-3 text-end whitespace-nowrap">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busyId === row.id}
                          onClick={async () => {
                            await handleToggle(row);
                          }}
                        >
                          {row.published ? "下架" : "发布"}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollArea>
          </div>

          <div className="divide-y divide-rule border-t border-b border-ink sm:hidden">
            {items.map((row) => (
              <article key={row.id} className="space-y-2 py-4">
                <div className="flex items-baseline justify-between gap-rel-tight">
                  <div className="min-w-0">
                    <Link
                      href={asRoute(buildEditHref(row.id))}
                      onClick={() => saveAdminReturnQuery("tools", currentListQuery)}
                      className="text-sm font-medium text-ink no-underline hover:text-seal hover:underline"
                    >
                      {row.name}
                    </Link>
                    {row.featured && (
                      <Tag tone="seal" className="ms-2">
                        精选
                      </Tag>
                    )}
                  </div>
                  <span
                    className={cn(
                      "shrink-0 font-mono text-xs",
                      row.published ? "text-seal" : "text-ink-3",
                    )}
                  >
                    {row.published ? "已发布" : "已下架"}
                  </span>
                </div>
                <p className="text-xs text-ink-3">{row.tagline}</p>
                <p className="font-mono text-xs text-ink-2 tabular-nums">
                  {toolCategory(row.category).label} · Stars{" "}
                  {row.stars !== null ? row.stars.toLocaleString() : "—"} · 核实{" "}
                  {formatShortDate(row.verified_at)}
                </p>
                <div className="flex items-center gap-rel-tight pt-1">
                  <ButtonLink
                    href={asRoute(buildEditHref(row.id))}
                    variant="outline"
                    size="sm"
                    className="min-h-11"
                    onClick={() => saveAdminReturnQuery("tools", currentListQuery)}
                  >
                    编辑
                  </ButtonLink>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="min-h-11"
                    disabled={busyId === row.id}
                    onClick={async () => {
                      await handleToggle(row);
                    }}
                  >
                    {row.published ? "下架" : "发布"}
                  </Button>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      <Pagination
        locale="zh"
        label="工具目录分页"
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

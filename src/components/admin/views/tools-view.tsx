"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { PageTitle } from "@/components/admin/form-layout";
import { FormStatus } from "@/components/admin/form-status";
import { Button, ButtonLink } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/forms";
import { ScrollArea } from "@/components/ui/scroll-area";
import { asRoute } from "@/lib/routes";
import { fetchTools, setToolPublishedApi } from "@/modules/admin/client-api";
import type { AdminToolSummaryRow } from "@/modules/admin/client-types";
import type { ActionState } from "@/modules/admin/schemas";
import { TOOL_CATEGORIES, toolCategory } from "@/modules/content/contracts";

import { errorToActionState, formatShortDate } from "./admin-view-helpers";
import { ToolEditView } from "./tool-edit-view";

export function ToolsView() {
  const searchParams = useSearchParams();
  if (searchParams.get("new") === "1") {
    return <ToolEditView />;
  }
  const editId = Number(searchParams.get("id"));
  if (Number.isSafeInteger(editId) && editId > 0) {
    return <ToolEditView id={editId} />;
  }
  return <ToolsListView />;
}

function ToolsListView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const category = searchParams.get("category") ?? "";
  const qParam = searchParams.get("q") ?? "";

  const [items, setItems] = useState<AdminToolSummaryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [statusMsg, setStatusMsg] = useState<ActionState | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const navigate = (next: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams();
    const merged: Record<string, string | number | undefined> = {
      page: 1,
      category: category || undefined,
      q: qParam || undefined,
      ...next,
    };
    for (const [k, v] of Object.entries(merged)) {
      if (v !== undefined && v !== "" && !(k === "page" && Number(v) <= 1)) {
        params.set(k, String(v));
      }
    }
    const qs = params.toString();
    router.push(asRoute(qs ? `/admin/tools?${qs}` : "/admin/tools"));
  };

  useEffect(() => {
    let cancelled = false;
    void fetchTools({
      page,
      category: category || undefined,
      q: qParam || undefined,
    })
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setTotal(res.total);
      })
      .catch((err) => {
        if (!cancelled) setStatusMsg(errorToActionState(err, "加载工具列表失败"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, category, qParam, reloadTick]);

  const handleToggle = async (row: AdminToolSummaryRow) => {
    setBusyId(row.id);
    setStatusMsg(null);
    try {
      await setToolPublishedApi(row.id, !row.published);
      setReloadTick((n) => n + 1);
    } catch (err) {
      setStatusMsg(errorToActionState(err));
    } finally {
      setBusyId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / 40));

  return (
    <div className="space-y-6">
      <PageTitle
        title="工具目录"
        note={`共 ${total} 个条目`}
        actions={
          <ButtonLink href={asRoute("/admin/tools?new=1")} variant="solid" size="sm">
            新建工具
          </ButtonLink>
        }
      />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const qVal = String(new FormData(e.currentTarget).get("q") ?? "").trim();
          navigate({ q: qVal || undefined, page: 1 });
        }}
        className="flex flex-wrap items-center gap-3"
      >
        <Select
          value={category}
          onChange={(e) => navigate({ category: e.target.value || undefined, page: 1 })}
          className="h-9 w-48 text-xs"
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
          name="q"
          defaultValue={qParam}
          placeholder="搜索工具名称..."
          className="h-9 w-56 text-xs"
        />
        <Button type="submit" variant="outline" size="sm">
          搜索
        </Button>
      </form>

      <FormStatus state={statusMsg} />

      {loading ? (
        <div className="border border-rule p-6 font-mono text-xs text-ink-3">正在加载工具列表...</div>
      ) : items.length === 0 ? (
        <p className="border border-rule p-6 text-sm text-ink-3">没有匹配的工具条目。</p>
      ) : (
        <ScrollArea axis="x" stickyHorizontal>
          <table className="w-full border-collapse border-t border-b border-ink text-left text-sm">
            <thead>
              <tr className="border-b border-rule-strong font-mono text-xs text-ink-3 uppercase">
                <th className="py-3 pr-4">名称</th>
                <th className="py-3 pr-4">分类</th>
                <th className="py-3 pr-4">Stars</th>
                <th className="py-3 pr-4">核实日期</th>
                <th className="py-3 pr-4">状态</th>
                <th className="py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {items.map((row) => (
                <tr key={row.id}>
                  <td className="py-3 pr-4">
                    <Link
                      href={asRoute(`/admin/tools?id=${row.id}`)}
                      className="font-medium text-ink no-underline hover:text-seal hover:underline"
                    >
                      {row.name}
                    </Link>
                    {row.featured && (
                      <span className="ml-2 border border-seal px-inset-micro-x py-inset-micro-y font-mono text-[10px] text-seal">
                        精选
                      </span>
                    )}
                    <p className="mt-rel-atomic text-xs text-ink-3">{row.tagline}</p>
                  </td>
                  <td className="py-3 pr-4 font-mono text-xs text-ink-2">
                    {toolCategory(row.category).label}
                  </td>
                  <td className="py-3 pr-4 font-mono text-xs text-ink-2">
                    {row.stars !== null ? row.stars.toLocaleString() : "—"}
                  </td>
                  <td className="py-3 pr-4 font-mono text-xs text-ink-3">
                    {formatShortDate(row.verified_at)}
                  </td>
                  <td className="py-3 pr-4 font-mono text-xs">
                    <span className={row.published ? "text-seal" : "text-ink-3"}>
                      {row.published ? "已发布" : "已下架"}
                    </span>
                  </td>
                  <td className="py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <ButtonLink href={asRoute(`/admin/tools?id=${row.id}`)} variant="outline" size="sm">
                        编辑
                      </ButtonLink>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyId === row.id}
                        onClick={() => void handleToggle(row)}
                      >
                        {row.published ? "下架" : "发布"}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollArea>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2 font-mono text-xs text-ink-2">
          <span>
            第 {page} / {totalPages} 页（共 {total} 条）
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => navigate({ page: page - 1 })}>
              上一页
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => navigate({ page: page + 1 })}
            >
              下一页
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

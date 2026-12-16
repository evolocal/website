"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { PageTitle } from "@/components/admin/form-layout";
import { FormStatus } from "@/components/admin/form-status";
import { Button } from "@/components/ui/button";
import { Checkbox, Input, Select } from "@/components/ui/forms";
import { asRoute } from "@/lib/routes";
import {
  approveAndDeployQueue,
  fetchQueue,
  setQueueStatus,
} from "@/modules/admin/client-api";
import type { AdminQueueItemRow, SourceRef } from "@/modules/admin/client-types";
import type { ActionState } from "@/modules/admin/schemas";
import {
  FEED_ITEM_STATUSES,
  FEED_ITEM_STATUS_LABELS,
  FEED_ITEM_TYPES,
  FEED_ITEM_TYPE_LABELS,
  type FeedItemStatus,
} from "@/modules/content/contracts";

import {
  errorToActionState,
  extractTriage,
  formatShortDate,
  okActionState,
} from "./admin-view-helpers";
import { QueueEditView } from "./queue-edit-view";

export function QueueView() {
  const searchParams = useSearchParams();

  const editIdRaw = searchParams.get("id");
  const editId = editIdRaw ? Number(editIdRaw) : NaN;
  if (Number.isSafeInteger(editId) && editId > 0) {
    return <QueueEditView id={editId} />;
  }

  return <QueueListView />;
}

function QueueListView() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const rawStatus = searchParams.get("status") ?? "pending";
  const status: FeedItemStatus = FEED_ITEM_STATUSES.includes(rawStatus as FeedItemStatus)
    ? (rawStatus as FeedItemStatus)
    : "pending";
  const page = Math.max(1, Number(searchParams.get("page")) || 1);
  const sourceId = Number(searchParams.get("source")) || undefined;
  const itemType = searchParams.get("type") ?? "";
  const qParam = searchParams.get("q") ?? "";

  const [items, setItems] = useState<AdminQueueItemRow[]>([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<FeedItemStatus, number>>({
    pending: 0,
    approved: 0,
    rejected: 0,
    archived: 0,
  });
  const [sources, setSources] = useState<SourceRef[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [actionState, setActionState] = useState<ActionState | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const navigate = (next: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams();
    const merged: Record<string, string | number | undefined> = {
      status,
      page: 1,
      source: sourceId,
      type: itemType || undefined,
      q: qParam || undefined,
      ...next,
    };
    for (const [k, v] of Object.entries(merged)) {
      if (v !== undefined && v !== "" && !(k === "page" && Number(v) <= 1)) {
        params.set(k, String(v));
      }
    }
    const qs = params.toString();
    router.push(asRoute(qs ? `/admin/queue?${qs}` : "/admin/queue"));
  };

  useEffect(() => {
    let cancelled = false;
    void fetchQueue({
      status,
      page,
      sourceId,
      itemType: itemType || undefined,
      q: qParam || undefined,
    })
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setTotal(res.total);
        setCounts(res.counts);
        setSources(res.sources);
        setSelected(new Set());
      })
      .catch((err) => {
        if (!cancelled) setActionState(errorToActionState(err, "加载待审池失败"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [status, page, sourceId, itemType, qParam, reloadTick]);

  const runMutation = async (fn: () => Promise<{ message: string }>, reloadOnError = false) => {
    setBusy(true);
    setActionState(null);
    try {
      const res = await fn();
      setActionState(okActionState(res.message));
      setReloadTick((n) => n + 1);
    } catch (err) {
      setActionState(errorToActionState(err));
      if (reloadOnError) setReloadTick((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };

  const aiApproveIds = items.filter((i) => extractTriage(i.raw)?.verdict === "approve").map((i) => i.id);
  const aiRejectIds = items.filter((i) => extractTriage(i.raw)?.verdict === "reject").map((i) => i.id);
  const allSelected = items.length > 0 && items.every((i) => selected.has(i.id));
  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <div className="space-y-6">
      <PageTitle title="待审池" note="审核抓取动态、查看 AI 初审建议并一键通过发布" />

      <div className="flex flex-wrap gap-2 border-b border-rule-strong pb-3">
        {FEED_ITEM_STATUSES.map((tab) => {
          const active = tab === status;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => navigate({ status: tab, page: 1 })}
              className={`cursor-pointer border px-inset-control-compact-x py-inset-control-y font-mono text-xs tracking-[0.08em] transition-colors ${
                active
                  ? "border-ink bg-ink text-paper"
                  : "border-rule text-ink-2 hover:border-ink hover:text-ink"
              }`}
            >
              {FEED_ITEM_STATUS_LABELS[tab]} ({counts[tab] ?? 0})
            </button>
          );
        })}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const qVal = String(new FormData(e.currentTarget).get("q") ?? "").trim();
          navigate({ q: qVal || undefined, page: 1 });
        }}
        className="flex flex-wrap items-center gap-3"
      >
        <Select
          value={sourceId ?? ""}
          onChange={(e) => navigate({ source: e.target.value || undefined, page: 1 })}
          className="h-9 w-48 text-xs"
          aria-label="按来源筛选"
        >
          <option value="">全部来源</option>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>

        <Select
          value={itemType}
          onChange={(e) => navigate({ type: e.target.value || undefined, page: 1 })}
          className="h-9 w-36 text-xs"
          aria-label="按类型筛选"
        >
          <option value="">全部类型</option>
          {FEED_ITEM_TYPES.map((t) => (
            <option key={t} value={t}>
              {FEED_ITEM_TYPE_LABELS[t]}
            </option>
          ))}
        </Select>

        <Input
          key={qParam}
          name="q"
          defaultValue={qParam}
          placeholder="搜索标题关键词..."
          className="h-9 w-52 text-xs"
        />
        <Button type="submit" variant="outline" size="sm">
          筛选
        </Button>
      </form>

      <FormStatus state={actionState} />

      {status === "pending" && items.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border border-rule-strong p-3">
          <label className="mr-2 flex cursor-pointer items-center gap-2 font-mono text-xs text-ink">
            <Checkbox
              checked={allSelected}
              onChange={(e) =>
                setSelected(e.target.checked ? new Set(items.map((i) => i.id)) : new Set())
              }
            />
            全选（{selected.size}/{items.length}）
          </label>
          <Button
            variant="outline"
            size="sm"
            disabled={aiApproveIds.length === 0}
            onClick={() => setSelected(new Set(aiApproveIds))}
          >
            勾选 AI 推荐（{aiApproveIds.length}）
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={aiRejectIds.length === 0}
            onClick={() => setSelected(new Set(aiRejectIds))}
          >
            勾选 AI 建议拒绝（{aiRejectIds.length}）
          </Button>

          <div className="ml-auto flex flex-wrap gap-2">
            <Button
              variant="solid"
              size="sm"
              disabled={busy || selected.size === 0}
              onClick={() => void runMutation(() => approveAndDeployQueue([...selected]), true)}
            >
              通过并发布到线上
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={busy || selected.size === 0}
              onClick={() => void runMutation(() => setQueueStatus([...selected], "approved"))}
            >
              仅批量通过
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={busy || selected.size === 0}
              onClick={() => void runMutation(() => setQueueStatus([...selected], "rejected"))}
            >
              批量拒绝
            </Button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="border border-rule p-6 font-mono text-xs text-ink-3">正在加载队列...</div>
      ) : items.length === 0 ? (
        <p className="border border-rule p-6 text-sm text-ink-3">当前筛选条件下暂无条目。</p>
      ) : (
        <div className="divide-y divide-rule border-t border-b border-ink">
          {items.map((item) => {
            const triage = extractTriage(item.raw);
            return (
              <div key={item.id} className="flex flex-wrap items-start gap-rel-group py-inset-nested">
                {status === "pending" && (
                  <Checkbox
                    className="mt-1"
                    checked={selected.has(item.id)}
                    onChange={(e) => {
                      setSelected((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(item.id);
                        else next.delete(item.id);
                        return next;
                      });
                    }}
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <Link
                      href={asRoute(`/admin/queue?id=${item.id}`)}
                      className="text-sm font-medium text-ink no-underline hover:text-seal hover:underline"
                    >
                      {item.title_zh || item.title}
                    </Link>
                    {triage?.verdict && (
                      <span
                        className={`border px-inset-micro-x py-inset-micro-y font-mono text-[11px] uppercase ${
                          triage.verdict === "approve"
                            ? "border-seal text-seal"
                            : triage.verdict === "reject"
                              ? "border-red text-red"
                              : "border-amber text-amber"
                        }`}
                      >
                        AI: {triage.verdict}
                      </span>
                    )}
                  </div>
                  {item.title_zh && item.title_zh !== item.title && (
                    <p className="mt-rel-atomic text-xs text-ink-3">{item.title}</p>
                  )}
                  {item.summary_zh && (
                    <p className="mt-rel-atomic line-clamp-2 text-xs leading-relaxed text-ink-2">{item.summary_zh}</p>
                  )}
                  <p className="mt-rel-tight font-mono text-xs text-ink-3">
                    {item.source_name} · {FEED_ITEM_TYPE_LABELS[item.item_type]} · 分数 {item.score} ·{" "}
                    {formatShortDate(item.published_at)}
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap gap-rel-tight">
                  {status === "pending" && (
                    <>
                      <Button
                        variant="solid"
                        size="sm"
                        disabled={busy}
                        onClick={() => void runMutation(() => setQueueStatus([item.id], "approved"))}
                      >
                        通过
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => void runMutation(() => setQueueStatus([item.id], "rejected"))}
                      >
                        拒绝
                      </Button>
                    </>
                  )}
                  {status === "approved" && (
                    <>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => void runMutation(() => setQueueStatus([item.id], "archived"))}
                      >
                        归档
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={busy}
                        onClick={() => void runMutation(() => setQueueStatus([item.id], "rejected"))}
                      >
                        拒绝
                      </Button>
                    </>
                  )}
                  {(status === "rejected" || status === "archived") && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => void runMutation(() => setQueueStatus([item.id], "pending"))}
                    >
                      恢复待审
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-2 font-mono text-xs text-ink-2">
          <span>
            第 {page} / {totalPages} 页（共 {total} 条）
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => navigate({ page: page - 1 })}
            >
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

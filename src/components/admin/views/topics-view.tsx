"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { PageTitle } from "@/components/admin/form-layout";
import { FormStatus } from "@/components/admin/form-status";
import { Button, ButtonLink } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { asRoute } from "@/lib/routes";
import { fetchTopics, setTopicPublishedApi } from "@/modules/admin/client-api";
import type { AdminTopicSummaryRow } from "@/modules/admin/client-types";
import type { ActionState } from "@/modules/admin/schemas";

import { errorToActionState, formatShortDate } from "./admin-view-helpers";
import { TopicEditView } from "./topic-edit-view";

export function TopicsView() {
  const searchParams = useSearchParams();
  if (searchParams.get("new") === "1") return <TopicEditView />;
  const editId = Number(searchParams.get("id"));
  if (Number.isSafeInteger(editId) && editId > 0) return <TopicEditView id={editId} />;
  return <TopicsListView />;
}

function TopicsListView() {
  const [items, setItems] = useState<AdminTopicSummaryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [statusMsg, setStatusMsg] = useState<ActionState | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void fetchTopics()
      .then((res) => {
        if (!cancelled) setItems(res.items);
      })
      .catch((err) => {
        if (!cancelled) setStatusMsg(errorToActionState(err, "加载专题列表失败"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  const handleToggle = async (row: AdminTopicSummaryRow) => {
    setBusyId(row.id);
    setStatusMsg(null);
    try {
      await setTopicPublishedApi(row.id, !row.published);
      setReloadTick((n) => n + 1);
    } catch (err) {
      setStatusMsg(errorToActionState(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageTitle
        title="技术专题"
        note={`共 ${items.length} 篇专题`}
        actions={
          <ButtonLink href={asRoute("/admin/topics?new=1")} variant="solid" size="sm">
            新建专题
          </ButtonLink>
        }
      />

      <FormStatus state={statusMsg} />

      {loading ? (
        <div className="border border-rule p-6 font-mono text-xs text-ink-3">正在加载专题列表...</div>
      ) : items.length === 0 ? (
        <p className="border border-rule p-6 text-sm text-ink-3">暂无专题。</p>
      ) : (
        <ScrollArea axis="x">
          <table className="w-full border-collapse border-t border-b border-ink text-left text-sm">
            <thead>
              <tr className="border-b border-rule-strong font-mono text-xs text-ink-3 uppercase">
                <th className="py-3 pr-4">序号</th>
                <th className="py-3 pr-4">标题 / Slug</th>
                <th className="py-3 pr-4">短标签</th>
                <th className="py-3 pr-4">更新时间</th>
                <th className="py-3 pr-4">状态</th>
                <th className="py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {items.map((row, idx) => (
                <tr key={row.id}>
                  <td className="py-3 pr-4 font-mono text-xs text-ink-3">
                    {String(idx + 1).padStart(2, "0")}
                  </td>
                  <td className="py-3 pr-4">
                    <Link
                      href={asRoute(`/admin/topics?id=${row.id}`)}
                      className="font-medium text-ink no-underline hover:text-seal hover:underline"
                    >
                      {row.name}
                    </Link>
                    <p className="mt-rel-atomic font-mono text-xs text-ink-3">{row.slug}</p>
                  </td>
                  <td className="py-3 pr-4 font-mono text-xs text-ink-2">{row.kicker}</td>
                  <td className="py-3 pr-4 font-mono text-xs text-ink-3">{formatShortDate(row.updated_at)}</td>
                  <td className="py-3 pr-4 font-mono text-xs">
                    <span className={row.published ? "text-seal" : "text-ink-3"}>
                      {row.published ? "已发布" : "已下架"}
                    </span>
                  </td>
                  <td className="py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <ButtonLink href={asRoute(`/admin/topics?id=${row.id}`)} variant="outline" size="sm">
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
    </div>
  );
}

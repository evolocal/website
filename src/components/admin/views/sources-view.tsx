"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { PageTitle } from "@/components/admin/form-layout";
import { FormStatus } from "@/components/admin/form-status";
import { Button, ButtonLink } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { asRoute } from "@/lib/routes";
import {
  fetchSources,
  setSourceAutoApproveApi,
  setSourceEnabledApi,
} from "@/modules/admin/client-api";
import type { AdminSourceRow } from "@/modules/admin/client-types";
import type { ActionState } from "@/modules/admin/schemas";
import { SOURCE_TRUST_LABELS, SOURCE_TYPE_LABELS } from "@/modules/content/contracts";

import { errorToActionState, formatDateTime } from "./admin-view-helpers";
import { SourceEditView } from "./source-edit-view";

export function SourcesView() {
  const searchParams = useSearchParams();
  if (searchParams.get("new") === "1") return <SourceEditView />;
  const editId = Number(searchParams.get("id"));
  if (Number.isSafeInteger(editId) && editId > 0) return <SourceEditView id={editId} />;
  return <SourcesListView />;
}

function SourcesListView() {
  const [items, setItems] = useState<AdminSourceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<ActionState | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void fetchSources()
      .then((res) => {
        if (!cancelled) setItems(res.items);
      })
      .catch((err) => {
        if (!cancelled) setStatusMsg(errorToActionState(err, "加载来源列表失败"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  const handleToggle = async (key: string, fn: () => Promise<unknown>) => {
    setBusyKey(key);
    setStatusMsg(null);
    try {
      await fn();
      setReloadTick((n) => n + 1);
    } catch (err) {
      setStatusMsg(errorToActionState(err));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageTitle
        title="抓取来源"
        note={`共 ${items.length} 个白名单来源`}
        actions={
          <ButtonLink href={asRoute("/admin/sources?new=1")} variant="solid" size="sm">
            添加来源
          </ButtonLink>
        }
      />

      <FormStatus state={statusMsg} />

      {loading ? (
        <div className="border border-rule p-6 font-mono text-xs text-ink-3">正在加载来源列表...</div>
      ) : items.length === 0 ? (
        <p className="border border-rule p-6 text-sm text-ink-3">暂无抓取来源。</p>
      ) : (
        <ScrollArea axis="x" stickyHorizontal>
          <table className="w-full border-collapse border-t border-b border-ink text-left text-sm">
            <thead>
              <tr className="border-b border-rule-strong font-mono text-xs text-ink-3 uppercase">
                <th className="py-3 pr-4">名称</th>
                <th className="py-3 pr-4">类型 / 可信度</th>
                <th className="py-3 pr-4">最近抓取</th>
                <th className="py-3 pr-4">自动通过</th>
                <th className="py-3 pr-4">启用</th>
                <th className="py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule">
              {items.map((row) => (
                <tr key={row.id}>
                  <td className="py-3 pr-4">
                    <Link
                      href={asRoute(`/admin/sources?id=${row.id}`)}
                      className="font-medium text-ink no-underline hover:text-seal hover:underline"
                    >
                      {row.name}
                    </Link>
                    {row.last_error && (
                      <p className="mt-rel-atomic max-w-xs truncate font-mono text-xs text-red" title={row.last_error}>
                        {row.last_error}
                      </p>
                    )}
                  </td>
                  <td className="py-3 pr-4 font-mono text-xs text-ink-2">
                    {SOURCE_TYPE_LABELS[row.type]} · {SOURCE_TRUST_LABELS[row.trust]}
                  </td>
                  <td className="py-3 pr-4 font-mono text-xs text-ink-3">
                    {row.last_status ?? "—"} · {formatDateTime(row.last_fetched_at)}
                  </td>
                  <td className="py-3 pr-4">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busyKey === `auto-${row.id}`}
                      onClick={() =>
                        void handleToggle(`auto-${row.id}`, () =>
                          setSourceAutoApproveApi(row.id, !row.auto_approve),
                        )
                      }
                    >
                      {row.auto_approve ? "是" : "否"}
                    </Button>
                  </td>
                  <td className="py-3 pr-4">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busyKey === `en-${row.id}`}
                      onClick={() =>
                        void handleToggle(`en-${row.id}`, () => setSourceEnabledApi(row.id, !row.enabled))
                      }
                    >
                      <span className={row.enabled ? "text-seal" : "text-ink-3"}>
                        {row.enabled ? "启用" : "停用"}
                      </span>
                    </Button>
                  </td>
                  <td className="py-3 text-right">
                    <ButtonLink href={asRoute(`/admin/sources?id=${row.id}`)} variant="outline" size="sm">
                      编辑
                    </ButtonLink>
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

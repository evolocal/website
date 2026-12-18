"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { EditHeader, EditLayout } from "@/components/admin/form-layout";
import { FormStatus, errorFor } from "@/components/admin/form-status";
import { Button, ButtonAnchor } from "@/components/ui/button";
import { CheckboxField, Field, Input, Select, Textarea } from "@/components/ui/forms";
import { InlineConfirmButton } from "@/components/ui/inline-confirm-button";
import { asRoute } from "@/lib/routes";
import {
  deleteQueueItem,
  fetchQueueItem,
  setQueueStatus,
  updateQueueItem,
} from "@/modules/admin/client-api";
import type { AdminQueueItemRow } from "@/modules/admin/client-types";
import type { ActionState } from "@/modules/admin/schemas";
import {
  FEED_ITEM_STATUS_LABELS,
  FEED_ITEM_TYPES,
  FEED_ITEM_TYPE_LABELS,
  type FeedItemStatus,
  type FeedItemType,
} from "@/modules/content/contracts";

import {
  errorToActionState,
  extractMatchedTerms,
  extractTriage,
  formatDateTime,
  okActionState,
} from "./admin-view-helpers";

export function QueueEditView({ id }: { id: number }) {
  const router = useRouter();
  const [item, setItem] = useState<AdminQueueItemRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState<ActionState | null>(null);
  const [saving, setSaving] = useState(false);

  const [titleZh, setTitleZh] = useState("");
  const [summaryZh, setSummaryZh] = useState("");
  const [url, setUrl] = useState("");
  const [itemType, setItemType] = useState<FeedItemType>("news");
  const [isFeatured, setIsFeatured] = useState(false);

  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void fetchQueueItem(id)
      .then((res) => {
        if (cancelled) return;
        setItem(res.item);
        setTitleZh(res.item.title_zh ?? "");
        setSummaryZh(res.item.summary_zh ?? "");
        setUrl(res.item.url);
        setItemType(res.item.item_type);
        setIsFeatured(res.item.is_featured);
        setLoadError(null);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "加载条目失败。");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, reloadTick]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    try {
      const res = await updateQueueItem(id, {
        titleZh,
        summaryZh,
        url,
        itemType,
        isFeatured,
      });
      setStatus(okActionState(res.message));
      setReloadTick((n) => n + 1);
    } catch (err) {
      setStatus(errorToActionState(err));
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (nextStatus: FeedItemStatus) => {
    setSaving(true);
    setStatus(null);
    try {
      const res = await setQueueStatus([id], nextStatus);
      setStatus(okActionState(res.message));
      setReloadTick((n) => n + 1);
    } catch (err) {
      setStatus(errorToActionState(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    await deleteQueueItem(id);
    router.push(asRoute("/admin/queue"));
  };

  if (loading) {
    return <div className="border border-rule p-6 font-mono text-xs text-ink-3">正在加载动态详情...</div>;
  }
  if (loadError || !item) {
    return (
      <div className="space-y-4 border border-red/40 bg-red-tint p-6 text-sm text-red">
        <p>{loadError ?? "条目不存在。"}</p>
        <Link href="/admin/queue" className="font-mono text-xs text-ink underline">
          返回待审池
        </Link>
      </div>
    );
  }

  const triage = extractTriage(item.raw);
  const matchedTerms = extractMatchedTerms(item.raw);

  return (
    <div>
      <EditHeader
        title={item.title_zh || item.title}
        meta={`#${item.id} · ${item.source_name} · ${FEED_ITEM_STATUS_LABELS[item.status]} · 分数 ${item.score} · ${formatDateTime(item.published_at)}`}
        links={
          <>
            <Link
              href={asRoute(`/admin/queue?status=${item.status}`)}
              className="inline-flex h-8 items-center border border-rule px-3 font-mono text-xs text-ink no-underline hover:border-ink"
            >
              返回列表
            </Link>
            <ButtonAnchor href={item.url} variant="outline" size="sm">
              查看原文
            </ButtonAnchor>
          </>
        }
      />

      <EditLayout
        form={
          <form onSubmit={(e) => void handleSave(e)} className="space-y-6">
            <FormStatus state={status} />

            <div className="border border-rule p-4">
              <p className="font-mono text-xs text-ink-3 uppercase">原始标题</p>
              <p className="mt-1 text-sm text-ink">{item.title}</p>
            </div>

            <Field label="中文标题" htmlFor="titleZh" error={errorFor(status, "titleZh")} hint="留空则前台显示原标题">
              <Input id="titleZh" value={titleZh} onChange={(e) => setTitleZh(e.target.value)} maxLength={200} />
            </Field>

            <Field label="中文导读" htmlFor="summaryZh" error={errorFor(status, "summaryZh")} hint="建议 1～2 句说明更新核心">
              <Textarea
                id="summaryZh"
                rows={4}
                value={summaryZh}
                onChange={(e) => setSummaryZh(e.target.value)}
                maxLength={500}
              />
            </Field>

            <Field label="链接地址" htmlFor="url" error={errorFor(status, "url")}>
              <Input id="url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} required />
            </Field>

            <Field label="内容类型" htmlFor="itemType" error={errorFor(status, "itemType")}>
              <Select
                id="itemType"
                value={itemType}
                onChange={(e) => setItemType(e.target.value as FeedItemType)}
              >
                {FEED_ITEM_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {FEED_ITEM_TYPE_LABELS[t]}
                  </option>
                ))}
              </Select>
            </Field>

            <CheckboxField checked={isFeatured} onChange={(e) => setIsFeatured(e.target.checked)}>
              标记为精选动态
            </CheckboxField>

            <div className="border-t border-rule pt-5">
              <Button type="submit" variant="solid" disabled={saving}>
                {saving ? "保存中..." : "保存修改"}
              </Button>
            </div>

            {item.excerpt && (
              <section className="space-y-2 border-t border-rule pt-6">
                <h2 className="font-mono text-xs text-ink-3 uppercase">原始摘要（excerpt）</h2>
                <p className="whitespace-pre-wrap border border-rule p-4 text-sm leading-relaxed text-ink-2">
                  {item.excerpt}
                </p>
              </section>
            )}
          </form>
        }
        side={
          <>
            <section className="space-y-3 border border-rule-strong p-4">
              <h2 className="font-mono text-xs text-ink-3 uppercase">状态流转</h2>
              <div className="flex flex-wrap gap-2">
                {item.status !== "approved" && (
                  <Button
                    variant="solid"
                    size="sm"
                    disabled={saving}
                    onClick={() => void handleStatusChange("approved")}
                  >
                    通过发布
                  </Button>
                )}
                {item.status !== "rejected" && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={saving}
                    onClick={() => void handleStatusChange("rejected")}
                  >
                    拒绝
                  </Button>
                )}
                {item.status === "approved" && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={saving}
                    onClick={() => void handleStatusChange("archived")}
                  >
                    归档下架
                  </Button>
                )}
                {(item.status === "rejected" || item.status === "archived") && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={saving}
                    onClick={() => void handleStatusChange("pending")}
                  >
                    恢复待审
                  </Button>
                )}
              </div>
            </section>

            <section className="space-y-2 border border-rule p-4 font-mono text-xs">
              <h2 className="text-ink-3 uppercase">元数据与 AI 初审</h2>
              <p className="text-ink-2">AI 建议：{triage?.verdict ?? "无"}</p>
              {triage?.reason && <p className="font-sans text-ink-2">理由：{triage.reason}</p>}
              {matchedTerms.length > 0 && (
                <p className="text-ink-2">命中词：{matchedTerms.join("、")}</p>
              )}
              <p className="break-all text-ink-3">规范地址：{item.canonical_url}</p>
            </section>

            <section className="space-y-3 border border-rule p-4">
              <h2 className="font-mono text-xs text-ink-3 uppercase">危险操作</h2>
              <InlineConfirmButton
                label="删除这条动态"
                confirmLabel="确认永久删除"
                warning="删除后无法恢复，且若来源仍保留该条目，下次抓取可能重新入库。"
                disabled={saving}
                onConfirm={handleDelete}
              />
            </section>
          </>
        }
      />
    </div>
  );
}

"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { EditHeader, EditLayout, EditStickyFooter } from "@/components/admin/form-layout";
import { FormStatus, errorFor } from "@/components/admin/form-status";
import { Button, ButtonAnchor } from "@/components/ui/button";
import { FactGrid, type FactItemData } from "@/components/ui/fact-grid";
import { CheckboxField, Field, Input, Select, Textarea } from "@/components/ui/forms";
import { InlineConfirmButton } from "@/components/ui/inline-confirm-button";
import { StatusSelect, type StatusDotTone, type StatusOption } from "@/components/ui/status-select";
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
  FEED_ITEM_STATUSES,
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
  resolveAdminReturnHref,
} from "./admin-view-helpers";

const QUEUE_STATUS_TONE: Record<FeedItemStatus, StatusDotTone> = {
  pending: "amber",
  approved: "seal",
  rejected: "red",
  archived: "muted",
};

const QUEUE_STATUS_OPTIONS: readonly StatusOption<FeedItemStatus>[] = FEED_ITEM_STATUSES.map((s) => ({
  value: s,
  label: FEED_ITEM_STATUS_LABELS[s],
  tone: QUEUE_STATUS_TONE[s],
}));

export function QueueEditView({
  id,
  returnQuery,
}: {
  id: number;
  returnQuery?: string | null;
}) {
  const router = useRouter();
  const [item, setItem] = useState<AdminQueueItemRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState<ActionState | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusSaving, setStatusSaving] = useState(false);

  const [titleZh, setTitleZh] = useState("");
  const [summaryZh, setSummaryZh] = useState("");
  const [url, setUrl] = useState("");
  const [itemType, setItemType] = useState<FeedItemType>("news");
  const [isFeatured, setIsFeatured] = useState(false);

  const [reloadTick, setReloadTick] = useState(0);

  const backHref = resolveAdminReturnHref(
    "queue",
    "/admin/queue",
    returnQuery,
    item ? `status=${item.status}` : undefined,
  );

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
    setStatusSaving(true);
    setStatus(null);
    try {
      const res = await setQueueStatus([id], nextStatus);
      setStatus(okActionState(res.message));
      setReloadTick((n) => n + 1);
    } catch (err) {
      setStatus(errorToActionState(err));
    } finally {
      setStatusSaving(false);
    }
  };

  const handleDelete = async () => {
    await deleteQueueItem(id);
    router.push(asRoute(backHref));
  };

  if (loading) {
    return <div className="border border-rule p-6 font-mono text-xs text-ink-3">正在加载动态详情...</div>;
  }
  if (loadError || !item) {
    return (
      <div className="space-y-4 border border-red/40 bg-red-tint p-6 text-sm text-red">
        <p>{loadError ?? "条目不存在。"}</p>
        <Link href={asRoute(backHref)} className="font-mono text-xs text-ink underline">
          返回待审池
        </Link>
      </div>
    );
  }

  const triage = extractTriage(item.raw);
  const matchedTerms = extractMatchedTerms(item.raw);

  const metaFacts: FactItemData[] = [
    {
      key: "verdict",
      label: "AI 建议",
      value: triage?.verdict ?? "无",
      mono: true,
      tone:
        triage?.verdict === "approve"
          ? "seal"
          : triage?.verdict === "reject"
            ? "red"
            : triage?.verdict
              ? "amber"
              : "muted",
    },
    {
      key: "score",
      label: "相关度评分",
      value: item.score,
      mono: true,
    },
  ];
  if (triage?.reason) {
    metaFacts.push({
      key: "reason",
      label: "初审理由",
      value: triage.reason,
      fullWidth: true,
      tabular: false,
      tone: "muted",
    });
  }
  if (matchedTerms.length > 0) {
    metaFacts.push({
      key: "matchedTerms",
      label: "命中词",
      value: matchedTerms.join("、"),
      fullWidth: true,
      mono: true,
    });
  }
  metaFacts.push({
    key: "canonicalUrl",
    label: "规范地址",
    value: item.canonical_url,
    fullWidth: true,
    mono: true,
    tone: "muted",
  });

  return (
    <div>
      <EditHeader
        breadcrumb={
          <div className="flex flex-wrap items-center gap-rel-tight">
            <Link
              href={asRoute(backHref)}
              className="inline-flex items-center gap-rel-atomic text-ink-2 no-underline hover:text-seal hover:underline"
            >
              <ArrowLeft size={13} strokeWidth={1.5} aria-hidden="true" />
              返回列表
            </Link>
            <span aria-hidden="true">/</span>
            <span className="tabular-nums">#{item.id}</span>
          </div>
        }
        title={item.title_zh || item.title}
        meta={`${item.source_name} · ${FEED_ITEM_STATUS_LABELS[item.status]} · 分数 ${item.score} · ${formatDateTime(item.published_at)}`}
        links={
          <ButtonAnchor href={item.url} variant="outline" size="sm">
            查看原文
          </ButtonAnchor>
        }
      />

      <EditLayout
        form={
          <form onSubmit={async (e) => { await handleSave(e); }} className="space-y-6">
            <FormStatus state={status} />

            <div className="bg-surface-subtle px-inset-nested py-inset-nested-sm">
              <p className="font-mono text-[11px] tracking-[0.08em] text-ink-3 uppercase">原始标题</p>
              <p className="mt-rel-atomic text-sm text-ink">{item.title}</p>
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
                onChange={(e) => {
                  const matched = FEED_ITEM_TYPES.find((entry) => entry === e.target.value);
                  if (matched) setItemType(matched);
                }}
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

            {item.excerpt && (
              <section className="space-y-rel-tight border-t border-rule pt-rel-block">
                <h2 className="font-mono text-[11px] tracking-[0.08em] text-ink-3 uppercase">
                  原始摘要（excerpt）
                </h2>
                <p className="whitespace-pre-wrap bg-surface-subtle p-inset-nested text-sm leading-relaxed text-ink-2">
                  {item.excerpt}
                </p>
              </section>
            )}

            <EditStickyFooter>
              <Button type="submit" variant="solid" disabled={saving || statusSaving}>
                {saving ? "保存中..." : "保存修改"}
              </Button>
            </EditStickyFooter>
          </form>
        }
        side={
          <>
            <section className="space-y-rel-tight">
              <h2 className="font-mono text-[11px] tracking-[0.08em] text-ink-3 uppercase">审核状态</h2>
              <StatusSelect
                value={item.status}
                options={QUEUE_STATUS_OPTIONS}
                onChange={async (next) => { await handleStatusChange(next); }}
                aria-label="切换动态审核状态"
                disabled={saving}
                pending={statusSaving}
                controlSize="md"
                className="w-full"
              />
            </section>

            <section className="border-t border-rule pt-rel-block">
              <FactGrid columns={2} density="compact" items={metaFacts} />
            </section>

            <section className="border-t border-rule pt-rel-block">
              <InlineConfirmButton
                label="删除这条动态"
                confirmLabel="确认永久删除"
                warning="删除后无法恢复，且若来源仍保留该条目，下次抓取可能重新入库。"
                disabled={saving || statusSaving}
                onConfirm={handleDelete}
              />
            </section>
          </>
        }
      />
    </div>
  );
}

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
import { asRoute } from "@/lib/routes";
import {
  createSourceApi,
  deleteSourceApi,
  fetchSource,
  updateSourceApi,
} from "@/modules/admin/client-api";
import type { AdminSourceRow } from "@/modules/admin/client-types";
import type { ActionState } from "@/modules/admin/schemas";
import {
  SOURCE_TRUST_LABELS,
  SOURCE_TRUST_LEVELS,
  SOURCE_TYPES,
  SOURCE_TYPE_LABELS,
  type SourceTrust,
  type SourceType,
} from "@/modules/content/contracts";

import { errorToActionState, formatDateTime, okActionState } from "./admin-view-helpers";

export function SourceEditView({ id }: { id?: number }) {
  const router = useRouter();
  const isNew = id === undefined;

  const [source, setSource] = useState<AdminSourceRow | null>(null);
  const [feedCounts, setFeedCounts] = useState<{ total: number; approved: number }>({
    total: 0,
    approved: 0,
  });
  const [loading, setLoading] = useState(!isNew);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState<ActionState | null>(null);
  const [saving, setSaving] = useState(false);

  const [name, setName] = useState("");
  const [type, setType] = useState<SourceType>("rss");
  const [url, setUrl] = useState("");
  const [query, setQuery] = useState("");
  const [homeUrl, setHomeUrl] = useState("");
  const [trust, setTrust] = useState<SourceTrust>("official");
  const [autoApprove, setAutoApprove] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [minScore, setMinScore] = useState("");
  const [note, setNote] = useState("");

  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (isNew) return;
    let cancelled = false;
    const run = async () => {
      const res = await fetchSource(id);
      if (cancelled) return;
      const s = res.source;
      setSource(s);
      setFeedCounts(res.feedCounts);
      setName(s.name);
      setType(s.type);
      setUrl(s.url ?? "");
      setQuery(s.query ?? "");
      setHomeUrl(s.home_url ?? "");
      setTrust(s.trust);
      setAutoApprove(s.auto_approve);
      setEnabled(s.enabled);
      setMinScore(s.min_score !== null ? String(s.min_score) : "");
      setNote(s.note ?? "");
      setLoadError(null);
    };
    void run()
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "加载来源失败。");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, isNew, reloadTick]);

  const isQuery = type === "hn_query" || type === "arxiv_query";

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    const payload = {
      name,
      type,
      url,
      query,
      homeUrl,
      trust,
      autoApprove,
      enabled,
      minScore: minScore.trim() === "" ? null : Number(minScore),
      note,
    };
    try {
      if (isNew) {
        await createSourceApi(payload);
        router.push(asRoute("/admin/sources"));
      } else {
        const res = await updateSourceApi(id, payload);
        setStatus(okActionState(res.message));
        setReloadTick((n) => n + 1);
      }
    } catch (err) {
      setStatus(errorToActionState(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!source) return;
    await deleteSourceApi(source.id);
    router.push(asRoute("/admin/sources"));
  };

  if (loading) {
    return <div className="border border-rule p-6 font-mono text-xs text-ink-3">正在加载来源表单...</div>;
  }
  if (loadError) {
    return (
      <div className="space-y-4 border border-red/40 bg-red-tint p-6 text-sm text-red">
        <p>{loadError}</p>
        <Link href="/admin/sources" className="font-mono text-xs text-ink underline">
          返回来源列表
        </Link>
      </div>
    );
  }

  const fetchStatusFacts: FactItemData[] = source
    ? [
        {
          key: "lastStatus",
          label: "最近抓取",
          value: source.last_status ?? "尚未抓取",
          mono: true,
          tone:
            source.last_status === "ok"
              ? "seal"
              : source.last_status === "error"
                ? "red"
                : "default",
        },
        {
          key: "lastCount",
          label: "上次条数",
          value: source.last_item_count ?? "—",
          mono: true,
        },
        {
          key: "lastFetchedAt",
          label: "抓取时间",
          value: formatDateTime(source.last_fetched_at),
          fullWidth: true,
          mono: true,
          tone: "muted",
        },
        ...(source.last_error
          ? [
              {
                key: "lastError",
                label: "异常信息",
                value: source.last_error,
                fullWidth: true,
                mono: true,
                tone: "red" as const,
              },
            ]
          : []),
      ]
    : [];

  return (
    <div>
      <EditHeader
        breadcrumb={
          <div className="flex flex-wrap items-center gap-rel-tight">
            <Link
              href="/admin/sources"
              className="inline-flex items-center gap-rel-atomic text-ink-2 no-underline hover:text-seal hover:underline"
            >
              <ArrowLeft size={13} strokeWidth={1.5} aria-hidden="true" />
              返回列表
            </Link>
            {source && (
              <>
                <span aria-hidden="true">/</span>
                <span className="tabular-nums">#{source.id}</span>
              </>
            )}
          </div>
        }
        title={isNew ? "新建来源" : source?.name ?? "编辑来源"}
        meta={
          source
            ? `${SOURCE_TYPE_LABELS[source.type]} · ${source.enabled ? "已启用" : "已停用"}`
            : "新增抓取白名单来源"
        }
        links={
          source?.home_url ? (
            <ButtonAnchor href={source.home_url} variant="outline" size="sm">
              访问来源主页
            </ButtonAnchor>
          ) : undefined
        }
      />

      <EditLayout
        form={
          <form onSubmit={async (e) => { await handleSave(e); }} className="space-y-8">
            <FormStatus state={status} />

            <section className="space-y-5 border-b border-rule pb-8">
              <h2 className="font-mono text-xs tracking-[0.12em] text-ink-3 uppercase">来源</h2>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="名称" htmlFor="source-name" error={errorFor(status, "name")}>
                  <Input id="source-name" value={name} onChange={(e) => setName(e.target.value)} required />
                </Field>
                <Field label="抓取类型" htmlFor="source-type" error={errorFor(status, "type")}>
                  <Select
                    id="source-type"
                    value={type}
                    onChange={(e) => {
                      const matched = SOURCE_TYPES.find((item) => item === e.target.value);
                      if (matched) setType(matched);
                    }}
                  >
                    {SOURCE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {SOURCE_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              <Field
                label="订阅 / API 地址"
                htmlFor="source-url"
                error={errorFor(status, "url")}
                hint={isQuery ? "检索型来源此项可留空" : "RSS/Atom 链接或 GitHub Releases Atom 链接"}
              >
                <Input id="source-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} required={!isQuery} />
              </Field>

              <Field
                label="检索词（HN / arXiv 专用）"
                htmlFor="source-query"
                error={errorFor(status, "query")}
                hint={isQuery ? "检索型来源必填" : "非检索型来源可留空"}
              >
                <Input id="source-query" value={query} onChange={(e) => setQuery(e.target.value)} required={isQuery} />
              </Field>

              <Field label="来源主页（可选）" htmlFor="source-homeUrl" error={errorFor(status, "homeUrl")}>
                <Input id="source-homeUrl" type="url" value={homeUrl} onChange={(e) => setHomeUrl(e.target.value)} />
              </Field>
            </section>

            <section className="space-y-5">
              <h2 className="font-mono text-xs tracking-[0.12em] text-ink-3 uppercase">处理方式</h2>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="可信度等级" htmlFor="source-trust" error={errorFor(status, "trust")}>
                  <Select
                    id="source-trust"
                    value={trust}
                    onChange={(e) => {
                      const matched = SOURCE_TRUST_LEVELS.find((item) => item === e.target.value);
                      if (matched) setTrust(matched);
                    }}
                  >
                    {SOURCE_TRUST_LEVELS.map((lv) => (
                      <option key={lv} value={lv}>
                        {SOURCE_TRUST_LABELS[lv]}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field
                  label="最低分数阈值（0～20，可选）"
                  htmlFor="source-minScore"
                  error={errorFor(status, "minScore")}
                >
                  <Input
                    id="source-minScore"
                    type="number"
                    min={0}
                    max={20}
                    value={minScore}
                    onChange={(e) => setMinScore(e.target.value)}
                  />
                </Field>
              </div>

              <div className="flex flex-wrap gap-6">
                <CheckboxField checked={enabled} onChange={(e) => setEnabled(e.target.checked)}>
                  启用抓取
                </CheckboxField>
                <CheckboxField checked={autoApprove} onChange={(e) => setAutoApprove(e.target.checked)}>
                  自动通过发布
                </CheckboxField>
              </div>

              <Field label="维护备注（可选，≤ 200 字）" htmlFor="source-note" error={errorFor(status, "note")}>
                <Textarea id="source-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
              </Field>
            </section>

            <EditStickyFooter>
              <Button type="submit" variant="solid" disabled={saving}>
                {saving ? "保存中..." : isNew ? "添加来源" : "保存修改"}
              </Button>
            </EditStickyFooter>
          </form>
        }
        side={
          source ? (
            <>
              <section>
                <FactGrid columns={2} density="compact" items={fetchStatusFacts} />
              </section>

              <section className="border-t border-rule pt-rel-block">
                <InlineConfirmButton
                  label="删除这个来源"
                  confirmLabel="确认级联删除"
                  warning={`该来源关联了 ${feedCounts.total} 条动态（其中 ${feedCounts.approved} 条已发布），删除来源会一并级联删除这些动态。`}
                  disabled={saving}
                  onConfirm={handleDelete}
                />
              </section>
            </>
          ) : (
            <p className="text-xs leading-relaxed text-ink-3">
              新增来源后将在下一次自动抓取或手动触发抓取时生效。
            </p>
          )
        }
      />
    </div>
  );
}

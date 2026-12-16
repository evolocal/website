"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { EditHeader, EditLayout } from "@/components/admin/form-layout";
import { FormStatus, errorFor } from "@/components/admin/form-status";
import { Button } from "@/components/ui/button";
import { CheckboxField, Field, Input, Textarea } from "@/components/ui/forms";
import { InlineConfirmButton } from "@/components/ui/inline-confirm-button";
import { asRoute } from "@/lib/routes";
import {
  createTopicApi,
  deleteTopicApi,
  fetchTopic,
  setTopicPublishedApi,
  updateTopicApi,
} from "@/modules/admin/client-api";
import type { AdminTopicDetailRow } from "@/modules/admin/client-types";
import type { ActionState } from "@/modules/admin/schemas";
import { TOPIC_SECTIONS } from "@/modules/content/topic-file";

import { errorToActionState, formatDateTime, okActionState } from "./admin-view-helpers";

export function TopicEditView({ id }: { id?: number }) {
  const router = useRouter();
  const isNew = id === undefined;

  const [topic, setTopic] = useState<AdminTopicDetailRow | null>(null);
  const [loading, setLoading] = useState(!isNew);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState<ActionState | null>(null);
  const [saving, setSaving] = useState(false);

  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [kicker, setKicker] = useState("");
  const [summary, setSummary] = useState("");
  const [body, setBody] = useState("");
  const [published, setPublished] = useState(true);

  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (isNew) return;
    let cancelled = false;
    void fetchTopic(id)
      .then((res) => {
        if (cancelled) return;
        const t = res.topic;
        setTopic(t);
        setSlug(t.slug);
        setName(t.name);
        setKicker(t.kicker);
        setSummary(t.summary);
        setBody(t.body);
        setPublished(t.published);
        setLoadError(null);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "加载专题失败。");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, isNew, reloadTick]);

  const missingSections = useMemo(() => {
    const present = new Set<string>();
    for (const match of body.matchAll(/^## (.+)$/gm)) {
      const h = match[1]?.trim();
      if (h) present.add(h);
    }
    return TOPIC_SECTIONS.filter((section) => !present.has(section));
  }, [body]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    const payload = { slug, name, kicker, summary, body, published };
    try {
      if (isNew) {
        const res = await createTopicApi(payload);
        router.replace(asRoute(`/admin/topics?id=${res.id}`));
      } else {
        const res = await updateTopicApi(id, payload);
        setStatus(okActionState(res.message));
        setReloadTick((n) => n + 1);
      }
    } catch (err) {
      setStatus(errorToActionState(err));
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePublished = async () => {
    if (!topic) return;
    setSaving(true);
    try {
      await setTopicPublishedApi(topic.id, !topic.published);
      setReloadTick((n) => n + 1);
    } catch (err) {
      setStatus(errorToActionState(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!topic) return;
    await deleteTopicApi(topic.id);
    router.push(asRoute("/admin/topics"));
  };

  if (loading) {
    return <div className="border border-rule p-6 font-mono text-xs text-ink-3">正在加载专题内容...</div>;
  }
  if (loadError) {
    return (
      <div className="space-y-4 border border-red/40 bg-red-tint p-6 text-sm text-red">
        <p>{loadError}</p>
        <Link href="/admin/topics" className="font-mono text-xs text-ink underline">
          返回专题列表
        </Link>
      </div>
    );
  }

  return (
    <div>
      <EditHeader
        title={isNew ? "新建专题" : topic?.name ?? "编辑专题"}
        meta={
          topic
            ? `#${topic.id} · 排序 ${topic.sort_order} · ${topic.published ? "已发布" : "已下架"} · 更新于 ${formatDateTime(topic.updated_at)}`
            : "新增技术方案专题"
        }
        links={
          <Link
            href="/admin/topics"
            className="inline-flex h-8 items-center border border-rule px-3 font-mono text-xs text-ink no-underline hover:border-ink"
          >
            返回专题列表
          </Link>
        }
      />

      <EditLayout
        form={
          <form onSubmit={(e) => void handleSave(e)} className="space-y-8">
            <FormStatus state={status} />

            <section className="space-y-5 border-b border-rule pb-8">
              <h2 className="font-mono text-xs tracking-[0.12em] text-ink-3 uppercase">标题与摘要</h2>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="标题（1～40 字）" htmlFor="topic-name" error={errorFor(status, "name")}>
                  <Input id="topic-name" value={name} onChange={(e) => setName(e.target.value)} required />
                </Field>
                <Field label="Slug" htmlFor="topic-slug" error={errorFor(status, "slug")}>
                  <Input
                    id="topic-slug"
                    className="font-mono"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    required
                  />
                </Field>
              </div>
              <Field label="短标签（1～12 字）" htmlFor="topic-kicker" error={errorFor(status, "kicker")}>
                <Input id="topic-kicker" value={kicker} onChange={(e) => setKicker(e.target.value)} required />
              </Field>
              <Field label="导读摘要（20～160 字）" htmlFor="topic-summary" error={errorFor(status, "summary")}>
                <Textarea
                  id="topic-summary"
                  rows={3}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  required
                />
              </Field>
              <CheckboxField checked={published} onChange={(e) => setPublished(e.target.checked)}>
                对外发布
              </CheckboxField>
            </section>

            <section className="space-y-4">
              <h2 className="font-mono text-xs tracking-[0.12em] text-ink-3 uppercase">正文（Markdown）</h2>
              <Field
                label="正文内容（至少 500 字）"
                htmlFor="topic-body"
                error={errorFor(status, "body")}
                hint="支持 [[tool:slug]] 与 [[topic:slug]] 内链语法；建议包含右侧 6 个标准二级标题。"
              >
                <Textarea
                  id="topic-body"
                  rows={24}
                  className="font-mono text-[13px]"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  required
                />
              </Field>
            </section>

            <div className="border-t border-rule pt-5">
              <Button type="submit" variant="solid" disabled={saving}>
                {saving ? "保存中..." : isNew ? "创建专题" : "保存修改"}
              </Button>
            </div>
          </form>
        }
        side={
          <>
            {topic && (
              <section className="space-y-3 border border-rule-strong p-4">
                <h2 className="font-mono text-xs text-ink-3 uppercase">发布状态</h2>
                <Button variant="outline" size="sm" disabled={saving} onClick={() => void handleTogglePublished()}>
                  {topic.published ? "下架隐藏" : "重新上架"}
                </Button>
              </section>
            )}

            <section className="space-y-2 border border-rule p-4">
              <h2 className="font-mono text-xs text-ink-3 uppercase">六段结构检查</h2>
              {missingSections.length === 0 ? (
                <p className="font-mono text-xs text-seal">已齐备全部 6 个推荐二级标题。</p>
              ) : (
                <div className="space-y-rel-tight text-xs">
                  <p className="text-amber">缺少以下二级标题（不阻断保存）：</p>
                  <ul className="list-disc pl-4 font-mono text-ink-2">
                    {missingSections.map((sec) => (
                      <li key={sec}>## {sec}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>

            {topic && (
              <section className="space-y-3 border border-rule p-4">
                <h2 className="font-mono text-xs text-ink-3 uppercase">危险操作</h2>
                <InlineConfirmButton
                  label="删除这篇专题"
                  confirmLabel="确认删除专题"
                  warning={`即将永久删除专题「${topic.name}」。`}
                  disabled={saving}
                  onConfirm={handleDelete}
                />
              </section>
            )}
          </>
        }
      />
    </div>
  );
}

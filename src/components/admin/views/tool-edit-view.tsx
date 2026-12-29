"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { EditHeader, EditLayout, EditStickyFooter } from "@/components/admin/form-layout";
import { FormStatus, errorFor } from "@/components/admin/form-status";
import { Button, ButtonLink } from "@/components/ui/button";
import { FactGrid } from "@/components/ui/fact-grid";
import { CheckboxField, Field, Input, Select, Textarea } from "@/components/ui/forms";
import { InlineConfirmButton } from "@/components/ui/inline-confirm-button";
import { asRoute } from "@/lib/routes";
import {
  createToolApi,
  deleteToolApi,
  fetchTool,
  setToolPublishedApi,
  updateToolApi,
} from "@/modules/admin/client-api";
import type { AdminToolDetailRow } from "@/modules/admin/client-types";
import type { ActionState } from "@/modules/admin/schemas";
import {
  HARDWARE_LABELS,
  HARDWARE_TIERS,
  PLATFORMS,
  PLATFORM_LABELS,
  PRICING_LABELS,
  PRICING_MODELS,
  TOOL_CATEGORIES,
  type HardwareTier,
  type Platform,
  type PricingModel,
  type ToolCategoryId,
} from "@/modules/content/contracts";

import {
  errorToActionState,
  formatDateTime,
  okActionState,
  resolveAdminReturnHref,
  sanitizeAdminReturnQuery,
} from "./admin-view-helpers";

export function ToolEditView({
  id,
  returnQuery,
}: {
  id?: number;
  returnQuery?: string | null;
}) {
  const router = useRouter();
  const isNew = id === undefined;

  const [tool, setTool] = useState<AdminToolDetailRow | null>(null);
  const [loading, setLoading] = useState(!isNew);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState<ActionState | null>(null);
  const [saving, setSaving] = useState(false);

  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [tagline, setTagline] = useState("");
  const [summary, setSummary] = useState("");
  const [bestFor, setBestFor] = useState("");
  const [highlightsText, setHighlightsText] = useState("");
  const [category, setCategory] = useState<ToolCategoryId>("inference");
  const [platforms, setPlatforms] = useState<Platform[]>(["macos", "linux"]);
  const [license, setLicense] = useState("MIT");
  const [isOpenSource, setIsOpenSource] = useState(true);
  const [pricing, setPricing] = useState<PricingModel>("open");
  const [hardware, setHardware] = useState<HardwareTier>("cpu");
  const [hardwareNote, setHardwareNote] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [repoUrl, setRepoUrl] = useState("");
  const [docsUrl, setDocsUrl] = useState("");
  const [featured, setFeatured] = useState(false);
  const [published, setPublished] = useState(true);

  const [reloadTick, setReloadTick] = useState(0);

  const cleanReturnParam = sanitizeAdminReturnQuery("tools", returnQuery);
  const backHref = resolveAdminReturnHref("tools", "/admin/tools", returnQuery);

  useEffect(() => {
    if (isNew) return;
    let cancelled = false;
    const run = async () => {
      const res = await fetchTool(id);
      if (cancelled) return;
      const t = res.tool;
      setTool(t);
      setSlug(t.slug);
      setName(t.name);
      setTagline(t.tagline);
      setSummary(t.summary);
      setBestFor(t.best_for);
      setHighlightsText((t.highlights ?? []).join("\n"));
      setCategory(t.category);
      setPlatforms(t.platforms ?? []);
      setLicense(t.license);
      setIsOpenSource(t.is_open_source);
      setPricing(t.pricing);
      setHardware(t.hardware);
      setHardwareNote(t.hardware_note ?? "");
      setWebsiteUrl(t.website_url);
      setRepoUrl(t.repo_url ?? "");
      setDocsUrl(t.docs_url ?? "");
      setFeatured(t.featured);
      setPublished(t.published);
      setLoadError(null);
    };
    void run()
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "加载工具失败。");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, isNew, reloadTick]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    const highlights = highlightsText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const payload = {
      slug,
      name,
      tagline,
      summary,
      bestFor,
      highlights,
      category,
      platforms,
      license,
      isOpenSource,
      pricing,
      hardware,
      hardwareNote,
      websiteUrl,
      repoUrl,
      docsUrl,
      featured,
      published,
    };
    try {
      if (isNew) {
        const res = await createToolApi(payload);
        const nextUrl = cleanReturnParam
          ? `/admin/tools?id=${res.id}&return=${encodeURIComponent(cleanReturnParam)}`
          : `/admin/tools?id=${res.id}`;
        router.replace(asRoute(nextUrl));
      } else {
        const res = await updateToolApi(id, payload);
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
    if (!tool) return;
    setSaving(true);
    try {
      await setToolPublishedApi(tool.id, !tool.published);
      setReloadTick((n) => n + 1);
    } catch (err) {
      setStatus(errorToActionState(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!tool) return;
    await deleteToolApi(tool.id);
    router.push(asRoute(backHref));
  };

  if (loading) {
    return <div className="border border-rule p-6 font-mono text-xs text-ink-3">正在加载工具表单...</div>;
  }
  if (loadError) {
    return (
      <div className="space-y-4 border border-red/40 bg-red-tint p-6 text-sm text-red">
        <p>{loadError}</p>
        <Link href={asRoute(backHref)} className="font-mono text-xs text-ink underline">
          返回工具列表
        </Link>
      </div>
    );
  }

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
            {tool && (
              <>
                <span aria-hidden="true">/</span>
                <span className="tabular-nums">
                  #{tool.id} · {tool.slug}
                </span>
              </>
            )}
          </div>
        }
        title={isNew ? "新建工具" : tool?.name ?? "编辑工具"}
        meta={
          tool
            ? `${tool.published ? "已发布" : "已下架"} · 核实于 ${formatDateTime(tool.verified_at)}`
            : "新增工具目录条目"
        }
        links={
          tool?.published ? (
            <ButtonLink href={asRoute(`/tools/${tool.slug}`)} variant="outline" size="sm">
              查看公开页
            </ButtonLink>
          ) : undefined
        }
      />

      <EditLayout
        form={
          <form onSubmit={async (e) => { await handleSave(e); }} className="space-y-8">
            <FormStatus state={status} />

            <section className="space-y-5 border-b border-rule pb-8">
              <h2 className="font-mono text-xs tracking-[0.12em] text-ink-3 uppercase">基本</h2>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="名称" htmlFor="tool-name" error={errorFor(status, "name")}>
                  <Input id="tool-name" value={name} onChange={(e) => setName(e.target.value)} required />
                </Field>
                <Field label="Slug" htmlFor="tool-slug" error={errorFor(status, "slug")} hint="小写字母、数字和短横线">
                  <Input
                    id="tool-slug"
                    className="font-mono"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    required
                  />
                </Field>
              </div>
              <Field label="一句话定位（6～40 字）" htmlFor="tool-tagline" error={errorFor(status, "tagline")}>
                <Input id="tool-tagline" value={tagline} onChange={(e) => setTagline(e.target.value)} required />
              </Field>
              <Field label="简介（40～220 字）" htmlFor="tool-summary" error={errorFor(status, "summary")}>
                <Textarea
                  id="tool-summary"
                  rows={4}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  required
                />
              </Field>
              <Field label="最适合谁（4～60 字）" htmlFor="tool-bestFor" error={errorFor(status, "bestFor")}>
                <Input id="tool-bestFor" value={bestFor} onChange={(e) => setBestFor(e.target.value)} required />
              </Field>
              <Field
                label="核心要点（恰好 3 行，每行 4～50 字）"
                htmlFor="tool-highlights"
                error={errorFor(status, "highlights")}
              >
                <Textarea
                  id="tool-highlights"
                  rows={4}
                  value={highlightsText}
                  onChange={(e) => setHighlightsText(e.target.value)}
                  required
                />
              </Field>
            </section>

            <section className="space-y-5 border-b border-rule pb-8">
              <h2 className="font-mono text-xs tracking-[0.12em] text-ink-3 uppercase">归类</h2>
              <Field label="分类" htmlFor="tool-category" error={errorFor(status, "category")}>
                <Select
                  id="tool-category"
                  value={category}
                  onChange={(e) => {
                    const matched = TOOL_CATEGORIES.find((item) => item.id === e.target.value);
                    if (matched) setCategory(matched.id);
                  }}
                >
                  {TOOL_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              </Field>

              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-ink">运行平台（至少选一项）</legend>
                <div className="flex flex-wrap gap-4 pt-1">
                  {PLATFORMS.map((p) => (
                    <CheckboxField
                      key={p}
                      checked={platforms.includes(p)}
                      onChange={(e) =>
                        setPlatforms((prev) =>
                          e.target.checked ? [...new Set([...prev, p])] : prev.filter((item) => item !== p),
                        )
                      }
                    >
                      {PLATFORM_LABELS[p]}
                    </CheckboxField>
                  ))}
                </div>
                {errorFor(status, "platforms") && (
                  <p className="text-xs text-red">{errorFor(status, "platforms")}</p>
                )}
              </fieldset>
            </section>

            <section className="space-y-5 border-b border-rule pb-8">
              <h2 className="font-mono text-xs tracking-[0.12em] text-ink-3 uppercase">属性</h2>
              <div className="grid gap-5 sm:grid-cols-3">
                <Field label="许可证" htmlFor="tool-license" error={errorFor(status, "license")}>
                  <Input id="tool-license" value={license} onChange={(e) => setLicense(e.target.value)} required />
                </Field>
                <Field label="收费模式" htmlFor="tool-pricing" error={errorFor(status, "pricing")}>
                  <Select
                    id="tool-pricing"
                    value={pricing}
                    onChange={(e) => {
                      const matched = PRICING_MODELS.find((item) => item === e.target.value);
                      if (matched) setPricing(matched);
                    }}
                  >
                    {PRICING_MODELS.map((m) => (
                      <option key={m} value={m}>
                        {PRICING_LABELS[m]}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="算力门槛" htmlFor="tool-hardware" error={errorFor(status, "hardware")}>
                  <Select
                    id="tool-hardware"
                    value={hardware}
                    onChange={(e) => {
                      const matched = HARDWARE_TIERS.find((item) => item === e.target.value);
                      if (matched) setHardware(matched);
                    }}
                  >
                    {HARDWARE_TIERS.map((h) => (
                      <option key={h} value={h}>
                        {HARDWARE_LABELS[h]}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field label="硬件补充说明（可选）" htmlFor="tool-hardwareNote" error={errorFor(status, "hardwareNote")}>
                <Input
                  id="tool-hardwareNote"
                  value={hardwareNote}
                  onChange={(e) => setHardwareNote(e.target.value)}
                  maxLength={120}
                />
              </Field>
              <div className="flex flex-wrap gap-6">
                <CheckboxField checked={isOpenSource} onChange={(e) => setIsOpenSource(e.target.checked)}>
                  开源项目
                </CheckboxField>
                <CheckboxField checked={featured} onChange={(e) => setFeatured(e.target.checked)}>
                  精选推荐
                </CheckboxField>
                <CheckboxField checked={published} onChange={(e) => setPublished(e.target.checked)}>
                  对外发布
                </CheckboxField>
              </div>
            </section>

            <section className="space-y-5">
              <h2 className="font-mono text-xs tracking-[0.12em] text-ink-3 uppercase">链接</h2>
              <Field label="官网地址" htmlFor="tool-website" error={errorFor(status, "websiteUrl")}>
                <Input
                  id="tool-website"
                  type="url"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  required
                />
              </Field>
              <Field label="代码仓库（可选）" htmlFor="tool-repo" error={errorFor(status, "repoUrl")}>
                <Input id="tool-repo" type="url" value={repoUrl} onChange={(e) => setRepoUrl(e.target.value)} />
              </Field>
              <Field label="官方文档（可选）" htmlFor="tool-docs" error={errorFor(status, "docsUrl")}>
                <Input id="tool-docs" type="url" value={docsUrl} onChange={(e) => setDocsUrl(e.target.value)} />
              </Field>
            </section>

            <EditStickyFooter>
              <Button type="submit" variant="solid" disabled={saving}>
                {saving ? "保存中..." : isNew ? "创建工具" : "保存并更新核实时间"}
              </Button>
            </EditStickyFooter>
          </form>
        }
        side={
          tool ? (
            <>
              <section className="space-y-rel-group">
                <h2 className="font-mono text-[11px] tracking-[0.08em] text-ink-3 uppercase">发布状态</h2>
                <Button variant="outline" size="sm" disabled={saving} onClick={async () => { await handleTogglePublished(); }}>
                  {tool.published ? "下架隐藏" : "重新上架"}
                </Button>
              </section>
              <section className="border-t border-rule pt-rel-block">
                <FactGrid
                  columns={2}
                  density="compact"
                  items={[
                    {
                      key: "repo",
                      label: "GitHub 仓库",
                      value: tool.repo_full_name ?? "—",
                      fullWidth: true,
                      mono: true,
                    },
                    {
                      key: "stars",
                      label: "Stars",
                      value: tool.stars !== null ? tool.stars.toLocaleString() : "—",
                      mono: true,
                    },
                    {
                      key: "starsFetchedAt",
                      label: "同步时间",
                      value: formatDateTime(tool.stars_fetched_at),
                      mono: true,
                      tone: "muted",
                    },
                  ]}
                />
              </section>
              <section className="border-t border-rule pt-rel-block">
                <InlineConfirmButton
                  label="删除这个工具"
                  confirmLabel="确认删除工具"
                  warning={`即将永久删除「${tool.name}」，删除后需重新发布静态站点才能从线上移除。`}
                  disabled={saving}
                  onConfirm={handleDelete}
                />
              </section>
            </>
          ) : (
            <p className="text-xs leading-relaxed text-ink-3">
              保存工具后会自动刷新核实日期与站内检索字段；如需同步到线上静态站，请前往概览页点击“发布到线上”。
            </p>
          )
        }
      />
    </div>
  );
}

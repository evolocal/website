"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { PageTitle } from "@/components/admin/form-layout";
import { FormStatus } from "@/components/admin/form-status";
import { Button, ButtonLink } from "@/components/ui/button";
import { FactGrid } from "@/components/ui/fact-grid";
import { Tag } from "@/components/ui/tag";
import { asRoute } from "@/lib/routes";
import { fetchDashboard, triggerDeployApi, triggerIngestApi } from "@/modules/admin/client-api";
import type { DashboardResponse } from "@/modules/admin/client-types";
import type { ActionState } from "@/modules/admin/schemas";
import { FEED_ITEM_STATUS_LABELS, FEED_ITEM_STATUSES } from "@/modules/content/contracts";

import {
  errorToActionState,
  extractTriage,
  formatDateTime,
  formatShortDate,
  okActionState,
} from "./admin-view-helpers";

export function DashboardView() {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionState, setActionState] = useState<ActionState | null>(null);
  const [triggerBusy, setTriggerBusy] = useState<"ingest" | "deploy" | null>(null);

  const [reloadTick, setReloadTick] = useState(0);

  const reload = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    setReloadTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetchDashboard()
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setLoadError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : "加载概览失败。");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  const handleIngest = async () => {
    setTriggerBusy("ingest");
    setActionState(null);
    try {
      const res = await triggerIngestApi(false);
      setActionState(okActionState(res.message));
    } catch (err) {
      setActionState(errorToActionState(err, "触发抓取失败"));
    } finally {
      setTriggerBusy(null);
    }
  };

  const handleDeploy = async () => {
    setTriggerBusy("deploy");
    setActionState(null);
    try {
      const res = await triggerDeployApi();
      setActionState(okActionState(res.message));
    } catch (err) {
      setActionState(errorToActionState(err, "触发发布失败"));
    } finally {
      setTriggerBusy(null);
    }
  };

  return (
    <div className="space-y-10">
      <PageTitle
        title="后台概览"
        note="线上内容审核、测评核实与静态站点发布"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={triggerBusy !== null}
              onClick={() => void handleIngest()}
            >
              {triggerBusy === "ingest" ? "触发中..." : "立即抓取"}
            </Button>
            <Button
              variant="solid"
              size="sm"
              disabled={triggerBusy !== null}
              onClick={() => void handleDeploy()}
            >
              {triggerBusy === "deploy" ? "触发中..." : "发布到线上"}
            </Button>
          </div>
        }
      />

      <FormStatus state={actionState} />

      {data && !data.workflowConfigured && (
        <p className="border border-rule px-4 py-3 font-mono text-xs leading-5 text-ink-3">
          提示：如需在后台一键触发“立即抓取 / 发布到线上”，请在 Supabase Edge Function Secrets 中配置
          GITHUB_DEPLOY_TOKEN 与 GITHUB_DEPLOY_REPO。
        </p>
      )}

      {loading && (
        <div className="border border-rule p-6 font-mono text-xs text-ink-3">正在加载后台概览...</div>
      )}

      {loadError && (
        <div className="border border-red/40 bg-red-tint p-5 text-sm text-red">
          {loadError}
          <Button variant="outline" size="sm" className="ms-4" onClick={reload}>
            重试
          </Button>
        </div>
      )}

      {data && (
        <>
          <section aria-label="状态统计" className="grid grid-cols-2 gap-px border border-rule-strong bg-rule-strong sm:grid-cols-3 lg:grid-cols-6">
            {FEED_ITEM_STATUSES.map((status) => (
              <Link
                key={status}
                href={asRoute(`/admin/queue?status=${status}`)}
                className="block bg-paper p-5 no-underline transition-colors hover:bg-surface-hover"
              >
                <p className="font-mono text-xs tracking-[0.08em] text-ink-3 uppercase">
                  动态 · {FEED_ITEM_STATUS_LABELS[status]}
                </p>
                <p className="mt-2 font-mono text-3xl text-ink tabular-nums">
                  {data.queueCounts[status] ?? 0}
                </p>
              </Link>
            ))}
            <Link
              href={asRoute("/admin/benchmarks?status=pending")}
              className="block bg-paper p-5 no-underline transition-colors hover:bg-surface-hover"
            >
              <p className="font-mono text-xs tracking-[0.08em] text-seal uppercase">测评 · 待核实</p>
              <p className="mt-2 font-mono text-3xl text-ink tabular-nums">
                {data.benchmarkCounts.pending ?? 0}
              </p>
            </Link>
            <Link
              href={asRoute("/admin/feedback?status=open")}
              className="block bg-paper p-5 no-underline transition-colors hover:bg-surface-hover"
            >
              <p className="font-mono text-xs tracking-[0.08em] text-amber uppercase">反馈 · 待排查</p>
              <p className="mt-2 font-mono text-3xl text-ink tabular-nums">
                {data.feedbackCounts?.open ?? 0}
              </p>
            </Link>
          </section>

          <section aria-label="最近抓取" className="border-t border-rule-strong pt-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-xl">最近一次抓取</h2>
              <Link href="/admin/runs" className="font-mono text-xs text-ink-2 underline underline-offset-4 hover:text-ink">
                全部抓取记录
              </Link>
            </div>
            {data.latestRun ? (
              <FactGrid
                columns={3}
                surface="subtle"
                className="mt-rel-cluster"
                listClassName="@min-[40rem]:grid-cols-4"
                items={[
                  {
                    key: "started",
                    label: "开始时间",
                    value: formatDateTime(data.latestRun.started_at),
                    mono: true,
                  },
                  {
                    key: "trigger",
                    label: "触发方式",
                    value: data.latestRun.trigger,
                    mono: true,
                  },
                  {
                    key: "status",
                    label: "结果状态",
                    value: data.latestRun.status,
                    mono: true,
                    tone:
                      data.latestRun.status === "ok"
                        ? "seal"
                        : data.latestRun.status === "error"
                          ? "red"
                          : "amber",
                  },
                  {
                    key: "counts",
                    label: "新写入 / 待审",
                    value: `${String(data.latestRun.stats?.inserted ?? 0)} / ${String(data.latestRun.stats?.pending ?? 0)}`,
                    mono: true,
                  },
                ]}
              />
            ) : (
              <p className="mt-3 text-sm text-ink-3">暂无抓取记录。</p>
            )}
          </section>

          <section aria-label="待审动态预览" className="border-t border-rule-strong pt-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-xl">待审动态（前 8 条）</h2>
              <ButtonLink href="/admin/queue" variant="outline" size="sm">
                进入待审池
              </ButtonLink>
            </div>
            {data.pendingPreview.length === 0 ? (
              <p className="mt-4 text-sm text-ink-3">当前待审池为空。</p>
            ) : (
              <ul className="mt-4 divide-y divide-rule border-t border-b border-ink">
                {data.pendingPreview.map((item) => {
                  const triage = extractTriage(item.raw);
                  return (
                    <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <Link
                          href={asRoute(`/admin/queue?id=${item.id}`)}
                          className="text-sm font-medium text-ink no-underline hover:text-seal hover:underline"
                        >
                          {item.title_zh || item.title}
                        </Link>
                        <p className="mt-1 font-mono text-xs text-ink-3 tabular-nums">
                          {item.source_name} · {item.score} · {formatShortDate(item.published_at)}
                        </p>
                      </div>
                      {triage?.verdict && (
                        <Tag
                          tone={
                            triage.verdict === "approve"
                              ? "seal"
                              : triage.verdict === "reject"
                                ? "red"
                                : "amber"
                          }
                          className="bg-surface-subtle px-inset-micro-x uppercase"
                        >
                          {triage.verdict}
                        </Tag>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}

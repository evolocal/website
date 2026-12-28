"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { PageTitle } from "@/components/admin/form-layout";
import { FormStatus } from "@/components/admin/form-status";
import { AgentInlineSummary } from "@/components/site/agent-interaction-cells";
import { OsInlineBreakdown } from "@/components/site/os-ops-scores";
import { Button } from "@/components/ui/button";
import { FactGrid, FactItem } from "@/components/ui/fact-grid";
import { Input } from "@/components/ui/forms";
import { MetricBar } from "@/components/ui/metric-bar";
import { StatusSelect, type StatusDotTone, type StatusOption } from "@/components/ui/status-select";
import { TabBar, type TabBarButtonItem, type TabDotTone } from "@/components/ui/tab-bar";
import { Tag, type TagTone } from "@/components/ui/tag";
import { asRoute } from "@/lib/routes";
import {
  approveBenchmark,
  fetchBenchmarks,
  rejectBenchmark,
  setUserTrustLevel,
} from "@/modules/admin/client-api";
import type { AdminBenchmarkRow } from "@/modules/admin/client-types";
import type { ActionState } from "@/modules/admin/schemas";
import { isUnknownHardware } from "@/modules/community/benchmark-rows";
import {
  SUBMISSION_STATUSES,
  SUBMISSION_STATUS_LABEL,
  SUBMISSION_VISIBILITY_LABEL,
  USER_TRUST_LEVELS,
  type SubmissionStatus,
  type UserTrustLevel,
} from "@/modules/community/contracts";
import { AGENT_INTERACTION_SUITE } from "@/modules/community/agent-interaction";
import { OS_OPS_SUITE, hasOsOpsScores } from "@/modules/community/os-ops";

import { errorToActionState, formatDateTime, okActionState } from "./admin-view-helpers";

const TRUST_LABELS: Record<UserTrustLevel, string> = {
  standard: "standard（需审核）",
  trusted: "trusted（自动通过）",
  blocked: "blocked（禁止提交）",
};

const TRUST_TONES: Record<UserTrustLevel, StatusDotTone> = {
  standard: "muted",
  trusted: "seal",
  blocked: "red",
};

const TRUST_OPTIONS: readonly StatusOption<UserTrustLevel>[] = USER_TRUST_LEVELS.map((level) => ({
  value: level,
  label: TRUST_LABELS[level],
  tone: TRUST_TONES[level],
}));

const SUBMISSION_STATUS_DOT_TONE: Record<SubmissionStatus, TabDotTone> = {
  pending: "amber",
  approved: "seal",
  rejected: "red",
  withdrawn: "muted",
};

const SUBMISSION_STATUS_TAG_TONE: Record<SubmissionStatus, TagTone> = {
  pending: "amber",
  approved: "seal",
  rejected: "red",
  withdrawn: "neutral",
};

export function BenchmarkCard({
  item,
  onMutated,
}: {
  item: AdminBenchmarkRow;
  onMutated: (state: ActionState) => Promise<void>;
}) {
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reason, setReason] = useState(item.reject_reason ?? "");
  const [busy, setBusy] = useState(false);
  const [trustSaving, setTrustSaving] = useState(false);
  const unknownHardware = isUnknownHardware(item.hardware_class, item.hardware_label);

  const run = async (fn: () => Promise<{ message: string }>): Promise<boolean> => {
    setBusy(true);
    try {
      const res = await fn();
      await onMutated(okActionState(res.message));
      return true;
    } catch (err) {
      await onMutated(errorToActionState(err));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleTrustChange = async (nextLevel: UserTrustLevel) => {
    if (nextLevel === item.trust_level || busy || trustSaving) return;
    setTrustSaving(true);
    try {
      const res = await setUserTrustLevel(item.user_id, nextLevel);
      await onMutated(okActionState(res.message));
    } catch (err) {
      await onMutated(errorToActionState(err));
    } finally {
      setTrustSaving(false);
    }
  };

  const canApprove = item.status !== "approved" && item.status !== "withdrawn";
  const canReject = item.status !== "rejected" && item.status !== "withdrawn";

  return (
    <article className="border-t border-rule py-5">
      <div className="flex flex-wrap items-start justify-between gap-rel-group">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-rel-tight font-mono text-sm">
            <span className="font-semibold text-ink tabular-nums">#{item.id}</span>
            <span className="break-all text-ink">{item.artifact_id}</span>
          </div>
          <p className="mt-rel-atomic font-mono text-xs text-ink-3">
            {item.engine} / {item.backend} · {item.suite}@{item.bundle_version} · 推理:{item.reasoning_mode}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-rel-tight">
          {item.binding_confidence === "unmatched_local" && (
            <Tag tone="amber" className="bg-amber/12 px-inset-micro-x py-inset-micro-y">
              unmatched_local
            </Tag>
          )}
          {unknownHardware && (
            <Tag tone="amber" className="bg-amber/12 px-inset-micro-x py-inset-micro-y">
              未识别硬件 · 不参与聚合
            </Tag>
          )}
          <Tag
            tone={SUBMISSION_STATUS_TAG_TONE[item.status]}
            className="bg-surface-subtle px-inset-micro-x py-inset-micro-y"
          >
            {SUBMISSION_STATUS_LABEL[item.status]}
          </Tag>
        </div>
      </div>

      <FactGrid columns={3} surface="subtle" bleed className="mt-rel-cluster">
        <FactItem
          label="硬件"
          value={`${item.hardware_label} (${item.hardware_class})`}
          tone={unknownHardware ? "amber" : "default"}
          mono
          hint={unknownHardware ? "不计入社区同硬件聚合；建议确认是否来自旧版 InferYard" : undefined}
        />
        <FactItem
          label={`速度 (${item.speed_metric})`}
          value={item.speed_tps !== null ? `${item.speed_tps.toFixed(1)} tok/s` : "—"}
          mono
        />
        <FactItem
          label="通过率"
          value={
            <MetricBar
              rate={item.pass_rate}
              passed={item.passed}
              total={item.total}
              size="sm"
            />
          }
          tabular={false}
        />
        <FactItem
          label="核实时间"
          value={formatDateTime(item.reviewed_at)}
          mono
        />
        {(item.suite === OS_OPS_SUITE || hasOsOpsScores(item.category_scores)) && (
          <FactItem
            label="分系统通过率"
            fullWidth
            tabular={false}
            value={<OsInlineBreakdown scores={item.category_scores} showEmpty={item.suite === OS_OPS_SUITE} />}
          />
        )}
        {(item.suite === AGENT_INTERACTION_SUITE || Boolean(item.agent_metrics)) && (
          <FactItem
            label="Agent 交互"
            fullWidth
            tabular={false}
            value={<AgentInlineSummary agentId={item.agent_id} metrics={item.agent_metrics} locale="zh" />}
          />
        )}
        {item.note && (
          <FactItem
            label="提交备注"
            fullWidth
            tabular={false}
            tone="muted"
            value={item.note}
          />
        )}
        {item.reject_reason && (
          <FactItem
            label="拒绝原因"
            fullWidth
            tabular={false}
            mono
            tone="red"
            value={item.reject_reason}
          />
        )}
      </FactGrid>

      <div className="mt-rel-cluster flex flex-wrap items-center justify-between gap-rel-group">
        <span className="font-mono text-xs text-ink-3 tabular-nums">
          @{item.github_login} · {SUBMISSION_VISIBILITY_LABEL[item.visibility]} · {formatDateTime(item.created_at)}
        </span>

        <div className="ms-auto flex flex-wrap items-center gap-rel-tight">
          <StatusSelect
            value={item.trust_level}
            options={TRUST_OPTIONS}
            onChange={async (next) => { await handleTrustChange(next); }}
            aria-label={`设置 @${item.github_login} 的信任等级`}
            disabled={busy}
            pending={trustSaving}
            controlSize="sm"
            className="w-48"
          />

          {canReject && (
            <Button
              variant="danger"
              size="sm"
              disabled={busy}
              aria-expanded={rejectOpen}
              onClick={() => setRejectOpen((prev) => !prev)}
            >
              {rejectOpen ? "取消" : "拒绝"}
            </Button>
          )}

          {canApprove && (
            <Button
              variant="solid"
              size="sm"
              disabled={busy}
              onClick={async () => { await run(() => approveBenchmark(item.id)); }}
            >
              通过并公开
            </Button>
          )}
        </div>
      </div>

      {rejectOpen && canReject && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => rejectBenchmark(item.id, reason)).then((ok) => {
              if (ok) setRejectOpen(false);
            });
          }}
          className="mt-rel-group flex flex-wrap items-center gap-rel-tight border-t border-rule pt-rel-group"
        >
          <Input
            controlSize="sm"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="拒绝原因（可选，≤ 280 字）"
            maxLength={280}
            className="min-w-60 flex-1 text-xs"
            autoFocus
          />
          <Button type="submit" variant="danger" size="sm" className="h-9" disabled={busy}>
            确认拒绝
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9"
            disabled={busy}
            onClick={() => setRejectOpen(false)}
          >
            取消
          </Button>
        </form>
      )}
    </article>
  );
}

export function BenchmarksView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawStatus = searchParams.get("status") ?? "pending";
  const status: SubmissionStatus = SUBMISSION_STATUSES.includes(rawStatus as SubmissionStatus)
    ? (rawStatus as SubmissionStatus)
    : "pending";

  const [counts, setCounts] = useState<Record<SubmissionStatus, number>>({
    pending: 0,
    approved: 0,
    rejected: 0,
    withdrawn: 0,
  });
  const [items, setItems] = useState<AdminBenchmarkRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState<ActionState | null>(null);

  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void fetchBenchmarks(status)
      .then((res) => {
        if (cancelled) return;
        setCounts(res.counts);
        setItems(res.items);
      })
      .catch((err) => {
        if (!cancelled) setStatusMsg(errorToActionState(err, "加载测评提交失败"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [status, reloadTick]);

  const handleMutated = async (next: ActionState) => {
    setStatusMsg(next);
    setReloadTick((n) => n + 1);
  };

  const tabs: TabBarButtonItem<SubmissionStatus>[] = SUBMISSION_STATUSES.map((tab) => ({
    id: tab,
    label: SUBMISSION_STATUS_LABEL[tab],
    count: counts[tab] ?? 0,
    dotTone: SUBMISSION_STATUS_DOT_TONE[tab],
  }));

  return (
    <div className="space-y-6">
      <PageTitle title="测评审核" note="核实社区提交的 InferYard 实测结果并管理提交者信任等级" />

      <TabBar
        active={status}
        items={tabs}
        onChange={(tab) => router.push(asRoute(`/admin/benchmarks?status=${tab}`))}
        ariaLabel="按审核状态筛选测评"
      />

      <FormStatus state={statusMsg} />

      {loading ? (
        <div className="border border-rule p-6 font-mono text-xs text-ink-3">正在加载测评记录...</div>
      ) : items.length === 0 ? (
        <p className="border border-rule p-6 text-sm text-ink-3">
          当前「{SUBMISSION_STATUS_LABEL[status]}」状态下暂无记录。
        </p>
      ) : (
        <div className="border-b border-ink">
          {items.map((item) => (
            <BenchmarkCard key={item.id} item={item} onMutated={handleMutated} />
          ))}
        </div>
      )}
    </div>
  );
}

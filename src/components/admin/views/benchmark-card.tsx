"use client";

import { useState } from "react";

import { AgentInlineSummary } from "@/components/site/agent-interaction-cells";
import { OsInlineBreakdown } from "@/components/site/os-ops-scores";
import { Button } from "@/components/ui/button";
import { FactGrid, FactItem } from "@/components/ui/fact-grid";
import { Input } from "@/components/ui/forms";
import { MetricBar } from "@/components/ui/metric-bar";
import { StatusSelect, type StatusDotTone, type StatusOption } from "@/components/ui/status-select";
import { Tag, type TagTone } from "@/components/ui/tag";
import {
  approveBenchmark,
  rejectBenchmark,
  setUserTrustLevel,
} from "@/modules/admin/client-api";
import type { AdminBenchmarkRow } from "@/modules/admin/client-types";
import type { ActionState } from "@/modules/admin/schemas";
import { AGENT_INTERACTION_SUITE } from "@/modules/community/agent-interaction";
import { isUnknownHardware } from "@/modules/community/benchmark-rows";
import {
  SUBMISSION_STATUS_LABEL,
  SUBMISSION_VISIBILITY_LABEL,
  USER_TRUST_LEVELS,
  type SubmissionStatus,
  type UserTrustLevel,
} from "@/modules/community/contracts";
import { parseLaunchConfig } from "@/modules/community/launch-config";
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
  const memoryOverride = parseLaunchConfig(item.launch_config)?.memory_override === true;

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
          {memoryOverride && (
            <Tag
              tone="amber"
              data-memory-override="true"
              title="强制覆盖内存限制运行并提交"
              className="bg-amber/12 px-inset-micro-x py-inset-micro-y"
            >
              内存覆写
            </Tag>
          )}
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
            onChange={async (next) => {
              await handleTrustChange(next);
            }}
            aria-label={`设置 @${item.github_login} 的信任等级`}
            disabled={busy}
            pending={trustSaving}
            controlSize="sm"
            className="w-48 max-sm:min-h-11"
          />

          {canReject && (
            <Button
              variant="danger"
              size="sm"
              className="max-sm:min-h-11"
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
              className="max-sm:min-h-11"
              disabled={busy}
              onClick={async () => {
                await run(() => approveBenchmark(item.id));
              }}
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
          <Button
            type="submit"
            variant="danger"
            size="sm"
            className="h-9 max-sm:min-h-11"
            disabled={busy}
          >
            确认拒绝
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-9 max-sm:min-h-11"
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

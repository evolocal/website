"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { PageTitle } from "@/components/admin/form-layout";
import { FormStatus } from "@/components/admin/form-status";
import { OsInlineBreakdown } from "@/components/site/os-ops-scores";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/forms";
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
import { OS_OPS_SUITE, hasOsOpsScores } from "@/modules/community/os-ops";

import { errorToActionState, formatDateTime, okActionState } from "./admin-view-helpers";

const TRUST_LABELS: Record<UserTrustLevel, string> = {
  standard: "standard（需审核）",
  trusted: "trusted（自动通过）",
  blocked: "blocked（禁止提交）",
};

export function BenchmarkCard({
  item,
  onMutated,
}: {
  item: AdminBenchmarkRow;
  onMutated: (state: ActionState) => Promise<void>;
}) {
  const [reason, setReason] = useState(item.reject_reason ?? "");
  const [trust, setTrust] = useState<UserTrustLevel>(item.trust_level);
  const [busy, setBusy] = useState(false);
  const unknownHardware = isUnknownHardware(item.hardware_class, item.hardware_label);

  const run = async (fn: () => Promise<{ message: string }>) => {
    setBusy(true);
    try {
      const res = await fn();
      await onMutated(okActionState(res.message));
    } catch (err) {
      await onMutated(errorToActionState(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="border-t border-rule py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-semibold text-ink">#{item.id}</span>
          <span className="font-mono text-sm text-ink">{item.artifact_id}</span>
          <span className="border border-rule px-inset-micro-x py-inset-micro-y font-mono text-xs text-ink-2">
            {item.engine} / {item.backend}
          </span>
          <span className="border border-rule px-inset-micro-x py-inset-micro-y font-mono text-xs text-ink-3">
            {item.suite}@{item.bundle_version} · 推理:{item.reasoning_mode}
          </span>
          {item.binding_confidence === "unmatched_local" && (
            <span className="border border-amber px-inset-micro-x py-inset-micro-y font-mono text-xs text-amber">
              unmatched_local
            </span>
          )}
          {unknownHardware && (
            <span className="border border-amber px-inset-micro-x py-inset-micro-y font-mono text-xs text-amber">
              未识别硬件 · 不参与聚合
            </span>
          )}
        </div>
        <span className="font-mono text-xs text-ink-3">
          @{item.github_login} · {SUBMISSION_VISIBILITY_LABEL[item.visibility]} · {formatDateTime(item.created_at)}
        </span>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-3 border border-rule p-3 font-mono text-xs sm:grid-cols-4">
        <div>
          <dt className="text-ink-3">硬件</dt>
          <dd className={`mt-1 ${unknownHardware ? "text-amber" : "text-ink"}`}>
            {item.hardware_label} ({item.hardware_class})
          </dd>
          {unknownHardware && (
            <dd className="mt-1 text-[11px] leading-snug text-amber">
              不计入社区同硬件聚合；建议确认是否来自旧版 InferYard
            </dd>
          )}
        </div>
        <div>
          <dt className="text-ink-3">速度 ({item.speed_metric})</dt>
          <dd className="mt-1 text-ink">
            {item.speed_tps !== null ? `${item.speed_tps.toFixed(1)} tok/s` : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-ink-3">通过率</dt>
          <dd className="mt-1 text-ink">
            {item.pass_rate !== null
              ? `${(item.pass_rate * 100).toFixed(1)}%${item.passed !== null && item.total !== null ? ` (${item.passed}/${item.total})` : ""}`
              : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-ink-3">状态 / 核实时间</dt>
          <dd className="mt-1 text-ink">
            {SUBMISSION_STATUS_LABEL[item.status]} · {formatDateTime(item.reviewed_at)}
          </dd>
        </div>
        {(item.suite === OS_OPS_SUITE || hasOsOpsScores(item.category_scores)) && (
          <div className="col-span-2 border-t border-rule pt-rel-tight sm:col-span-4">
            <dt className="text-ink-3">分系统通过率</dt>
            <dd className="mt-rel-atomic">
              <OsInlineBreakdown scores={item.category_scores} showEmpty={item.suite === OS_OPS_SUITE} />
            </dd>
          </div>
        )}
      </dl>

      {item.note && <p className="mt-3 text-sm text-ink-2">提交备注：{item.note}</p>}
      {item.reject_reason && (
        <p className="mt-2 font-mono text-xs text-red">拒绝原因：{item.reject_reason}</p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        {item.status !== "approved" && item.status !== "withdrawn" && (
          <Button variant="solid" size="sm" disabled={busy} onClick={() => void run(() => approveBenchmark(item.id))}>
            通过并公开
          </Button>
        )}

        {item.status !== "rejected" && item.status !== "withdrawn" && (
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="拒绝原因（可选，≤ 280 字）"
              maxLength={280}
              className="h-8 w-56 text-xs"
            />
            <Button
              variant="danger"
              size="sm"
              disabled={busy}
              onClick={() => void run(() => rejectBenchmark(item.id, reason))}
            >
              拒绝
            </Button>
          </div>
        )}

        <div className="ml-auto flex items-center gap-2">
          <Select
            value={trust}
            onChange={(e) => setTrust(e.target.value as UserTrustLevel)}
            className="h-8 w-44 text-xs"
            aria-label={`设置 @${item.github_login} 的信任等级`}
          >
            {USER_TRUST_LEVELS.map((level) => (
              <option key={level} value={level}>
                {TRUST_LABELS[level]}
              </option>
            ))}
          </Select>
          <Button
            variant="outline"
            size="sm"
            disabled={busy || trust === item.trust_level}
            onClick={() => void run(() => setUserTrustLevel(item.user_id, trust))}
          >
            更新信任等级
          </Button>
        </div>
      </div>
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

  return (
    <div className="space-y-6">
      <PageTitle title="测评审核" note="核实社区提交的 InferYard 实测结果并管理提交者信任等级" />

      <div className="flex flex-wrap gap-2 border-b border-rule-strong pb-3">
        {SUBMISSION_STATUSES.map((tab) => {
          const active = tab === status;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => router.push(asRoute(`/admin/benchmarks?status=${tab}`))}
              className={`cursor-pointer border px-inset-control-compact-x py-inset-control-y font-mono text-xs tracking-[0.08em] transition-colors ${
                active
                  ? "border-ink bg-ink text-paper"
                  : "border-rule text-ink-2 hover:border-ink hover:text-ink"
              }`}
            >
              {SUBMISSION_STATUS_LABEL[tab]} ({counts[tab] ?? 0})
            </button>
          );
        })}
      </div>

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

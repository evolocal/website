"use client";

import { useState } from "react";

import { InlineConfirmButton } from "@/components/ui/inline-confirm-button";
import {
  deleteMyWithdrawnSubmission,
  updateMySubmission,
  withdrawMySubmission,
} from "@/modules/community/client-api";
import {
  SUBMISSION_STATUS_LABEL,
  SUBMISSION_VISIBILITY_LABEL,
  type MyBenchmarkSubmission,
  type SubmissionVisibility,
} from "@/modules/community/contracts";
import { formatLatency, formatResourceSummary } from "@/modules/community/metric-format";

function formatDate(iso: string): string {
  return iso.slice(0, 10);
}

function formatRate(rate: number | null, passed: number | null, total: number | null): string {
  if (rate === null) return "—";
  const pct = `${(rate * 100).toFixed(1)}%`;
  if (passed !== null && total !== null) return `${pct} (${passed}/${total})`;
  return pct;
}

export function SubmissionCard({
  item,
  onUpdated,
  onDeleted,
}: {
  item: MyBenchmarkSubmission;
  onUpdated: (next: MyBenchmarkSubmission) => void;
  onDeleted: () => void;
}) {
  const [visibility, setVisibility] = useState<SubmissionVisibility>(item.visibility);
  const [note, setNote] = useState(item.note);
  const [saving, setSaving] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const dirty = visibility !== item.visibility || note.trim() !== item.note;
  const canWithdraw = item.status === "pending" || item.status === "approved";

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await updateMySubmission(item.id, { visibility, note });
      onUpdated({ ...item, ...updated });
      setFeedback("已保存。");
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  const handleWithdraw = async () => {
    setWithdrawing(true);
    setFeedback(null);
    try {
      await withdrawMySubmission(item.id);
      onUpdated({ ...item, status: "withdrawn" });
      setConfirmWithdraw(false);
      setFeedback(item.status === "approved" ? "已撤回并从公开榜单下线。" : "已撤回。");
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "撤回失败");
    } finally {
      setWithdrawing(false);
    }
  };

  return (
    <article className="border-t border-rule py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-semibold text-ink">{item.artifact_id}</span>
          <span className="border border-rule px-1.5 py-0.5 font-mono text-xs text-ink-2">
            {item.engine} / {item.backend}
          </span>
          <span className="border border-rule px-1.5 py-0.5 font-mono text-xs text-ink-3">
            {item.suite}@{item.bundle_version} · 推理:{item.reasoning_mode}
          </span>
        </div>
        <div className="flex items-center gap-2 font-mono text-xs">
          <span
            className={
              item.status === "approved"
                ? "text-seal"
                : item.status === "rejected"
                  ? "text-red"
                  : item.status === "pending"
                    ? "text-amber"
                    : "text-ink-3"
            }
          >
            {SUBMISSION_STATUS_LABEL[item.status]}
          </span>
          <span className="text-ink-3">{formatDate(item.created_at)}</span>
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-3 border border-rule p-3 font-mono text-xs sm:grid-cols-4">
        <div>
          <dt className="text-ink-3">硬件</dt>
          <dd className="mt-1 text-ink">{item.hardware_label}</dd>
        </div>
        <div>
          <dt className="text-ink-3">速度 ({item.speed_metric})</dt>
          <dd className="mt-1 text-ink">
            {item.speed_tps !== null ? `${item.speed_tps.toFixed(1)} tok/s` : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-ink-3">通过率</dt>
          <dd className="mt-1 text-ink">{formatRate(item.pass_rate, item.passed, item.total)}</dd>
        </div>
        <div>
          <dt className="text-ink-3">展示方式</dt>
          <dd className="mt-1 text-ink">{SUBMISSION_VISIBILITY_LABEL[item.visibility]}</dd>
        </div>
        <div>
          <dt className="text-ink-3">资源占用</dt>
          <dd className="mt-1 text-ink">{formatResourceSummary(item)}</dd>
        </div>
        <div>
          <dt className="text-ink-3">延迟 P50 / P95</dt>
          <dd className="mt-1 text-ink">
            {item.latency_p50_ms != null
              ? `${formatLatency(item.latency_p50_ms)} / ${formatLatency(item.latency_p95_ms)}`
              : "—"}
          </dd>
        </div>
      </dl>

      {item.status === "rejected" && item.reject_reason && (
        <p className="mt-2 border border-red bg-red-tint px-3 py-2 text-xs text-red">
          未通过说明：{item.reject_reason}
        </p>
      )}

      {item.status === "withdrawn" ? (
        <div className="mt-4 w-fit">
          <InlineConfirmButton
            label="删除"
            warning="删除后，这条提交和备注无法恢复。你可以重新上传同一份测评。"
            onConfirm={async () => {
              await deleteMyWithdrawnSubmission(item.id);
              onDeleted();
            }}
          />
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="flex flex-col gap-1">
            <span className="font-mono text-xs text-ink-3">署名偏好</span>
            <select
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as SubmissionVisibility)}
              className="h-10 border border-rule bg-transparent px-3 text-sm text-ink"
            >
              <option value="public">公开署名</option>
              <option value="anonymous">匿名上榜</option>
            </select>
          </label>

          <label className="flex flex-1 flex-col gap-1">
            <span className="font-mono text-xs text-ink-3">环境备注（仅自己与后台可见，≤280 字）</span>
            <input
              type="text"
              maxLength={280}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：室温 24°C、插电性能模式、驱动版本..."
              className="h-10 w-full border border-rule bg-transparent px-3 text-sm text-ink placeholder:text-ink-3"
            />
          </label>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!dirty || saving}
              onClick={() => void handleSave()}
              className="h-10 cursor-pointer border border-ink bg-ink px-4 text-sm text-paper transition-colors hover:bg-transparent hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? "保存中..." : "保存更改"}
            </button>
            {canWithdraw && !confirmWithdraw && (
              <button
                type="button"
                onClick={() => setConfirmWithdraw(true)}
                className="h-10 cursor-pointer border border-red bg-transparent px-3 text-sm text-red transition-colors hover:bg-red hover:text-paper"
              >
                撤回
              </button>
            )}
            {canWithdraw && confirmWithdraw && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={withdrawing}
                  onClick={() => void handleWithdraw()}
                  className="h-10 cursor-pointer border border-red bg-red px-3 text-sm text-paper"
                >
                  {withdrawing ? "撤回中..." : "确认撤回"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmWithdraw(false)}
                  className="h-10 cursor-pointer border border-rule px-3 text-sm text-ink-2"
                >
                  取消
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {feedback && <p className="mt-2 font-mono text-xs text-seal">{feedback}</p>}
    </article>
  );
}

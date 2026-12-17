"use client";

import { useState } from "react";

import { OsInlineBreakdown } from "@/components/site/os-ops-scores";
import { Button } from "@/components/ui/button";
import { formatFullDate } from "@/lib/format";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getCommunityMessages } from "@/lib/i18n/messages/community";
import {
  deleteMyWithdrawnSubmission,
  updateMySubmission,
  withdrawMySubmission,
} from "@/modules/community/client-api";
import {
  getSubmissionStatusLabel,
  getSubmissionVisibilityLabel,
  type MyBenchmarkSubmission,
  type SubmissionVisibility,
} from "@/modules/community/contracts";
import { formatBytes, formatLatency } from "@/modules/community/metric-format";
import { OS_OPS_SUITE, hasOsOpsScores } from "@/modules/community/os-ops";

function formatLocalizedDate(iso: string, locale: Locale): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
  return formatFullDate(parsed, locale);
}

function formatRate(rate: number | null, passed: number | null, total: number | null): string {
  if (rate === null) return "—";
  const pct = `${(rate * 100).toFixed(1)}%`;
  if (passed !== null && total !== null) return `${pct} (${passed}/${total})`;
  return pct;
}

function formatLocalizedResources(
  metrics: { peak_mem_bytes?: number | null; peak_gpu_mem_bytes?: number | null },
  ramLabel: string,
  vramLabel: string,
): string {
  const parts: string[] = [];
  if (metrics.peak_mem_bytes != null) parts.push(`${ramLabel} ${formatBytes(metrics.peak_mem_bytes)}`);
  if (metrics.peak_gpu_mem_bytes != null) {
    parts.push(`${vramLabel} ${formatBytes(metrics.peak_gpu_mem_bytes)}`);
  }
  return parts.join(" · ") || "—";
}

export function SubmissionCard({
  item,
  onUpdated,
  onDeleted,
  locale: explicitLocale,
}: {
  item: MyBenchmarkSubmission;
  onUpdated: (next: MyBenchmarkSubmission) => void;
  onDeleted: () => void;
  locale?: Locale;
}) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getCommunityMessages(locale).submissionCard;

  const [visibility, setVisibility] = useState<SubmissionVisibility>(item.visibility);
  const [note, setNote] = useState(item.note);
  const [saving, setSaving] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const dirty = visibility !== item.visibility || note.trim() !== item.note;
  const canWithdraw = item.status === "pending" || item.status === "approved";

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await updateMySubmission(item.id, { visibility, note }, locale);
      onUpdated({ ...item, ...updated });
      setFeedback(t.saved);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : t.saveFailed);
    } finally {
      setSaving(false);
    }
  };

  const handleWithdraw = async () => {
    setWithdrawing(true);
    setFeedback(null);
    try {
      await withdrawMySubmission(item.id, locale);
      onUpdated({ ...item, status: "withdrawn" });
      setConfirmWithdraw(false);
      setFeedback(item.status === "approved" ? t.withdrawnOffline : t.withdrawn);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : t.withdrawFailed);
    } finally {
      setWithdrawing(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteMyWithdrawnSubmission(item.id, locale);
      setConfirmDelete(false);
      onDeleted();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : t.deleteFallbackError);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <article className="border-t border-rule py-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-semibold text-ink">{item.artifact_id}</span>
          <span className="border border-rule px-inset-micro-x py-inset-micro-y font-mono text-xs text-ink-2">
            {item.engine} / {item.backend}
          </span>
          <span className="border border-rule px-inset-micro-x py-inset-micro-y font-mono text-xs text-ink-3">
            {item.suite}@{item.bundle_version} · {t.reasoningTag(item.reasoning_mode)}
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
            {getSubmissionStatusLabel(item.status, locale)}
          </span>
          <span className="text-ink-3">{formatLocalizedDate(item.created_at, locale)}</span>
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-3 border border-rule p-3 font-mono text-xs sm:grid-cols-4">
        <div>
          <dt className="text-ink-3">{t.hardwareLabel}</dt>
          <dd className="mt-1 text-ink">{item.hardware_label}</dd>
        </div>
        <div>
          <dt className="text-ink-3">{t.speedLabel(item.speed_metric)}</dt>
          <dd className="mt-1 text-ink">
            {item.speed_tps !== null ? `${item.speed_tps.toFixed(1)} tok/s` : "—"}
          </dd>
        </div>
        <div>
          <dt className="text-ink-3">{t.passRateLabel}</dt>
          <dd className="mt-1 text-ink">{formatRate(item.pass_rate, item.passed, item.total)}</dd>
        </div>
        <div>
          <dt className="text-ink-3">{t.visibilityLabel}</dt>
          <dd className="mt-1 text-ink">{getSubmissionVisibilityLabel(item.visibility, locale)}</dd>
        </div>
        <div>
          <dt className="text-ink-3">{t.resourcesLabel}</dt>
          <dd className="mt-1 text-ink">
            {formatLocalizedResources(item, t.ramLabel, t.vramLabel)}
          </dd>
        </div>
        <div>
          <dt className="text-ink-3">{t.latencyLabel}</dt>
          <dd className="mt-1 text-ink">
            {item.latency_p50_ms != null
              ? `${formatLatency(item.latency_p50_ms)} / ${formatLatency(item.latency_p95_ms)}`
              : "—"}
          </dd>
        </div>
        {(item.suite === OS_OPS_SUITE || hasOsOpsScores(item.category_scores)) && (
          <div className="col-span-2">
            <dt className="text-ink-3">{t.osBreakdownLabel}</dt>
            <dd className="mt-1">
              <OsInlineBreakdown scores={item.category_scores} showEmpty={item.suite === OS_OPS_SUITE} />
            </dd>
          </div>
        )}
      </dl>

      {item.status === "rejected" && item.reject_reason && (
        <p className="mt-2 border border-red bg-red-tint px-3 py-2 text-xs text-red">
          {t.rejectReason(item.reject_reason)}
        </p>
      )}

      {item.status === "withdrawn" ? (
        <div className="mt-4 w-fit">
          {!confirmDelete ? (
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                setDeleteError(null);
                setConfirmDelete(true);
              }}
            >
              {t.deleteButton}
            </Button>
          ) : (
            <div className="space-y-rel-group border border-red/40 bg-red-tint p-inset-nested-sm">
              <p className="text-xs leading-relaxed text-red">{t.deleteWarning}</p>
              {deleteError && (
                <p role="alert" className="border border-red/40 bg-paper px-inset-nested-sm py-inset-control-compact-y text-xs text-red">
                  {t.deleteActionFailed(deleteError)}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="danger"
                  size="sm"
                  disabled={deleting}
                  onClick={() => void handleDelete()}
                >
                  {deleting ? t.deleting : t.confirmDelete}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={deleting}
                  onClick={() => {
                    setDeleteError(null);
                    setConfirmDelete(false);
                  }}
                >
                  {t.cancel}
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="flex flex-col gap-1">
            <span className="font-mono text-xs text-ink-3">{t.visibilityPreference}</span>
            <select
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as SubmissionVisibility)}
              className="h-10 border border-rule bg-transparent px-3 text-sm text-ink"
            >
              <option value="public">{getSubmissionVisibilityLabel("public", locale)}</option>
              <option value="anonymous">{getSubmissionVisibilityLabel("anonymous", locale)}</option>
            </select>
          </label>

          <label className="flex flex-1 flex-col gap-1">
            <span className="font-mono text-xs text-ink-3">{t.noteLabel}</span>
            <input
              type="text"
              maxLength={280}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t.notePlaceholder}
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
              {saving ? t.saving : t.saveChanges}
            </button>
            {canWithdraw && !confirmWithdraw && (
              <button
                type="button"
                onClick={() => setConfirmWithdraw(true)}
                className="h-10 cursor-pointer border border-red bg-transparent px-3 text-sm text-red transition-colors hover:bg-red hover:text-paper"
              >
                {t.withdraw}
              </button>
            )}
            {canWithdraw && confirmWithdraw && (
              <div className="flex items-center gap-rel-tight">
                <button
                  type="button"
                  disabled={withdrawing}
                  onClick={() => void handleWithdraw()}
                  className="h-10 cursor-pointer border border-red bg-red px-3 text-sm text-paper"
                >
                  {withdrawing ? t.withdrawing : t.confirmWithdraw}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmWithdraw(false)}
                  className="h-10 cursor-pointer border border-rule px-3 text-sm text-ink-2"
                >
                  {t.cancel}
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

"use client";

import { Pencil } from "lucide-react";
import { useState } from "react";

import { AgentInlineSummary } from "@/components/site/agent-interaction-cells";
import { EngineInline } from "@/components/site/benchmarks-engine-logo";
import { OsInlineBreakdown } from "@/components/site/os-ops-scores";
import { ActionMenu } from "@/components/ui/action-menu";
import { Button } from "@/components/ui/button";
import { FactGrid, FactItem } from "@/components/ui/fact-grid";
import { Field, Input } from "@/components/ui/forms";
import { InlineConfirmButton } from "@/components/ui/inline-confirm-button";
import { MetricBar } from "@/components/ui/metric-bar";
import { StatusSelect } from "@/components/ui/status-select";
import { Tag, type TagTone } from "@/components/ui/tag";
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
  type SubmissionStatus,
  type SubmissionVisibility,
} from "@/modules/community/contracts";
import { formatBytes, formatLatency } from "@/modules/community/metric-format";
import { AGENT_INTERACTION_SUITE } from "@/modules/community/agent-interaction";
import { resolveSubmissionDisplayTitle } from "@/modules/community/benchmark-rows";
import type { CatalogArtifactMeta } from "@/modules/community/official-catalog";
import { OS_OPS_SUITE, hasOsOpsScores } from "@/modules/community/os-ops";

function formatLocalizedDate(iso: string, locale: Locale): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
  return formatFullDate(parsed, locale);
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

function submissionStatusTone(status: SubmissionStatus): TagTone {
  switch (status) {
    case "approved":
      return "seal";
    case "rejected":
      return "red";
    case "pending":
      return "amber";
    case "withdrawn":
      return "neutral";
  }
}

export function SubmissionCard({
  item,
  meta,
  onUpdated,
  onDeleted,
  locale: explicitLocale,
}: {
  item: MyBenchmarkSubmission;
  meta?: CatalogArtifactMeta;
  onUpdated: (next: MyBenchmarkSubmission) => void;
  onDeleted: () => void;
  locale?: Locale;
}) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getCommunityMessages(locale).submissionCard;

  const [visibility, setVisibility] = useState<SubmissionVisibility>(item.visibility);
  const [note, setNote] = useState(item.note);
  const [editingNote, setEditingNote] = useState(false);
  const [savingVisibility, setSavingVisibility] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "seal" | "red"; message: string } | null>(null);

  const mutating = savingVisibility || savingNote || withdrawing;
  const noteDirty = note.trim() !== item.note;
  const canEdit = item.status === "pending" || item.status === "approved";
  const canWithdraw = canEdit;
  const display = resolveSubmissionDisplayTitle(item, meta);
  const editNoteLabel =
    locale === "zh" ? (item.note ? "编辑备注" : "添加备注") : item.note ? "Edit note" : "Add note";
  const shortNotePrefix = t.noteLabel.split(/[（(]/)[0]?.trim() || t.noteLabel;

  const handleVisibilityChange = async (nextVisibility: SubmissionVisibility) => {
    if (mutating || !canEdit) return;
    const previous = visibility;
    setVisibility(nextVisibility);
    setSavingVisibility(true);
    setFeedback(null);
    try {
      const updated = await updateMySubmission(
        item.id,
        { visibility: nextVisibility, note: item.note },
        locale,
      );
      onUpdated({ ...item, ...updated });
      setVisibility(updated.visibility ?? nextVisibility);
      setFeedback({ tone: "seal", message: t.saved });
    } catch (err) {
      setVisibility(previous);
      setFeedback({
        tone: "red",
        message: err instanceof Error ? err.message : t.saveFailed,
      });
    } finally {
      setSavingVisibility(false);
    }
  };

  const handleSaveNote = async () => {
    if (mutating || !canEdit) return;
    setSavingNote(true);
    setFeedback(null);
    try {
      const updated = await updateMySubmission(item.id, { visibility, note }, locale);
      onUpdated({ ...item, ...updated });
      setNote(updated.note ?? note.trim());
      setEditingNote(false);
      setFeedback({ tone: "seal", message: t.saved });
    } catch (err) {
      setFeedback({
        tone: "red",
        message: err instanceof Error ? err.message : t.saveFailed,
      });
    } finally {
      setSavingNote(false);
    }
  };

  const handleWithdraw = async () => {
    if (mutating) return;
    setWithdrawing(true);
    setFeedback(null);
    try {
      await withdrawMySubmission(item.id, locale);
      onUpdated({ ...item, status: "withdrawn" });
      setEditingNote(false);
      setFeedback({
        tone: "seal",
        message: item.status === "approved" ? t.withdrawnOffline : t.withdrawn,
      });
    } catch (err) {
      setFeedback({
        tone: "red",
        message: err instanceof Error ? err.message : t.withdrawFailed,
      });
    } finally {
      setWithdrawing(false);
    }
  };

  const handleDelete = async () => {
    await deleteMyWithdrawnSubmission(item.id, locale);
    onDeleted();
  };

  return (
    <article className="border-t border-rule py-rel-block first:border-t-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-rel-cluster gap-y-rel-atomic">
        <div className="min-w-0">
          <h3
            className="flex flex-wrap items-center gap-2 text-sm leading-6 font-semibold break-words text-ink"
            title={display.secondaryArtifactId ?? undefined}
          >
            <span className={display.secondaryArtifactId ? undefined : "font-mono"}>
              {display.title}
            </span>
            {display.quantization && (
              <span className="inline-flex h-5 shrink-0 items-center border border-rule bg-surface-subtle px-2 py-0 font-mono text-[11px] leading-4 font-normal text-ink-2">
                <span className="optical-trim">{display.quantization}</span>
              </span>
            )}
          </h3>
          <div className="mt-rel-atomic flex flex-wrap items-center gap-1 font-mono text-xs leading-5 text-ink-3">
            <EngineInline engine={item.engine} tone="ink-2" />
            <span>
              / {item.backend} · {item.suite}@{item.bundle_version} ·{" "}
              {t.reasoningTag(item.reasoning_mode)}
            </span>
          </div>
        </div>
        <Tag tone={submissionStatusTone(item.status)} className="shrink-0">
          {getSubmissionStatusLabel(item.status, locale)}
        </Tag>
      </div>

      <FactGrid columns={3} surface="subtle" density="compact" className="mt-rel-group">
        <FactItem label={t.hardwareLabel} value={item.hardware_label} mono />
        <FactItem
          label={t.speedLabel(item.speed_metric)}
          value={item.speed_tps !== null ? `${item.speed_tps.toFixed(1)} tok/s` : "—"}
          mono
        />
        <FactItem
          label={t.passRateLabel}
          value={
            <MetricBar
              rate={item.pass_rate}
              passed={item.passed}
              total={item.total}
              size="sm"
              ariaLabel={t.passRateLabel}
            />
          }
        />
        <FactItem
          label={t.resourcesLabel}
          value={formatLocalizedResources(item, t.ramLabel, t.vramLabel)}
          mono
        />
        <FactItem
          label={t.latencyLabel}
          value={
            item.latency_p50_ms != null
              ? `${formatLatency(item.latency_p50_ms)} / ${formatLatency(item.latency_p95_ms)}`
              : "—"
          }
          mono
        />
        {(item.suite === OS_OPS_SUITE || hasOsOpsScores(item.category_scores)) && (
          <FactItem
            label={t.osBreakdownLabel}
            fullWidth
            value={
              <OsInlineBreakdown
                scores={item.category_scores}
                showEmpty={item.suite === OS_OPS_SUITE}
              />
            }
          />
        )}
        {(item.suite === AGENT_INTERACTION_SUITE || Boolean(item.agent_metrics)) && (
          <FactItem
            label={t.agentSummaryLabel}
            fullWidth
            value={
              <AgentInlineSummary
                agentId={item.agent_id}
                metrics={item.agent_metrics}
                locale={locale}
              />
            }
          />
        )}
      </FactGrid>

      {!editingNote && item.note && (
        <p className="mt-rel-group text-xs leading-5 text-ink-2">
          <span className="font-mono text-ink-3">{shortNotePrefix}: </span>
          {item.note}
        </p>
      )}

      {item.status === "rejected" && item.reject_reason && (
        <p className="mt-rel-group border-s-2 border-red bg-red-tint px-inset-nested-sm py-inset-control-y text-xs leading-5 text-red">
          {t.rejectReason(item.reject_reason)}
        </p>
      )}

      <div className="mt-rel-cluster flex flex-wrap items-center justify-between gap-rel-group">
        <div className="flex flex-wrap items-baseline gap-x-rel-group gap-y-rel-atomic font-mono text-xs leading-5">
          <time dateTime={item.created_at} className="text-ink-3 tabular-nums">
            {formatLocalizedDate(item.created_at, locale)}
          </time>
          {feedback && (
            <span
              role={feedback.tone === "red" ? "alert" : "status"}
              className={feedback.tone === "red" ? "text-red" : "text-seal"}
            >
              {feedback.message}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-rel-tight">
          {item.status === "withdrawn" ? (
            <InlineConfirmButton
              label={t.deleteButton}
              confirmLabel={t.confirmDelete}
              warning={t.deleteWarning}
              onConfirm={handleDelete}
            />
          ) : item.status === "rejected" ? (
            <span
              data-submission-locked="rejected"
              className="font-mono text-xs leading-5 text-ink-3"
            >
              {t.rejectedReadOnly}
            </span>
          ) : (
            <>
              <StatusSelect<SubmissionVisibility>
                value={visibility}
                pending={savingVisibility}
                disabled={mutating}
                controlSize="sm"
                aria-label={t.visibilityPreference}
                options={[
                  {
                    value: "public",
                    label: getSubmissionVisibilityLabel("public", locale),
                    tone: "seal",
                  },
                  {
                    value: "anonymous",
                    label: getSubmissionVisibilityLabel("anonymous", locale),
                    tone: "muted",
                  },
                ]}
                onChange={async (nextVisibility) => { await handleVisibilityChange(nextVisibility); }}
              />

              <Button
                variant="ghost"
                size="sm"
                disabled={mutating}
                aria-expanded={editingNote}
                onClick={() => {
                  setFeedback(null);
                  setEditingNote((open) => {
                    if (open) setNote(item.note);
                    return !open;
                  });
                }}
              >
                <Pencil size={14} strokeWidth={1.5} aria-hidden="true" />
                {editNoteLabel}
              </Button>

              {canWithdraw && (
                <ActionMenu
                  disabled={mutating}
                  items={[
                    {
                      id: "withdraw",
                      label: withdrawing ? t.withdrawing : t.withdraw,
                      confirmLabel: t.confirmWithdraw,
                      tone: "danger",
                      disabled: mutating,
                      onClick: handleWithdraw,
                    },
                  ]}
                />
              )}
            </>
          )}
        </div>
      </div>

      {editingNote && canEdit && (
        <div className="mt-rel-group bg-surface-subtle p-inset-nested-sm">
          <Field htmlFor={`submission-note-${item.id}`} label={t.noteLabel}>
            <Input
              id={`submission-note-${item.id}`}
              controlSize="sm"
              type="text"
              maxLength={280}
              value={note}
              disabled={mutating}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t.notePlaceholder}
            />
          </Field>
          <div className="mt-rel-group flex flex-wrap items-center gap-rel-tight">
            <Button
              variant="solid"
              size="sm"
              disabled={!noteDirty || mutating}
              onClick={async () => { await handleSaveNote(); }}
            >
              {savingNote ? t.saving : t.saveChanges}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={mutating}
              onClick={() => {
                setNote(item.note);
                setEditingNote(false);
              }}
            >
              {t.cancel}
            </Button>
          </div>
        </div>
      )}
    </article>
  );
}

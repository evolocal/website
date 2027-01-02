"use client";

import { AgentInlineSummary } from "@/components/site/agent-interaction-cells";
import { EngineInline } from "@/components/site/benchmarks-engine-logo";
import { OsInlineBreakdown } from "@/components/site/os-ops-scores";
import { FactGrid } from "@/components/ui/fact-grid";
import { MetricBar } from "@/components/ui/metric-bar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { formatFullDate } from "@/lib/format";
import type { Locale } from "@/lib/i18n/config";
import { getCommunityMessages } from "@/lib/i18n/messages/community";
import { cn } from "@/lib/utils";
import { AGENT_INTERACTION_SUITE } from "@/modules/community/agent-interaction";
import { resolveSubmissionDisplayTitle } from "@/modules/community/benchmark-rows";
import type { PublicBenchmarkSubmission } from "@/modules/community/contracts";
import { formatBytes, formatLatency } from "@/modules/community/metric-format";
import type { CatalogArtifactMeta } from "@/modules/community/official-catalog";
import { OS_OPS_SUITE } from "@/modules/community/os-ops";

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

interface UserSpaceSubmissionsProps {
  submissions: readonly PublicBenchmarkSubmission[];
  artifactMeta?: Readonly<Record<string, CatalogArtifactMeta>>;
  busy?: boolean;
  locale: Locale;
}

export function UserSpaceSubmissions({
  submissions,
  artifactMeta = {},
  busy = false,
  locale,
}: UserSpaceSubmissionsProps) {
  const t = getCommunityMessages(locale).userSpace;

  return (
    <div
      aria-busy={busy || undefined}
      className={cn("transition-opacity", busy && "pointer-events-none opacity-60")}
    >
      <ScrollArea axis="x" stickyHorizontal className="hidden md:block">
        <table className="w-full border-collapse text-start text-sm">
          <thead>
            <tr className="border-b border-rule-strong font-mono text-xs text-ink-3">
              <th className="py-inset-row-y pe-4 text-start font-normal">{t.columns.artifact}</th>
              <th className="py-inset-row-y pe-4 text-start font-normal">{t.columns.hardware}</th>
              <th className="py-inset-row-y pe-4 text-start font-normal">{t.columns.engineBackend}</th>
              <th className="py-inset-row-y pe-4 text-start font-normal">{t.columns.suiteReasoning}</th>
              <th className="whitespace-nowrap py-inset-row-y pe-4 text-end font-normal">{t.columns.speed}</th>
              <th className="whitespace-nowrap py-inset-row-y pe-4 text-end font-normal">{t.columns.passRate}</th>
              <th className="whitespace-nowrap py-inset-row-y pe-4 text-end font-normal">{t.columns.resources}</th>
              <th className="whitespace-nowrap py-inset-row-y pe-4 text-end font-normal">{t.columns.latencyP50}</th>
              <th className="whitespace-nowrap py-inset-row-y text-end font-normal">{t.columns.verifiedDate}</th>
            </tr>
          </thead>
          <tbody>
            {submissions.map((row) => {
              const display = resolveSubmissionDisplayTitle(row, artifactMeta[row.artifact_id]);
              return (
                <tr
                  key={row.id}
                  className="border-b border-rule transition-colors duration-150 hover:bg-surface-hover"
                >
                  <td
                    className="py-inset-row-y pe-4 align-top text-ink"
                    title={display.secondaryArtifactId ?? undefined}
                  >
                    <div className={display.secondaryArtifactId ? "text-sm leading-5" : "font-mono text-xs leading-5"}>
                      {display.title}
                    </div>
                    {display.quantization && (
                      <div className="mt-1 font-mono text-[11px] leading-4 text-ink-3">
                        {display.quantization}
                      </div>
                    )}
                  </td>
                  <td className="py-inset-row-y pe-4 align-top text-ink-2">{row.hardware_label}</td>
                  <td className="py-inset-row-y pe-4 align-top font-mono text-xs text-ink-2">
                    <span className="inline-flex items-center gap-1">
                      <EngineInline engine={row.engine} tone="ink-2" />
                      <span>/ {row.backend}</span>
                    </span>
                  </td>
                  <td className="py-inset-row-y pe-4 align-top font-mono text-xs text-ink-3">
                    <div>
                      {row.suite}@{row.bundle_version} ({row.reasoning_mode})
                    </div>
                    {(row.suite === AGENT_INTERACTION_SUITE || Boolean(row.agent_metrics)) && (
                      <AgentInlineSummary
                        agentId={row.agent_id}
                        metrics={row.agent_metrics}
                        locale={locale}
                        className="mt-rel-atomic"
                      />
                    )}
                  </td>
                  <td className="whitespace-nowrap py-inset-row-y pe-4 text-end align-top font-mono text-xs tabular-nums text-ink">
                    {row.speed_tps !== null ? `${row.speed_tps.toFixed(1)} tok/s` : "—"}
                  </td>
                  <td className="py-inset-row-y pe-4 text-end align-top">
                    <MetricBar rate={row.pass_rate} passed={row.passed} total={row.total} align="end" size="sm" />
                    <OsInlineBreakdown
                      scores={row.category_scores}
                      layout="stacked"
                      showEmpty={row.suite === OS_OPS_SUITE}
                      className="ms-auto mt-rel-atomic w-24"
                    />
                  </td>
                  <td className="whitespace-nowrap py-inset-row-y pe-4 text-end align-top font-mono text-xs tabular-nums text-ink-2">
                    {formatLocalizedResources(row, t.ramLabel, t.vramLabel)}
                  </td>
                  <td className="whitespace-nowrap py-inset-row-y pe-4 text-end align-top font-mono text-xs tabular-nums text-ink-2">
                    {formatLatency(row.latency_p50_ms)}
                  </td>
                  <td className="whitespace-nowrap py-inset-row-y text-end align-top font-mono text-xs tabular-nums text-ink-3">
                    {formatLocalizedDate(row.verified_at || row.created_at, locale)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollArea>

      <ul className="divide-y divide-rule border-b border-rule md:hidden">
        {submissions.map((row) => {
          const display = resolveSubmissionDisplayTitle(row, artifactMeta[row.artifact_id]);
          return (
            <li key={row.id} className="py-inset-nested">
              <div className="flex items-start justify-between gap-rel-group">
                <div className="min-w-0 flex-1">
                  <div
                    className={cn(
                      "break-words text-sm leading-5 text-ink",
                      !display.secondaryArtifactId && "break-all font-mono",
                    )}
                    title={display.secondaryArtifactId ?? undefined}
                  >
                    {display.title}
                    {display.quantization && (
                      <span className="ms-2 font-mono text-[11px] text-ink-3">
                        {display.quantization}
                      </span>
                    )}
                  </div>
                  <p className="mt-rel-atomic text-xs text-ink-2">{row.hardware_label}</p>
                  <div className="mt-rel-atomic flex flex-wrap items-center gap-1 font-mono text-[11px] text-ink-3">
                    <EngineInline engine={row.engine} tone="ink-2" />
                    <span>
                      / {row.backend} · {row.suite}@{row.bundle_version} ({row.reasoning_mode})
                    </span>
                  </div>
                </div>
                <div className="shrink-0 text-end">
                  <MetricBar
                    rate={row.pass_rate}
                    passed={row.passed}
                    total={row.total}
                    align="end"
                    size="sm"
                  />
                </div>
              </div>

              <FactGrid
                columns={2}
                density="compact"
                className="mt-rel-group"
                items={[
                  {
                    key: "speed",
                    label: t.columns.speed,
                    value: row.speed_tps !== null ? `${row.speed_tps.toFixed(1)} tok/s` : "—",
                    mono: true,
                  },
                  {
                    key: "resources",
                    label: t.columns.resources,
                    value: formatLocalizedResources(row, t.ramLabel, t.vramLabel),
                    mono: true,
                  },
                  {
                    key: "latency",
                    label: t.columns.latencyP50,
                    value: formatLatency(row.latency_p50_ms),
                    mono: true,
                  },
                  {
                    key: "verified",
                    label: t.columns.verifiedDate,
                    value: formatLocalizedDate(row.verified_at || row.created_at, locale),
                    mono: true,
                    tone: "muted",
                  },
                ]}
              />

              <OsInlineBreakdown
                scores={row.category_scores}
                showEmpty={row.suite === OS_OPS_SUITE}
                className="mt-rel-tight"
              />
              {(row.suite === AGENT_INTERACTION_SUITE || Boolean(row.agent_metrics)) && (
                <AgentInlineSummary
                  agentId={row.agent_id}
                  metrics={row.agent_metrics}
                  locale={locale}
                  className="mt-rel-tight"
                />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

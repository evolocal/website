import type { ReactNode } from "react";

import { MetricBar } from "@/components/ui/metric-bar";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksAgentInteractionMessages } from "@/lib/i18n/messages/benchmarks-agent-interaction";
import { cn } from "@/lib/utils";
import {
  computeDecodeDecay,
  formatAgentName,
  formatContextDepthRange,
  formatContextTier,
  isBridgeProtocol,
  type AgentMetricsRecord,
  type AgentProtocolMode,
} from "@/modules/community/agent-interaction";
import type { BenchmarkRow } from "@/modules/community/benchmark-rows";
import { formatLatency } from "@/modules/community/metric-format";

const DASH = <span className="font-mono text-xs text-ink-3">—</span>;

export const AGENT_LOGO_SRC: Readonly<Record<string, string>> = {
  dima: "/images/agents/dima.svg",
  codex: "/images/agents/codex.svg",
  pi: "/images/agents/pi.svg",
  dsh: "/images/agents/dsh.svg",
};

export function resolveAgentLogoSrc(agentId: string | null | undefined): string | null {
  if (!agentId) return null;
  const key = agentId.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(AGENT_LOGO_SRC, key)
    ? (AGENT_LOGO_SRC[key] ?? null)
    : null;
}

export function AgentLogo({
  agentId,
  className = "h-3.5 w-3.5",
}: {
  agentId: string | null | undefined;
  className?: string;
}) {
  const src = resolveAgentLogoSrc(agentId);
  if (!src) return null;
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      width={14}
      height={14}
      decoding="async"
      className={cn("shrink-0 object-contain select-none", className)}
    />
  );
}

function formatPercent(rate: number | null | undefined): string {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return "—";
  return `${(rate * 100).toFixed(1)}%`;
}

function formatSeconds(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "—";
  return seconds >= 100 ? `${seconds.toFixed(0)}s` : `${seconds.toFixed(1)}s`;
}

function formatDecayPct(pct: number): string {
  const rounded = Math.round(pct * 10) / 10;
  return rounded > 0 ? `+${rounded.toFixed(1)}%` : `${rounded.toFixed(1)}%`;
}

interface AgentIdentityBadgesLayout {
  locale?: Locale;
  className?: string;
}

interface AgentIdentityBadgesProps extends AgentIdentityBadgesLayout {
  agentId: string | null | undefined;
  protocolMode?: AgentProtocolMode | null;
}

export function AgentIdentityBadges({
  agentId,
  protocolMode,
  locale = DEFAULT_LOCALE,
  className,
}: AgentIdentityBadgesProps) {
  const label = agentId ? formatAgentName(agentId) : "";
  if (!label) return null;
  const t = getBenchmarksAgentInteractionMessages(locale).cells;
  const bridge = isBridgeProtocol(protocolMode);
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-rel-atomic", className)}>
      <span className="inline-flex h-5 items-center gap-rel-atomic border border-rule-strong bg-surface-subtle px-inset-micro-x py-0 font-mono text-[11px] leading-4 text-ink">
        <AgentLogo agentId={agentId} className="h-3 w-3" />
        <span className="optical-trim">{label}</span>
      </span>
      {bridge && (
        <span
          title={t.bridgeTitle}
          className="inline-flex h-5 items-center border border-amber px-inset-micro-x py-0 font-mono text-[11px] leading-4 text-amber"
        >
          <span className="optical-trim">{t.bridgeBadge}</span>
        </span>
      )}
    </span>
  );
}

export function isPartialTaskPass(row: Pick<BenchmarkRow, "passed" | "passRate" | "agentMetrics">): boolean {
  const m = row.agentMetrics;
  if (!m || m.completion_status !== "task_failed") return false;
  return (row.passed !== null && row.passed > 0) || (row.passRate !== null && Number.isFinite(row.passRate) && row.passRate > 0);
}

export function shouldShowFailureStatus(row: Pick<BenchmarkRow, "passed" | "passRate" | "agentMetrics">): boolean {
  const m = row.agentMetrics;
  return Boolean(m && m.completion_status !== "completed" && !isPartialTaskPass(row));
}

export function AgentTaskStabilityCell({
  row,
  align = "end",
  locale = DEFAULT_LOCALE,
}: {
  row: BenchmarkRow;
  align?: "start" | "end";
  locale?: Locale;
}) {
  const m = row.agentMetrics;
  const t = getBenchmarksAgentInteractionMessages(locale);
  const statusFailed = shouldShowFailureStatus(row);
  return (
    <div className={cn("w-28", align === "end" && "ms-auto")}>
      <MetricBar
        rate={row.passRate}
        passed={row.passed}
        total={row.total}
        align={align}
        size="md"
        className="w-full"
      />
      <div
        className={cn(
          "mt-rel-atomic flex flex-wrap items-center gap-x-rel-tight gap-y-rel-atomic font-mono text-[11px] tabular-nums text-ink-3",
          align === "end" && "justify-end",
        )}
      >
        <span className="whitespace-nowrap">
          {t.cells.toolPrefix}{" "}
          <span className={m?.valid_tool_call_rate !== null && m ? "text-ink-2" : "text-ink-3"}>
            {formatPercent(m?.valid_tool_call_rate)}
          </span>
        </span>
        {m && m.protocol_errors > 0 && (
          <span className="whitespace-nowrap text-amber">
            {t.cells.protocolErrors(m.protocol_errors)}
          </span>
        )}
      </div>
      {m && statusFailed && (
        <div
          className={cn(
            "mt-rel-atomic font-mono text-[11px] text-red",
            align === "end" && "text-end",
          )}
        >
          {t.completionStatuses[m.completion_status]}
        </div>
      )}
    </div>
  );
}

export function AgentContextDepthCell({
  row,
  align = "end",
  locale = DEFAULT_LOCALE,
}: {
  row: BenchmarkRow;
  align?: "start" | "end";
  locale?: Locale;
}) {
  const m = row.agentMetrics;
  if (!m) return DASH;
  const t = getBenchmarksAgentInteractionMessages(locale).cells;
  const range = formatContextDepthRange(m);
  const tier = formatContextTier(m.context_tier);
  return (
    <div className={cn("font-mono tabular-nums", align === "end" && "text-end")}>
      <div className="whitespace-nowrap text-sm text-ink">{range ?? "—"}</div>
      <div
        className={cn(
          "mt-rel-atomic flex flex-wrap items-center gap-rel-atomic text-[11px] leading-4 text-ink-3",
          align === "end" && "justify-end",
        )}
      >
        {tier && (
          <span className="inline-flex h-5 shrink-0 items-center border border-rule-strong px-inset-micro-tight-x py-0 font-mono text-[11px] leading-4 whitespace-nowrap text-ink-2">
            <span className="optical-trim">{tier}</span>
          </span>
        )}
        <span
          title={m.sweet_spot_reached ? t.sweetSpotReachedTitle : t.sweetSpotMissedTitle}
          className={cn("whitespace-nowrap", m.sweet_spot_reached ? "text-seal" : "text-ink-3")}
        >
          {m.sweet_spot_reached ? t.sweetSpotReached : t.sweetSpotMissed}
        </span>
        {m.compaction_count > 0 && (
          <span className="inline-flex h-5 shrink-0 items-center border border-rule px-inset-micro-tight-x py-0 leading-4 whitespace-nowrap text-ink-3">
            <span className="optical-trim">{t.compactions(m.compaction_count)}</span>
          </span>
        )}
      </div>
    </div>
  );
}

export function AgentColdPrefillCell({
  row,
  align = "end",
  locale = DEFAULT_LOCALE,
}: {
  row: BenchmarkRow;
  align?: "start" | "end";
  locale?: Locale;
}) {
  const m = row.agentMetrics;
  if (!m || (m.cold_prefill_tps === null && m.cold_ttft_s === null)) return DASH;
  const t = getBenchmarksAgentInteractionMessages(locale);
  return (
    <div className={cn("font-mono tabular-nums", align === "end" && "text-end")}>
      <div className="text-sm text-ink">
        {m.cold_prefill_tps !== null ? (
          <>
            {m.cold_prefill_tps.toFixed(0)}
            <span className="ms-1 text-[11px] text-ink-3">tok/s</span>
          </>
        ) : (
          <span className="text-xs text-ink-3">—</span>
        )}
      </div>
      <div className="mt-rel-atomic text-[11px] text-ink-3">
        {t.cells.ttftPrefix} {formatSeconds(m.cold_ttft_s)}
      </div>
    </div>
  );
}

export function AgentWarmFeelCell({
  row,
  align = "end",
  locale = DEFAULT_LOCALE,
}: {
  row: BenchmarkRow;
  align?: "start" | "end";
  locale?: Locale;
}) {
  const m = row.agentMetrics;
  if (!m || (m.warm_ttft_p50_ms === null && m.cache_hit_rate === null)) return DASH;
  const t = getBenchmarksAgentInteractionMessages(locale).cells;
  return (
    <div className={cn("font-mono tabular-nums", align === "end" && "text-end")}>
      <div className="text-sm text-ink">
        {m.warm_ttft_p50_ms !== null ? formatLatency(m.warm_ttft_p50_ms) : "—"}
      </div>
      <div className="mt-rel-atomic text-[11px] text-ink-3">
        {t.cachePrefix}{" "}
        <span className={m.cache_hit_rate !== null ? "text-ink-2" : "text-ink-3"}>
          {formatPercent(m.cache_hit_rate)}
        </span>
      </div>
    </div>
  );
}

export function AgentLongCtxDecodeCell({
  row,
  align = "end",
  locale = DEFAULT_LOCALE,
}: {
  row: BenchmarkRow;
  align?: "start" | "end";
  locale?: Locale;
}) {
  const m = row.agentMetrics;
  const decodeTps = m?.decode_tps_median ?? row.decodeTps ?? row.speed;
  const decay = m ? computeDecodeDecay(m.decode_curve) : null;
  if (decodeTps === null && !decay) return DASH;
  const t = getBenchmarksAgentInteractionMessages(locale).cells;
  return (
    <div className={cn("font-mono tabular-nums", align === "end" && "text-end")}>
      <div className="text-sm text-ink">
        {decodeTps !== null ? (
          <>
            {decodeTps.toFixed(1)}
            <span className="ms-1 text-[11px] text-ink-3">tok/s</span>
          </>
        ) : (
          <span className="text-xs text-ink-3">—</span>
        )}
      </div>
      {decay && (
        <div
          className={cn(
            "mt-rel-atomic text-[11px]",
            decay.pct <= -20 ? "text-amber" : "text-ink-3",
          )}
        >
          {t.decayVs(formatDecayPct(decay.pct), decay.firstBucket.toUpperCase())}
        </div>
      )}
    </div>
  );
}

interface AgentInlineSummaryLayout {
  locale?: Locale;
  className?: string;
}

interface AgentInlineSummaryProps extends AgentInlineSummaryLayout {
  agentId?: string | null;
  metrics: AgentMetricsRecord | null | undefined;
}

export function AgentInlineSummary({
  agentId,
  metrics,
  locale = DEFAULT_LOCALE,
  className,
}: AgentInlineSummaryProps) {
  const rawAgentId = agentId ?? metrics?.agent_id ?? null;
  const effectiveAgentId = rawAgentId?.trim() || null;
  if (!effectiveAgentId && !metrics) return null;
  const t = getBenchmarksAgentInteractionMessages(locale).cells;
  const tier = metrics ? formatContextTier(metrics.context_tier) : null;
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-rel-group gap-y-rel-atomic font-mono text-[11px] tabular-nums text-ink-3",
        className,
      )}
    >
      {effectiveAgentId && (
        <AgentIdentityBadges
          agentId={effectiveAgentId}
          protocolMode={metrics?.protocol_mode}
          locale={locale}
        />
      )}
      {tier && <span className="text-ink-2">{tier}</span>}
      {metrics && (
        <>
          <span>
            Prefill{" "}
            <span className={metrics.cold_prefill_tps !== null ? "text-ink-2" : "text-ink-3"}>
              {metrics.cold_prefill_tps !== null ? `${metrics.cold_prefill_tps.toFixed(0)} tok/s` : "—"}
            </span>
          </span>
          <span>
            Warm{" "}
            <span className={metrics.warm_ttft_p50_ms !== null ? "text-ink-2" : "text-ink-3"}>
              {metrics.warm_ttft_p50_ms !== null ? formatLatency(metrics.warm_ttft_p50_ms) : "—"}
            </span>
          </span>
          <span>
            {t.cachePrefix}{" "}
            <span className={metrics.cache_hit_rate !== null ? "text-ink-2" : "text-ink-3"}>
              {formatPercent(metrics.cache_hit_rate)}
            </span>
          </span>
          <span>
            {t.toolPrefix}{" "}
            <span className={metrics.valid_tool_call_rate !== null ? "text-ink-2" : "text-ink-3"}>
              {formatPercent(metrics.valid_tool_call_rate)}
            </span>
          </span>
        </>
      )}
    </div>
  );
}

function AgentMobileToolStability({
  row,
  locale = DEFAULT_LOCALE,
}: {
  row: BenchmarkRow;
  locale?: Locale;
}) {
  const m = row.agentMetrics;
  if (!m) return DASH;
  const t = getBenchmarksAgentInteractionMessages(locale);
  const statusFailed = shouldShowFailureStatus(row);
  return (
    <div className="font-mono tabular-nums">
      <div className="text-sm text-ink">{formatPercent(m.valid_tool_call_rate)}</div>
      {m.protocol_errors > 0 && (
        <div className="mt-rel-atomic whitespace-nowrap text-[11px] text-amber">
          {t.cells.protocolErrors(m.protocol_errors)}
        </div>
      )}
      {statusFailed && (
        <div className="mt-rel-atomic text-[11px] text-red">
          {t.completionStatuses[m.completion_status]}
        </div>
      )}
    </div>
  );
}

interface AgentMobileGridLayout {
  locale?: Locale;
  className?: string;
}

interface AgentMobileGridDisplayProps {
  showEmpty?: boolean;
  memoryLabel?: string;
  memoryNode?: ReactNode;
}

interface AgentMobileGridProps extends AgentMobileGridLayout, AgentMobileGridDisplayProps {
  row: BenchmarkRow;
}

export function AgentMobileGrid({
  row,
  showEmpty = false,
  memoryLabel,
  memoryNode,
  locale = DEFAULT_LOCALE,
  className,
}: AgentMobileGridProps) {
  if (!showEmpty && !row.agentMetrics) return null;
  const labels = getBenchmarksAgentInteractionMessages(locale).mobileLabels;
  const items: Array<{ key: string; label: string; node: ReactNode }> = [
    {
      key: "ctx",
      label: labels.contextDepth,
      node: <AgentContextDepthCell row={row} align="start" locale={locale} />,
    },
    {
      key: "prefill",
      label: labels.coldPrefill,
      node: <AgentColdPrefillCell row={row} align="start" locale={locale} />,
    },
    {
      key: "warm",
      label: labels.warmFeel,
      node: <AgentWarmFeelCell row={row} align="start" locale={locale} />,
    },
    {
      key: "decode",
      label: labels.longCtxDecode,
      node: <AgentLongCtxDecodeCell row={row} align="start" locale={locale} />,
    },
    {
      key: "tool",
      label: labels.toolStability,
      node: <AgentMobileToolStability row={row} locale={locale} />,
    },
  ];
  if (memoryNode !== undefined) {
    items.push({
      key: "memory",
      label: memoryLabel ?? (locale === "zh" ? "内存 / 显存" : "RAM / VRAM"),
      node: memoryNode,
    });
  }
  return (
    <dl
      data-agent-mobile-grid="true"
      className={cn(
        "mt-rel-group grid grid-cols-2 gap-rel-group @min-[26rem]:grid-cols-3",
        className,
      )}
    >
      {items.map((item) => (
        <div key={item.key} className="min-w-0">
          <dt className="mb-rel-atomic font-mono text-[11px] tracking-[0.08em] text-ink-3">
            {item.label}
          </dt>
          <dd>{item.node}</dd>
        </div>
      ))}
    </dl>
  );
}

export { formatAgentName };

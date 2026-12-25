import { AgentLogo } from "@/components/site/agent-interaction-cells";
import { FactGrid, type FactItemData } from "@/components/ui/fact-grid";
import { ScrollArea } from "@/components/ui/scroll-area";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksAgentInteractionMessages } from "@/lib/i18n/messages/benchmarks-agent-interaction";
import {
  formatAgentName,
  formatCompactTokens,
  formatContextTier,
  isBridgeProtocol,
  type AgentMetricsRecord,
} from "@/modules/community/agent-interaction";
import { formatLatency } from "@/modules/community/metric-format";

function formatPct(rate: number | null): string {
  if (rate === null || !Number.isFinite(rate)) return "—";
  return `${(rate * 100).toFixed(1)}%`;
}

function formatSeconds(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return "—";
  return sec >= 100 ? `${sec.toFixed(0)}s` : `${sec.toFixed(1)}s`;
}

export function AgentRowDetailSection({
  metrics,
  locale = DEFAULT_LOCALE,
}: {
  metrics: AgentMetricsRecord;
  locale?: Locale;
}) {
  const t = getBenchmarksAgentInteractionMessages(locale);
  const d = t.detail;
  const tier = formatContextTier(metrics.context_tier) ?? String(metrics.context_tier);
  const bridge = isBridgeProtocol(metrics.protocol_mode);
  const statusFailed = metrics.completion_status !== "completed";

  const facts: FactItemData[] = [
    {
      key: "agent",
      label: d.agentVersionLabel,
      value: (
        <span className="inline-flex items-center gap-rel-atomic">
          <AgentLogo agentId={metrics.agent_id} className="h-3.5 w-3.5" />
          <span>{`${formatAgentName(metrics.agent_id)} · ${metrics.agent_version}`}</span>
        </span>
      ),
      mono: true,
    },
    {
      key: "protocol",
      label: d.protocolLabel,
      value: t.protocolModes[metrics.protocol_mode],
      hint: metrics.protocol_mode,
      tone: bridge ? "amber" : "default",
      mono: true,
    },
    {
      key: "scenario",
      label: d.scenarioTierLabel,
      value: `${metrics.scenario_id} · ${tier}`,
      hint: metrics.sweet_spot_reached
        ? t.cells.sweetSpotReachedTitle
        : t.cells.sweetSpotMissedTitle,
      mono: true,
    },
    {
      key: "completion",
      label: d.completionLabel,
      value: t.completionStatuses[metrics.completion_status],
      tone: statusFailed ? "red" : "default",
      mono: true,
    },
    {
      key: "prefix",
      label: d.prefixStabilityLabel,
      value: formatPct(metrics.agent_prefix_stability),
      mono: true,
    },
    {
      key: "inc-prefill",
      label: d.incrementalPrefillLabel,
      value:
        metrics.incremental_prefill_tps !== null
          ? `${metrics.incremental_prefill_tps.toFixed(1)} tok/s`
          : "—",
      hint: metrics.prefill_source ? t.prefillSources[metrics.prefill_source] : undefined,
      mono: true,
    },
    {
      key: "tools",
      label: d.toolCallsLabel,
      value: d.turnsAndCalls(
        metrics.primary_turns,
        metrics.total_tool_calls,
        metrics.protocol_errors,
      ),
      hint: `${t.cells.toolPrefix} ${formatPct(metrics.valid_tool_call_rate)}`,
      mono: true,
    },
    {
      key: "compaction",
      label: d.compactionLabel,
      value: String(metrics.compaction_count),
      mono: true,
    },
  ];

  if (
    metrics.wall_time_s !== null ||
    metrics.model_time_s !== null ||
    metrics.agent_overhead_s !== null
  ) {
    facts.push({
      key: "time-split",
      label: d.timeSplitLabel,
      value: d.timeSplitValue(
        formatSeconds(metrics.wall_time_s),
        formatSeconds(metrics.model_time_s),
        formatSeconds(metrics.agent_overhead_s),
      ),
      mono: true,
    });
  }

  return (
    <div data-agent-row-detail="true" className="space-y-rel-cluster border-t border-rule pt-rel-cluster">
      <div>
        <p className="token-label text-ink-3">{d.heading}</p>
        <FactGrid
          items={facts}
          columns={3}
          density="compact"
          className="mt-rel-tight"
          listClassName="@min-[52rem]:grid-cols-4"
        />
      </div>

      {metrics.decode_curve.length > 0 && (
        <div data-agent-decode-curve="true" className="border-t border-rule pt-rel-cluster">
          <p className="token-label text-ink-3">{d.curveHeading}</p>
          <ScrollArea axis="x" className="mt-rel-tight">
            <table className="w-full border-collapse border-y border-ink text-start font-mono text-xs tabular-nums">
              <thead>
                <tr className="border-b border-rule-strong text-[11px] tracking-[0.08em] text-ink-3">
                  <th className="whitespace-nowrap py-inset-row-compact-y ps-1 pe-4 text-start font-normal">
                    {d.curveColumns.bucket}
                  </th>
                  <th className="whitespace-nowrap py-inset-row-compact-y pe-4 text-start font-normal">
                    {d.curveColumns.tokenRange}
                  </th>
                  <th className="whitespace-nowrap py-inset-row-compact-y pe-4 text-end font-normal">
                    {d.curveColumns.turns}
                  </th>
                  <th className="whitespace-nowrap py-inset-row-compact-y pe-4 text-end font-normal">
                    {d.curveColumns.decodeTps}
                  </th>
                  <th className="whitespace-nowrap py-inset-row-compact-y pe-1 text-end font-normal">
                    {d.curveColumns.warmTtft}
                  </th>
                </tr>
              </thead>
              <tbody>
                {metrics.decode_curve.map((point) => (
                  <tr key={`${point.bucket}-${point.min_tokens}`} className="border-b border-rule last:border-b-0">
                    <td className="whitespace-nowrap py-inset-row-compact-y ps-1 pe-4 text-ink">
                      {point.bucket.toUpperCase()}
                    </td>
                    <td className="whitespace-nowrap py-inset-row-compact-y pe-4 text-ink-2">
                      {formatCompactTokens(point.min_tokens)}–{formatCompactTokens(point.max_tokens)}
                    </td>
                    <td className="whitespace-nowrap py-inset-row-compact-y pe-4 text-end text-ink-2">
                      {point.turns}
                    </td>
                    <td className="whitespace-nowrap py-inset-row-compact-y pe-4 text-end text-ink">
                      {point.decode_tps_median !== null
                        ? `${point.decode_tps_median.toFixed(1)}`
                        : "—"}
                    </td>
                    <td className="whitespace-nowrap py-inset-row-compact-y pe-1 text-end text-ink">
                      {point.warm_ttft_median_ms !== null
                        ? formatLatency(point.warm_ttft_median_ms)
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollArea>
        </div>
      )}
    </div>
  );
}

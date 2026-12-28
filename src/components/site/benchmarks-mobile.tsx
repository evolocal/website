import { ChevronDown } from "lucide-react";

import { AgentMobileGrid } from "@/components/site/agent-interaction-cells";
import {
  HardwareBlock,
  LatencyBlock,
  PassRateBlock,
  ResourceBlock,
  SpeedBlock,
  TrailingBlock,
} from "@/components/site/benchmarks-cells";
import { BenchmarkQuickLaunchActions } from "@/components/site/benchmarks-launch-bar";
import { BenchmarkRowDetail } from "@/components/site/benchmarks-row-detail";
import {
  ExpandToggle,
  GroupHeading,
  RowIdentity,
  formatGroupHeadingLabel,
  formatRank,
  getColumnLabels,
  hasAgentVariants,
  hiddenCount,
  isDimensionGroup,
  rankClass,
  rankFor,
  visibleRows,
  type ResolvedGroupBy,
} from "@/components/site/benchmarks-table-parts";
import { OsMobileGrid } from "@/components/site/os-ops-scores";
import { IconButton } from "@/components/ui/icon-button";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { cn } from "@/lib/utils";
import {
  modelLabel,
  type BenchmarkGroup,
  type BenchmarkRow,
  type BenchmarkTab,
} from "@/modules/community/benchmark-rows";
import { AGENT_INTERACTION_SUITE } from "@/modules/community/agent-interaction";
import type { ModelSecurityPolicy } from "@/modules/community/model-security";
import { OS_OPS_SUITE } from "@/modules/community/os-ops";

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.closest("a, button, input, summary, select, textarea, label") !== null;
}

function hasTextSelection(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(window.getSelection?.()?.toString().trim());
}

function SecondaryMetrics({
  row,
  kind,
  locale = DEFAULT_LOCALE,
}: {
  row: BenchmarkRow;
  kind: BenchmarkTab;
  locale?: Locale;
}) {
  const labels = getColumnLabels(kind, locale);
  return (
    <dl className="mt-rel-group grid grid-cols-2 gap-rel-group @min-[26rem]:grid-cols-3">
      {(
        [
          [labels.speed, <SpeedBlock key="s" row={row} align="start" locale={locale} />],
          [labels.memory, <ResourceBlock key="m" row={row} locale={locale} />],
          [labels.latency, <LatencyBlock key="l" row={row} />],
        ] as const
      ).map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="mb-rel-atomic font-mono text-[11px] tracking-[0.08em] text-ink-3">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

interface MobileCardsModeProps {
  osOpsMode?: boolean;
  agentMode?: boolean;
  locale?: Locale;
}

interface MobileCardsExpansionProps {
  activeMatchKey?: string | null;
  openDetails?: Set<string>;
  onToggleDetail?: (key: string) => void;
}

interface MobileCardsTableProps {
  tableId?: string;
  securityPolicy?: ModelSecurityPolicy | null;
}

interface MobileCardsProps
  extends MobileCardsModeProps,
    MobileCardsExpansionProps,
    MobileCardsTableProps {
  kind: BenchmarkTab;
  groups: BenchmarkGroup[];
  groupBy: ResolvedGroupBy;
  showRank: boolean;
  expanded: Set<string>;
  onToggle: (key: string) => void;
}

export function MobileCards({
  kind,
  groups,
  groupBy,
  showRank,
  osOpsMode = false,
  agentMode = false,
  activeMatchKey,
  expanded,
  onToggle,
  openDetails,
  onToggleDetail,
  tableId,
  locale = DEFAULT_LOCALE,
  securityPolicy,
}: MobileCardsProps) {
  const messages = getBenchmarksMessages(locale);
  const t = messages.table;
  const labels = getColumnLabels(kind, locale);
  const dimension = isDimensionGroup(groupBy);
  return (
    <ul className="border-y border-ink @min-[64rem]:hidden">
      {groups.map((group, groupIdx) => {
        const open = expanded.has(group.key);
        const hidden = hiddenCount(group, groupBy);
        const rows = visibleRows(group, open, groupBy);
        const groupLabel = formatGroupHeadingLabel(group, groupBy, locale);
        return (
          <li key={group.key} className="border-b border-rule py-inset-nested last:border-b-0">
            {dimension && (
              <div
                data-sb-group-heading={groupLabel}
                className="mb-rel-group bg-surface-subtle px-inset-micro-x py-inset-row-compact-y"
              >
                <GroupHeading group={group} groupBy={groupBy} locale={locale} />
              </div>
            )}
            <ul className="space-y-rel-cluster">
              {rows.map((row, rowIdx) => {
                const rank = rankFor(groupBy, showRank, groupIdx, rowIdx);
                const sameModel = groupBy === "model" && rowIdx > 0;
                const detailOpen = openDetails?.has(row.key) ?? false;
                const detailId = `${tableId ?? "mobile"}-m-${groupIdx}-${rowIdx}`;
                const useAgentMobileGrid =
                  Boolean(row.agentMetrics) &&
                  (agentMode || row.suite === AGENT_INTERACTION_SUITE);
                return (
                  <li
                    key={row.key}
                    data-sb-match-row={row.key}
                    data-sb-match-active={activeMatchKey === row.key ? "true" : undefined}
                    data-sb-row-group={modelLabel(row)}
                    data-detail-open={detailOpen ? "true" : undefined}
                    className={cn(sameModel && "border-s border-rule ps-3")}
                  >
                    <div
                      onClick={(event) => {
                        if (isInteractiveTarget(event.target) || hasTextSelection()) return;
                        onToggleDetail?.(row.key);
                      }}
                      className={cn(
                        "cursor-pointer transition-colors duration-150",
                        detailOpen && "bg-surface-selected px-inset-nested-sm py-inset-nested-sm",
                      )}
                    >
                      <div className="flex items-start justify-between gap-rel-group">
                        <div className="flex min-w-0 flex-1 items-start gap-rel-tight">
                          {rank !== null && (
                            <span
                              className={`pt-rel-atomic font-mono text-xs tabular-nums ${rankClass(rank)}`}
                            >
                              {formatRank(rank)}
                            </span>
                          )}
                          <div className="min-w-0 flex-1">
                            {sameModel ? (
                              <span className="font-mono text-[11px] text-ink-3">{t.sameModel}</span>
                            ) : (
                              <RowIdentity row={row} locale={locale} />
                            )}
                          </div>
                        </div>
                        <div className="shrink-0 text-end">
                          <PassRateBlock row={row} align="end" size="sm" />
                        </div>
                      </div>

                      {useAgentMobileGrid ? (
                        <AgentMobileGrid
                          row={row}
                          memoryLabel={labels.memory}
                          memoryNode={<ResourceBlock row={row} locale={locale} />}
                          locale={locale}
                        />
                      ) : (
                        <>
                          <SecondaryMetrics row={row} kind={kind} locale={locale} />
                          <OsMobileGrid
                            scores={row.categoryScores}
                            showEmpty={row.suite === OS_OPS_SUITE}
                          />
                        </>
                      )}

                      <div className="mt-rel-group space-y-rel-tight border-t border-rule pt-rel-tight">
                        <div className="min-w-0">
                          <HardwareBlock
                            row={row}
                            showSuiteTag={!osOpsMode && !agentMode}
                            locale={locale}
                          />
                        </div>
                        <div className="flex items-center justify-between gap-rel-tight">
                          <div className="min-w-0">
                            <TrailingBlock row={row} kind={kind} align="start" locale={locale} />
                          </div>
                          <div className="flex shrink-0 items-center gap-rel-tight">
                            <BenchmarkQuickLaunchActions
                              row={row}
                              locale={locale}
                              securityPolicy={securityPolicy}
                            />
                            <IconButton
                              size="sm"
                              variant="ghost"
                              label={t.mobileDetailsToggleAria(detailOpen, modelLabel(row))}
                              title={detailOpen ? t.mobileHideDetails : t.mobileShowDetails}
                              aria-expanded={detailOpen}
                              aria-controls={detailOpen ? detailId : undefined}
                              onClick={(event) => {
                                event.stopPropagation();
                                onToggleDetail?.(row.key);
                              }}
                              className={detailOpen ? "text-seal" : "text-ink-3 hover:text-seal"}
                            >
                              <ChevronDown
                                aria-hidden="true"
                                size={16}
                                strokeWidth={1.5}
                                className={`shrink-0 transition-transform duration-150 ${detailOpen ? "rotate-180" : ""}`}
                              />
                            </IconButton>
                          </div>
                        </div>
                      </div>
                    </div>

                    {detailOpen && (
                      <div
                        id={detailId}
                        className="border-t border-rule bg-surface-subtle px-inset-nested-sm py-inset-nested-sm"
                      >
                        <BenchmarkRowDetail
                          row={row}
                          kind={kind}
                          mode="incremental"
                          locale={locale}
                          securityPolicy={securityPolicy}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {hidden > 0 && (
              <ExpandToggle
                count={hidden}
                expanded={open}
                groupBy={groupBy}
                agentVariant={hasAgentVariants(group, agentMode)}
                onToggle={() => onToggle(group.key)}
                locale={locale}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

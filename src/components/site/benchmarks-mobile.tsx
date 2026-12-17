import {
  HardwareBlock,
  LatencyBlock,
  PassRateBlock,
  ResourceBlock,
  SpeedBlock,
  TrailingBlock,
} from "@/components/site/benchmarks-cells";
import {
  ExpandToggle,
  GroupHeading,
  RowIdentity,
  formatRank,
  getColumnLabels,
  hiddenCount,
  isDimensionGroup,
  rankClass,
  rankFor,
  visibleRows,
  type ResolvedGroupBy,
} from "@/components/site/benchmarks-table-parts";
import { OsMobileGrid } from "@/components/site/os-ops-scores";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { UNLABELED_QUANT } from "@/modules/community/benchmark-dimensions";
import {
  modelLabel,
  type BenchmarkGroup,
  type BenchmarkRow,
  type BenchmarkTab,
} from "@/modules/community/benchmark-rows";
import { OS_OPS_SUITE } from "@/modules/community/os-ops";

function MetricsRow({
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
    <dl className="mt-3 grid grid-cols-2 gap-3 min-[420px]:grid-cols-3 @min-[46rem]:grid-cols-[repeat(4,minmax(0,1fr))_11rem]">
      {(
        [
          [labels.pass, <PassRateBlock key="p" row={row} />],
          [labels.speed, <SpeedBlock key="s" row={row} />],
          [labels.memory, <ResourceBlock key="m" row={row} locale={locale} />],
          [labels.latency, <LatencyBlock key="l" row={row} />],
          [labels.trailing, <TrailingBlock key="t" row={row} kind={kind} locale={locale} />],
        ] as const
      ).map(([label, value]) => (
        <div
          key={label}
          className={
            kind === "submissions" && label === labels.trailing
              ? "col-span-2 min-w-0 @min-[46rem]:col-span-1"
              : "min-w-0"
          }
        >
          <dt className="mb-1 font-mono text-[11px] tracking-[0.08em] text-ink-3">{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function MobileCards({
  kind,
  groups,
  groupBy,
  showRank,
  osOpsMode = false,
  activeMatchKey,
  expanded,
  onToggle,
  locale = DEFAULT_LOCALE,
}: {
  kind: BenchmarkTab;
  groups: BenchmarkGroup[];
  groupBy: ResolvedGroupBy;
  showRank: boolean;
  osOpsMode?: boolean;
  activeMatchKey?: string | null;
  expanded: Set<string>;
  onToggle: (key: string) => void;
  locale?: Locale;
}) {
  const messages = getBenchmarksMessages(locale);
  const dimension = isDimensionGroup(groupBy);
  return (
    <ul className="border-y border-ink @min-[64rem]:hidden">
      {groups.map((group, groupIdx) => {
        const open = expanded.has(group.key);
        const hidden = hiddenCount(group, groupBy);
        const rows = visibleRows(group, open, groupBy);
        const groupLabel =
          groupBy === "quant" && group.key === UNLABELED_QUANT
            ? messages.toolbar.unlabeledQuant
            : (group.label ?? modelLabel(group.lead));
        return (
          <li key={group.key} className="border-b border-rule py-4 last:border-b-0">
            {dimension && (
              <div
                data-sb-group-heading={groupLabel}
                className="mb-3 bg-seal-tint/20 px-2 py-2"
              >
                <GroupHeading group={group} groupBy={groupBy} locale={locale} />
              </div>
            )}
            <ul className="space-y-4">
              {rows.map((row, rowIdx) => {
                const rank = rankFor(groupBy, showRank, groupIdx, rowIdx);
                const sameModel = groupBy === "model" && rowIdx > 0;
                return (
                  <li
                    key={row.key}
                    data-sb-match-row={row.key}
                    data-sb-match-active={activeMatchKey === row.key ? "true" : undefined}
                    data-sb-row-group={modelLabel(row)}
                    className={`flex gap-3 ${sameModel ? "border-l border-rule pl-3" : ""}`}
                  >
                    {rank !== null && (
                      <span className={`pt-rel-atomic font-mono text-xs tabular-nums ${rankClass(rank)}`}>
                        {formatRank(rank)}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      {!sameModel && <RowIdentity row={row} locale={locale} />}
                      <div className={sameModel ? "" : "mt-3"}>
                        <HardwareBlock row={row} showSuiteTag={!osOpsMode} locale={locale} />
                      </div>
                      <MetricsRow row={row} kind={kind} locale={locale} />
                      <OsMobileGrid
                        scores={row.categoryScores}
                        showEmpty={row.suite === OS_OPS_SUITE}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
            {hidden > 0 && (
              <ExpandToggle
                count={hidden}
                expanded={open}
                groupBy={groupBy}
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

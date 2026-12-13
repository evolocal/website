import {
  HardwareBlock,
  LatencyBlock,
  PassRateBlock,
  ResourceBlock,
  SpeedBlock,
  TrailingBlock,
} from "@/components/site/benchmarks-cells";
import {
  COLUMN_LABELS,
  ExpandToggle,
  GroupHeading,
  RowIdentity,
  formatRank,
  hiddenCount,
  isDimensionGroup,
  rankClass,
  rankFor,
  visibleRows,
  type ResolvedGroupBy,
} from "@/components/site/benchmarks-table-parts";
import type { BenchmarkGroup, BenchmarkRow, BenchmarkTab } from "@/modules/community/benchmark-rows";

function MetricsRow({ row, kind }: { row: BenchmarkRow; kind: BenchmarkTab }) {
  const labels = COLUMN_LABELS[kind];
  return (
    <dl className="mt-3 grid grid-cols-2 gap-3 min-[420px]:grid-cols-3 @min-[46rem]:grid-cols-[repeat(4,minmax(0,1fr))_11rem]">
      {(
        [
          [labels.pass, <PassRateBlock key="p" row={row} />],
          [labels.speed, <SpeedBlock key="s" row={row} />],
          [labels.memory, <ResourceBlock key="m" row={row} />],
          [labels.latency, <LatencyBlock key="l" row={row} />],
          [labels.trailing, <TrailingBlock key="t" row={row} kind={kind} />],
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
  expanded,
  onToggle,
}: {
  kind: BenchmarkTab;
  groups: BenchmarkGroup[];
  groupBy: ResolvedGroupBy;
  showRank: boolean;
  expanded: Set<string>;
  onToggle: (key: string) => void;
}) {
  const dimension = isDimensionGroup(groupBy);
  return (
    <ul className="border-y border-ink @min-[64rem]:hidden">
      {groups.map((group, groupIdx) => {
        const open = expanded.has(group.key);
        const hidden = hiddenCount(group, groupBy);
        const rows = visibleRows(group, open, groupBy);
        return (
          <li key={group.key} className="border-b border-rule py-4 last:border-b-0">
            {dimension && (
              <div className="mb-3 bg-seal-tint/20 px-2 py-2">
                <GroupHeading group={group} groupBy={groupBy} />
              </div>
            )}
            <ul className="space-y-4">
              {rows.map((row, rowIdx) => {
                const rank = rankFor(groupBy, showRank, groupIdx, rowIdx);
                const sameModel = groupBy === "model" && rowIdx > 0;
                return (
                  <li key={row.key} className={`flex gap-3 ${sameModel ? "border-l border-rule pl-3" : ""}`}>
                    {rank !== null && (
                      <span className={`pt-0.5 font-mono text-xs tabular-nums ${rankClass(rank)}`}>
                        {formatRank(rank)}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      {!sameModel && <RowIdentity row={row} />}
                      <div className={sameModel ? "" : "mt-3"}>
                        <HardwareBlock row={row} />
                      </div>
                      <MetricsRow row={row} kind={kind} />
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
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

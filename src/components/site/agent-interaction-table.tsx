import {
  AgentColdPrefillCell,
  AgentContextDepthCell,
  AgentLongCtxDecodeCell,
  AgentTaskStabilityCell,
  AgentWarmFeelCell,
} from "@/components/site/agent-interaction-cells";
import { ResourceBlock } from "@/components/site/benchmarks-cells";
import { SortHeader } from "@/components/site/benchmarks-table-parts";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksAgentInteractionMessages } from "@/lib/i18n/messages/benchmarks-agent-interaction";
import type {
  BenchmarkRow,
  BenchmarkSort,
  SortKey,
} from "@/modules/community/benchmark-rows";

export function AgentDesktopHeaders({
  memoryLabel,
  sort,
  onSort,
  locale = DEFAULT_LOCALE,
}: {
  memoryLabel: string;
  sort: BenchmarkSort;
  onSort: (key: SortKey) => void;
  locale?: Locale;
}) {
  const cols = getBenchmarksAgentInteractionMessages(locale).columns;
  return (
    <>
      <SortHeader
        label={cols.taskStability}
        sortKey="pass_rate"
        sort={sort}
        onSort={onSort}
        align="end"
        compact
        className="w-28 pe-3"
      />
      <th className="w-28 whitespace-nowrap py-inset-row-y pe-3 text-end font-normal tracking-[0.06em]">
        {cols.contextDepth}
      </th>
      <SortHeader
        label={cols.coldPrefill}
        sortKey="cold_prefill"
        sort={sort}
        onSort={onSort}
        align="end"
        compact
        className="w-24 pe-3"
      />
      <SortHeader
        label={cols.warmFeel}
        sortKey="warm_ttft"
        sort={sort}
        onSort={onSort}
        align="end"
        compact
        className="w-24 pe-3"
      />
      <SortHeader
        label={cols.longCtxDecode}
        sortKey="speed"
        sort={sort}
        onSort={onSort}
        align="end"
        compact
        className="min-w-28 pe-3"
      />
      <SortHeader
        label={memoryLabel}
        sortKey="memory"
        sort={sort}
        onSort={onSort}
        align="end"
        compact
        className="w-24 pe-3"
      />
    </>
  );
}

export function AgentDesktopRowCells({
  row,
  locale = DEFAULT_LOCALE,
}: {
  row: BenchmarkRow;
  locale?: Locale;
}) {
  return (
    <>
      <td className="w-28 py-inset-nested pe-3 text-end align-top">
        <AgentTaskStabilityCell row={row} align="end" locale={locale} />
      </td>
      <td className="w-28 py-inset-nested pe-3 text-end align-top">
        <AgentContextDepthCell row={row} align="end" locale={locale} />
      </td>
      <td className="w-24 whitespace-nowrap py-inset-nested pe-3 text-end align-top">
        <AgentColdPrefillCell row={row} align="end" locale={locale} />
      </td>
      <td className="w-24 whitespace-nowrap py-inset-nested pe-3 text-end align-top">
        <AgentWarmFeelCell row={row} align="end" locale={locale} />
      </td>
      <td className="min-w-28 whitespace-nowrap py-inset-nested pe-3 text-end align-top">
        <AgentLongCtxDecodeCell row={row} align="end" locale={locale} />
      </td>
      <td className="w-24 whitespace-nowrap py-inset-nested pe-3 text-end align-top">
        <ResourceBlock row={row} locale={locale} />
      </td>
    </>
  );
}

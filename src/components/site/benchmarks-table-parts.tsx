import { ArrowDown, ArrowUp, ChevronDown } from "lucide-react";

import { EngineLogo } from "@/components/site/benchmarks-engine-logo";
import { ModelIdentity } from "@/components/site/benchmarks-model-cells";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import {
  getBenchmarksMessages,
  type BenchmarkColumnLabels,
  type ResolvedGroupBy,
} from "@/lib/i18n/messages/benchmarks";
import { UNLABELED_QUANT } from "@/modules/community/benchmark-dimensions";
import type { ModelSecurityPolicy } from "@/modules/community/model-security";
import {
  isUnknownHardware,
  modelLabel,
  type BenchmarkGroup,
  type BenchmarkRow,
  type BenchmarkSort,
  type BenchmarkTab,
  type SortKey,
} from "@/modules/community/benchmark-rows";

export type { ResolvedGroupBy };

export interface BenchmarkTableQueryProps {
  suite?: string;
  activeMatchKey?: string | null;
  unit?: string;
}

export interface BenchmarkTableDisplayProps {
  locale?: Locale;
  initialOpenDetails?: readonly string[];
  securityPolicy?: ModelSecurityPolicy | null;
}
export type ColumnLabels = BenchmarkColumnLabels;

export const COLUMN_LABELS: Record<BenchmarkTab, ColumnLabels> =
  getBenchmarksMessages(DEFAULT_LOCALE).columns;

export function getColumnLabels(kind: BenchmarkTab, locale: Locale = DEFAULT_LOCALE): ColumnLabels {
  return getBenchmarksMessages(locale).columns[kind];
}

export const DIMENSION_PREVIEW = 3;

export function isDimensionGroup(groupBy: ResolvedGroupBy): boolean {
  return groupBy === "hardware" || groupBy === "engine" || groupBy === "quant";
}

export function visibleRows(group: BenchmarkGroup, open: boolean, groupBy: ResolvedGroupBy): BenchmarkRow[] {
  const all = [group.lead, ...group.rest];
  if (open) return all;
  return all.slice(0, isDimensionGroup(groupBy) ? DIMENSION_PREVIEW : 1);
}

export function hiddenCount(group: BenchmarkGroup, groupBy: ResolvedGroupBy): number {
  const total = group.rest.length + 1;
  return Math.max(0, total - (isDimensionGroup(groupBy) ? DIMENSION_PREVIEW : 1));
}

export function rankFor(
  groupBy: ResolvedGroupBy,
  showRank: boolean,
  groupIdx: number,
  rowIdx: number,
): number | null {
  if (groupBy === "hardware") return rowIdx;
  if (showRank && rowIdx === 0) return groupIdx;
  return null;
}

export function formatRank(index: number): string {
  return String(index + 1).padStart(2, "0");
}

export function rankClass(index: number): string {
  return index < 3 ? "text-seal" : "text-ink-3";
}

export function RowIdentity({
  row,
  locale = DEFAULT_LOCALE,
}: {
  row: BenchmarkRow;
  locale?: Locale;
}) {
  return (
    <ModelIdentity
      artifactId={row.artifactId}
      title={row.meta?.title}
      quantization={row.meta?.quantization}
      modelPublisher={row.meta?.model_publisher}
      artifactPublisher={row.meta?.artifact_publisher}
      baseModel={row.meta?.base_model}
      sources={row.meta?.sources}
      locale={locale}
    />
  );
}

export function hasAgentVariants(group: BenchmarkGroup, agentMode = false): boolean {
  if (agentMode) return true;
  return [group.lead, ...group.rest].some((row) => Boolean(row.agentId));
}

export function ExpandToggle({
  count,
  expanded,
  groupBy,
  agentVariant = false,
  onToggle,
  locale = DEFAULT_LOCALE,
}: {
  count: number;
  expanded: boolean;
  groupBy: ResolvedGroupBy;
  agentVariant?: boolean;
  onToggle: () => void;
  locale?: Locale;
}) {
  const t = getBenchmarksMessages(locale).table;
  const expandLabel =
    groupBy === "model" && agentVariant
      ? t.expandMoreAgentModel(count)
      : t.expandMore(count, groupBy);
  return (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={onToggle}
      className="mt-rel-tight inline-flex cursor-pointer items-center gap-rel-atomic font-mono text-[11px] text-ink-3 transition-colors duration-150 hover:text-seal"
    >
      <ChevronDown
        aria-hidden="true"
        size={14}
        className={`shrink-0 transition-transform duration-150 ${expanded ? "rotate-180" : ""}`}
        strokeWidth={1.5}
      />
      {expanded ? t.collapse : expandLabel}
    </button>
  );
}

export function formatGroupHeadingLabel(
  group: BenchmarkGroup,
  groupBy: ResolvedGroupBy,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const t = getBenchmarksMessages(locale);
  if (groupBy === "quant" && group.key === UNLABELED_QUANT) {
    return t.toolbar.unlabeledQuant;
  }
  if (groupBy === "hardware" && isUnknownHardware(group.key, group.label)) {
    return t.hardware.unknownLabel;
  }
  return group.label ?? modelLabel(group.lead);
}

export function GroupHeading({
  group,
  groupBy,
  locale = DEFAULT_LOCALE,
}: {
  group: BenchmarkGroup;
  groupBy: ResolvedGroupBy;
  locale?: Locale;
}) {
  const t = getBenchmarksMessages(locale);
  const prefix =
    groupBy === "hardware"
      ? t.table.groupHeadingPrefix.hardware
      : groupBy === "engine"
        ? t.table.groupHeadingPrefix.engine
        : t.table.groupHeadingPrefix.quant;
  const unknownHardwareGroup =
    groupBy === "hardware" && isUnknownHardware(group.key, group.label);
  const label = formatGroupHeadingLabel(group, groupBy, locale);
  return (
    <div className="flex flex-wrap items-baseline gap-x-rel-group gap-y-rel-atomic">
      <span className="font-mono text-[11px] tracking-[0.12em] text-ink-3">{prefix}</span>
      {groupBy === "engine" ? (
        <span className="inline-flex items-center gap-rel-atomic text-[15px] text-ink">
          <EngineLogo engine={group.key} size="sm" />
          <span>{label}</span>
        </span>
      ) : (
        <span className={`text-[15px] ${unknownHardwareGroup ? "text-ink-2" : "text-ink"}`}>
          {label}
        </span>
      )}
      <span className="font-mono text-[11px] text-ink-3">
        {t.table.groupHeadingCount(group.rest.length + 1)}
      </span>
      {unknownHardwareGroup && (
        <span className="font-mono text-[11px] text-ink-3">{t.hardware.unknownNote}</span>
      )}
    </div>
  );
}

export function SortHeader({
  label,
  sortKey,
  sort,
  onSort,
  align = "start",
  compact = false,
  className,
}: {
  label: string;
  sortKey: SortKey;
  sort: BenchmarkSort;
  onSort: (key: SortKey) => void;
  align?: "start" | "end";
  compact?: boolean;
  className: string;
}) {
  const active = sort.key === sortKey;
  const isEnd = align === "end";
  const Icon = sort.dir === "asc" ? ArrowUp : ArrowDown;
  const iconEl = (
    <Icon
      aria-hidden="true"
      className={`h-3 w-3 shrink-0 ${active ? "opacity-100" : "opacity-0"}`}
      strokeWidth={1.5}
    />
  );
  return (
    <th
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
      className={`whitespace-nowrap py-inset-row-y font-normal ${isEnd ? "text-end" : "text-start"} ${className}`}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`inline-flex cursor-pointer items-center gap-rel-atomic leading-4 ${
          compact ? "tracking-[0.06em]" : "tracking-[0.12em]"
        } transition-colors duration-150 hover:text-ink ${
          isEnd ? "justify-end" : ""
        } ${active ? "text-ink" : ""}`}
      >
        {isEnd && iconEl}
        <span className="optical-trim">{label}</span>
        {!isEnd && iconEl}
      </button>
    </th>
  );
}

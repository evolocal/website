"use client";

import { ArrowDown, ArrowUp, Search, SlidersHorizontal, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import {
  BenchmarksFilterPanel,
  buildActiveFacets,
  buildFacetDropdownOptions,
} from "@/components/site/benchmarks-toolbar-panel";
import { Button } from "@/components/ui/button";
import { DropdownSelect } from "@/components/ui/dropdown-select";
import { Input } from "@/components/ui/forms";
import { IconButton } from "@/components/ui/icon-button";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { formatSuiteOptionLabel } from "@/lib/i18n/messages/benchmarks-os-ops";
import { cn } from "@/lib/utils";
import {
  AGENT_INTERACTION_SUITE,
  AGENT_SORT_KEYS,
} from "@/modules/community/agent-interaction";
import {
  UNLABELED_QUANT,
  type FacetOption,
} from "@/modules/community/benchmark-dimensions";
import {
  isUnknownHardware,
  type HardwareOption,
  type SortKey,
} from "@/modules/community/benchmark-rows";
import type { BenchmarkViewState } from "@/modules/community/benchmark-url-state";
import { OS_OPS_KEYS, OS_OPS_SUITE } from "@/modules/community/os-ops";

export { buildFacetDropdownOptions };

const BASE_SORT_KEYS: readonly SortKey[] = [
  "pass_rate",
  "speed",
  "tuning_gain",
  "memory",
  "latency",
  "date",
];
const OS_OPS_SORT_KEYS: readonly SortKey[] = [
  "pass_rate",
  ...OS_OPS_KEYS,
  "speed",
  "tuning_gain",
  "memory",
  "latency",
  "date",
];
const AGENT_INTERACTION_SORT_KEYS: readonly SortKey[] = [
  "pass_rate",
  ...AGENT_SORT_KEYS,
  "speed",
  "tuning_gain",
  "memory",
  "date",
];

interface BenchmarksToolbarExtrasProps {
  tabs?: ReactNode;
  locale?: Locale;
}

interface BenchmarksToolbarFacetProps {
  agentOptions?: FacetOption[];
  contextTierOptions?: FacetOption[];
}

interface BenchmarksToolbarProps extends BenchmarksToolbarExtrasProps, BenchmarksToolbarFacetProps {
  state: BenchmarkViewState;
  onChange: (patch: Partial<BenchmarkViewState>) => void;
  onSort: (key: SortKey) => void;
  hardwareOptions: HardwareOption[];
  engineOptions: FacetOption[];
  quantOptions: FacetOption[];
  suiteOptions: FacetOption[];
  hasFilters: boolean;
  onResetFilters: () => void;
}

export function BenchmarksToolbar({
  tabs,
  state,
  onChange,
  onSort,
  hardwareOptions,
  engineOptions,
  quantOptions,
  suiteOptions,
  agentOptions = [],
  contextTierOptions = [],
  hasFilters,
  onResetFilters,
  locale: explicitLocale,
}: BenchmarksToolbarProps) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const messages = getBenchmarksMessages(locale);
  const t = messages.toolbar;
  const filtersPanelId = useId();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const DirIcon = state.dir === "asc" ? ArrowUp : ArrowDown;

  const localizedHardwareOptions = hardwareOptions.map((option) =>
    isUnknownHardware(option.key, option.label)
      ? { ...option, label: messages.hardware.unknownLabel }
      : option,
  );
  const localizedQuantOptions = quantOptions.map((option) =>
    option.key === UNLABELED_QUANT ? { ...option, label: t.unlabeledQuant } : option,
  );
  const localizedSuiteOptions = suiteOptions.map((option) => ({
    ...option,
    label: formatSuiteOptionLabel(option.key, option.label, locale),
  }));
  const sortKeys =
    state.suite === OS_OPS_SUITE
      ? OS_OPS_SORT_KEYS
      : state.suite === AGENT_INTERACTION_SUITE
        ? AGENT_INTERACTION_SORT_KEYS
        : BASE_SORT_KEYS;

  const activeFacets = buildActiveFacets({
    state,
    onChange,
    localizedHardwareOptions,
    engineOptions,
    localizedQuantOptions,
    localizedSuiteOptions,
    agentOptions,
    contextTierOptions,
    locale,
  });

  const filterCount = activeFacets.length;
  const showReset = hasFilters || state.group !== "auto";
  const filtersLabel = locale === "zh" ? "筛选" : "Filters";
  const removeFilterAria = (label: string) =>
    locale === "zh" ? `移除筛选：${label}` : `Remove filter: ${label}`;

  const handleReset = () => {
    onResetFilters();
    if (state.group !== "auto") {
      onChange({ group: "auto" });
    }
  };

  return (
    <div>
      <div className="flex flex-col @min-[64rem]:flex-row @min-[64rem]:items-end @min-[64rem]:justify-between @min-[64rem]:gap-rel-cluster">
        {tabs && (
          <div className="min-w-0 shrink-0 border-b border-rule @min-[64rem]:border-b-0">
            {tabs}
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-rel-tight py-inset-row-compact-y @min-[64rem]:justify-end">
          <div className="relative min-w-[200px] flex-1 @min-[64rem]:max-w-sm">
            <Search
              aria-hidden="true"
              size={16}
              strokeWidth={1.5}
              className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-3"
            />
            <Input
              controlSize="sm"
              type="search"
              aria-label={t.searchAria}
              value={state.query}
              onChange={(e) => onChange({ query: e.target.value })}
              placeholder={t.searchPlaceholder}
              className="border-ink ps-9 pe-3"
            />
          </div>

          <div className="flex items-center gap-rel-atomic @min-[64rem]:hidden">
            <DropdownSelect
              ariaLabel={t.sortLabel}
              value={state.sort}
              options={sortKeys.map((key) => ({
                value: key,
                label: t.sortLabels[key],
              }))}
              onChange={(nextSort) => {
                const matched = sortKeys.find((key) => key === nextSort);
                if (matched) onSort(matched);
              }}
              triggerClassName="min-w-[120px]"
              menuClassName="min-w-[160px]"
            />
            <IconButton
              variant="outline"
              size="md"
              label={t.sortActiveAria(t.sortLabels[state.sort], state.dir)}
              onClick={() => onSort(state.sort)}
            >
              <DirIcon aria-hidden="true" size={14} strokeWidth={1.5} />
            </IconButton>
          </div>

          <Button
            variant="outline"
            size="sm"
            aria-expanded={filtersOpen}
            aria-controls={filtersPanelId}
            onClick={() => setFiltersOpen((prev) => !prev)}
            className={cn(
              "h-9 gap-rel-tight text-xs tracking-normal normal-case",
              filtersOpen
                ? "border-seal bg-surface-selected text-seal hover:bg-surface-selected hover:text-seal"
                : filterCount > 0
                  ? "border-ink text-ink"
                  : "border-rule-strong text-ink-2 hover:border-ink hover:bg-surface-hover hover:text-ink",
            )}
          >
            <SlidersHorizontal aria-hidden="true" size={14} strokeWidth={1.5} />
            <span>
              {filtersLabel}
              {filterCount > 0 ? ` (${filterCount})` : ""}
            </span>
          </Button>

          {showReset && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleReset}
              className="h-9 px-inset-micro-x text-xs tracking-normal text-seal normal-case hover:bg-transparent hover:underline"
            >
              {t.reset}
            </Button>
          )}
        </div>
      </div>

      {!filtersOpen && activeFacets.length > 0 && (
        <div className="flex flex-wrap items-center gap-rel-tight border-t border-rule py-inset-row-compact-y">
          {activeFacets.map((chip) => (
            <span
              key={chip.key}
              className="inline-flex items-center gap-rel-atomic bg-surface-subtle px-inset-micro-x py-inset-micro-y font-mono text-xs text-ink"
            >
              <span>{chip.label}</span>
              <button
                type="button"
                aria-label={removeFilterAria(chip.label)}
                onClick={chip.onRemove}
                className="inline-flex h-4 w-4 cursor-pointer items-center justify-center text-ink-3 transition-colors duration-100 hover:text-ink"
              >
                <X aria-hidden="true" size={12} strokeWidth={1.5} />
              </button>
            </span>
          ))}
        </div>
      )}

      <BenchmarksFilterPanel
        id={filtersPanelId}
        open={filtersOpen}
        state={state}
        sortKeys={sortKeys}
        onChange={onChange}
        onSort={onSort}
        localizedHardwareOptions={localizedHardwareOptions}
        engineOptions={engineOptions}
        localizedQuantOptions={localizedQuantOptions}
        localizedSuiteOptions={localizedSuiteOptions}
        agentOptions={agentOptions}
        contextTierOptions={contextTierOptions}
        locale={locale}
      />
    </div>
  );
}

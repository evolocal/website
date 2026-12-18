"use client";

import { ArrowDown, ArrowUp, Search, SlidersHorizontal, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { PlatformLogo } from "@/components/site/benchmarks-model-cells";
import { Button } from "@/components/ui/button";
import { DropdownSelect, type DropdownSelectOption } from "@/components/ui/dropdown-select";
import { Input } from "@/components/ui/forms";
import { IconButton } from "@/components/ui/icon-button";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { formatHardwareDisplay, getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { formatSuiteOptionLabel } from "@/lib/i18n/messages/benchmarks-os-ops";
import { cn } from "@/lib/utils";
import {
  UNLABELED_QUANT,
  type FacetOption,
  type GroupBy,
} from "@/modules/community/benchmark-dimensions";
import {
  isUnknownHardware,
  type HardwareOption,
  type PlatformFilter,
  type ReasoningFilter,
  type SortKey,
} from "@/modules/community/benchmark-rows";
import type { BenchmarkViewState } from "@/modules/community/benchmark-url-state";
import { OS_OPS_KEYS, OS_OPS_SUITE } from "@/modules/community/os-ops";

const CHIP_ACTIVE =
  "cursor-pointer bg-surface-selected px-inset-control-compact-x py-inset-control-compact-y text-ink transition-colors duration-150";
const CHIP_IDLE =
  "cursor-pointer px-inset-control-compact-x py-inset-control-compact-y text-ink-3 transition-colors duration-150 hover:bg-surface-hover hover:text-ink";

const GROUP_OPTIONS: readonly GroupBy[] = ["auto", "model", "hardware", "engine", "quant", "none"];
const BASE_SORT_KEYS: readonly SortKey[] = ["pass_rate", "speed", "memory", "latency", "date"];
const OS_OPS_SORT_KEYS: readonly SortKey[] = [
  "pass_rate",
  ...OS_OPS_KEYS,
  "speed",
  "memory",
  "latency",
  "date",
];

export function buildFacetDropdownOptions({
  allLabel,
  formatAllLabel,
  formatTriggerMeta,
  formatMissingValue,
  value,
  options,
}: {
  allLabel: string;
  formatAllLabel: (allLabel: string, kinds: number, total: number) => string;
  formatTriggerMeta: (kinds: number) => string;
  formatMissingValue?: (value: string) => string;
  value: string;
  options: readonly FacetOption[];
}): DropdownSelectOption[] {
  const total = options.reduce((sum, option) => sum + option.count, 0);
  const known = value === "all" || options.some((option) => option.key === value);
  const items: DropdownSelectOption[] = [
    {
      value: "all",
      label: allLabel,
      triggerMeta: formatTriggerMeta(options.length),
      count: total,
      title: formatAllLabel(allLabel, options.length, total),
      dividerAfter: true,
    },
  ];
  if (!known) {
    const missingLabel = formatMissingValue ? formatMissingValue(value) : value;
    items.push({
      value,
      label: missingLabel,
      triggerMeta: "0",
      count: 0,
      title: `${missingLabel} (0)`,
    });
  }
  for (const option of options) {
    items.push({
      value: option.key,
      label: option.label,
      triggerMeta: String(option.count),
      count: option.count,
      title: `${option.label} (${option.count})`,
    });
  }
  return items;
}

function FacetSelect({
  label,
  allLabel,
  formatAllLabel,
  formatTriggerMeta,
  formatMissingValue,
  value,
  options,
  onChange,
}: {
  label: string;
  allLabel: string;
  formatAllLabel: (allLabel: string, kinds: number, total: number) => string;
  formatTriggerMeta: (kinds: number) => string;
  formatMissingValue?: (value: string) => string;
  value: string;
  options: FacetOption[];
  onChange: (value: string) => void;
}) {
  if (options.length === 0) return null;
  const dropdownOptions = buildFacetDropdownOptions({
    allLabel,
    formatAllLabel,
    formatTriggerMeta,
    formatMissingValue,
    value,
    options,
  });
  return (
    <DropdownSelect
      ariaLabel={label}
      value={value}
      active={value !== "all"}
      options={dropdownOptions}
      onChange={onChange}
      menuClassName="min-w-[208px]"
    />
  );
}

interface ActiveFacetChip {
  key: string;
  label: string;
  onRemove: () => void;
}

interface BenchmarksToolbarProps {
  tabs?: ReactNode;
  state: BenchmarkViewState;
  onChange: (patch: Partial<BenchmarkViewState>) => void;
  onSort: (key: SortKey) => void;
  hardwareOptions: HardwareOption[];
  engineOptions: FacetOption[];
  quantOptions: FacetOption[];
  suiteOptions: FacetOption[];
  hasFilters: boolean;
  onResetFilters: () => void;
  locale?: Locale;
}

function Divider() {
  return <span aria-hidden="true" className="hidden h-4 w-px bg-rule sm:inline-block" />;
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
  hasFilters,
  onResetFilters,
  locale: explicitLocale,
}: BenchmarksToolbarProps) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const messages = getBenchmarksMessages(locale);
  const t = messages.toolbar;
  const filtersPanelId = useId();
  const groupTriggerId = useId();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const DirIcon = state.dir === "asc" ? ArrowUp : ArrowDown;

  const platformChips: readonly (readonly [PlatformFilter, string])[] = [
    ["all", t.platformAll],
    ["huggingface", "HF"],
    ["modelscope", "ModelScope"],
  ];
  const reasoningChips: readonly (readonly [ReasoningFilter, string])[] = [
    ["all", t.reasoningAll],
    ["off", t.reasoningOff],
    ["on", t.reasoningOn],
  ];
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
  const sortKeys = state.suite === OS_OPS_SUITE ? OS_OPS_SORT_KEYS : BASE_SORT_KEYS;

  const activeFacets: ActiveFacetChip[] = [];
  if (state.hardware !== "all") {
    const matched = localizedHardwareOptions.find((option) => option.key === state.hardware);
    const val = matched?.label ?? formatHardwareDisplay(state.hardware, undefined, locale);
    activeFacets.push({
      key: "hardware",
      label: `${messages.table.groupHeadingPrefix.hardware}: ${val}`,
      onRemove: () => onChange({ hardware: "all" }),
    });
  }
  if (state.engine !== "all") {
    const matched = engineOptions.find((option) => option.key === state.engine);
    activeFacets.push({
      key: "engine",
      label: `${messages.table.groupHeadingPrefix.engine}: ${matched?.label ?? state.engine}`,
      onRemove: () => onChange({ engine: "all" }),
    });
  }
  if (state.quant !== "all") {
    const matched = localizedQuantOptions.find((option) => option.key === state.quant);
    activeFacets.push({
      key: "quant",
      label: `${messages.table.groupHeadingPrefix.quant}: ${matched?.label ?? state.quant}`,
      onRemove: () => onChange({ quant: "all" }),
    });
  }
  if (state.suite !== "all") {
    const matched = localizedSuiteOptions.find((option) => option.key === state.suite);
    activeFacets.push({
      key: "suite",
      label: matched?.label ?? formatSuiteOptionLabel(state.suite, state.suite, locale),
      onRemove: () => onChange({ suite: "all" }),
    });
  }
  if (state.group !== "auto") {
    activeFacets.push({
      key: "group",
      label: `${t.groupLabel}: ${t.groupByLabels[state.group]}`,
      onRemove: () => onChange({ group: "auto" }),
    });
  }
  if (state.platform !== "all") {
    const val = state.platform === "huggingface" ? "HF" : "ModelScope";
    activeFacets.push({
      key: "platform",
      label: `${t.platformLabel}: ${val}`,
      onRemove: () => onChange({ platform: "all" }),
    });
  }
  if (state.reasoning !== "all") {
    const val = state.reasoning === "on" ? t.reasoningOn : t.reasoningOff;
    activeFacets.push({
      key: "reasoning",
      label: `${t.reasoningLabel}: ${val}`,
      onRemove: () => onChange({ reasoning: "all" }),
    });
  }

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
              onChange={(nextSort) => onSort(nextSort as SortKey)}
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

      <div
        id={filtersPanelId}
        hidden={!filtersOpen}
        className={filtersOpen ? "space-y-rel-group border-t border-rule py-inset-nested-sm" : "hidden"}
      >
        <div className="flex flex-wrap items-center gap-rel-tight">
          <FacetSelect
            label={t.hardwareFilterAria}
            allLabel={t.allHardware}
            formatAllLabel={t.allOptionLabel}
            formatTriggerMeta={t.allTriggerMeta}
            formatMissingValue={(val) => formatHardwareDisplay(val, undefined, locale)}
            value={state.hardware}
            options={localizedHardwareOptions}
            onChange={(hardware) => onChange({ hardware })}
          />
          <FacetSelect
            label={t.engineFilterAria}
            allLabel={t.allEngines}
            formatAllLabel={t.allOptionLabel}
            formatTriggerMeta={t.allTriggerMeta}
            value={state.engine}
            options={engineOptions}
            onChange={(engine) => onChange({ engine })}
          />
          <FacetSelect
            label={t.quantFilterAria}
            allLabel={t.allQuants}
            formatAllLabel={t.allOptionLabel}
            formatTriggerMeta={t.allTriggerMeta}
            value={state.quant}
            options={localizedQuantOptions}
            onChange={(quant) => onChange({ quant })}
          />
          <FacetSelect
            label={t.suiteFilterAria}
            allLabel={t.allSuites}
            formatAllLabel={t.allOptionLabel}
            formatTriggerMeta={t.allTriggerMeta}
            value={state.suite}
            options={localizedSuiteOptions}
            onChange={(suite) => onChange({ suite })}
          />
          <div className="inline-flex items-center gap-rel-tight sm:ms-auto">
            <label
              htmlFor={groupTriggerId}
              className="cursor-pointer font-mono text-[11px] tracking-[0.08em] text-ink-3"
            >
              {t.groupLabel}
            </label>
            <DropdownSelect
              id={groupTriggerId}
              ariaLabel={t.groupAria}
              value={state.group}
              active={state.group !== "auto"}
              align="end"
              options={GROUP_OPTIONS.map((group) => ({
                value: group,
                label: t.groupByLabels[group],
              }))}
              onChange={(group) => onChange({ group: group as GroupBy })}
              triggerClassName="min-w-[104px]"
              menuClassName="min-w-[144px]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-xs">
          <div className="flex items-center gap-1">
            <span className="me-1 text-[11px] tracking-[0.08em] text-ink-3">{t.platformLabel}</span>
            {platformChips.map(([val, label]) => (
              <button
                key={val}
                type="button"
                aria-pressed={state.platform === val}
                onClick={() => onChange({ platform: val })}
                className={`${state.platform === val ? CHIP_ACTIVE : CHIP_IDLE} inline-flex items-center gap-rel-atomic`}
              >
                {val !== "all" ? <PlatformLogo platform={val} /> : null}
                <span>{label}</span>
              </button>
            ))}
          </div>

          <Divider />

          <div className="flex items-center gap-1">
            <span className="me-1 text-[11px] tracking-[0.08em] text-ink-3">{t.reasoningLabel}</span>
            {reasoningChips.map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                aria-pressed={state.reasoning === mode}
                onClick={() => onChange({ reasoning: mode })}
                className={state.reasoning === mode ? CHIP_ACTIVE : CHIP_IDLE}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

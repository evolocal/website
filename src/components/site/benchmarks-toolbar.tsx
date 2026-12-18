"use client";

import { ArrowDown, ArrowUp, ArrowUpRight, Search } from "lucide-react";
import Link from "next/link";
import { useId } from "react";

import { PlatformLogo } from "@/components/site/benchmarks-model-cells";
import { DropdownSelect, type DropdownSelectOption } from "@/components/ui/dropdown-select";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { formatHardwareDisplay, getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { formatSuiteOptionLabel } from "@/lib/i18n/messages/benchmarks-os-ops";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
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
  "cursor-pointer bg-seal-tint px-inset-control-compact-x py-inset-control-compact-y text-ink transition-colors duration-150";
const CHIP_IDLE =
  "cursor-pointer px-inset-control-compact-x py-inset-control-compact-y text-ink-3 transition-colors duration-150 hover:text-ink";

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

interface BenchmarksToolbarProps {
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
  return <span aria-hidden="true" className="hidden h-3.5 w-px bg-rule sm:inline-block" />;
}

export function BenchmarksToolbar({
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
  const groupTriggerId = useId();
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

  return (
    <div className="space-y-rel-group pt-rel-cluster">
      <div className="flex flex-wrap items-center gap-rel-tight">
        <div className="relative min-w-[240px] flex-1">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
            strokeWidth={1.5}
          />
          <input
            type="search"
            aria-label={t.searchAria}
            value={state.query}
            onChange={(e) => onChange({ query: e.target.value })}
            placeholder={t.searchPlaceholder}
            className="h-9 w-full border border-ink bg-transparent pl-9 pr-3 text-sm text-ink placeholder:text-ink-3 focus:outline-2 focus:outline-offset-0 focus:outline-seal"
          />
        </div>
        <Link
          href={asRoute(localizePath("/me", locale))}
          className="inline-flex h-9 shrink-0 items-center gap-rel-atomic border border-ink bg-ink px-inset-control-x font-mono text-xs text-paper no-underline transition-colors duration-100 hover:bg-transparent hover:text-ink"
        >
          {t.manageSubmissions}
          <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.5} />
        </Link>
      </div>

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
        <div className="inline-flex items-center gap-rel-tight sm:ml-auto">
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

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 font-mono text-xs">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div className="flex items-center gap-1">
            <span className="mr-1 text-[11px] tracking-[0.08em] text-ink-3">{t.platformLabel}</span>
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
            <span className="mr-1 text-[11px] tracking-[0.08em] text-ink-3">{t.reasoningLabel}</span>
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

        <div className="flex flex-wrap items-center gap-1">
          <span className="mr-1 text-[11px] tracking-[0.08em] text-ink-3">{t.sortLabel}</span>
          {sortKeys.map((key) => {
            const label = t.sortLabels[key];
            const active = state.sort === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                aria-label={active ? t.sortActiveAria(label, state.dir) : label}
                onClick={() => onSort(key)}
                className={`${active ? CHIP_ACTIVE : CHIP_IDLE} inline-flex items-center gap-1`}
              >
                {label}
                {active && <DirIcon aria-hidden="true" className="h-3 w-3" strokeWidth={1.5} />}
              </button>
            );
          })}
          {hasFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="ml-2 cursor-pointer text-seal underline-offset-4 hover:underline"
            >
              {t.reset}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

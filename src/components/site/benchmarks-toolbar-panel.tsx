"use client";

import { ArrowDown, ArrowUp } from "lucide-react";
import { useId } from "react";

import { PlatformLogo } from "@/components/site/benchmarks-model-cells";
import { DropdownSelect, type DropdownSelectOption } from "@/components/ui/dropdown-select";
import { IconButton } from "@/components/ui/icon-button";
import type { Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay, getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { formatSuiteOptionLabel } from "@/lib/i18n/messages/benchmarks-os-ops";
import {
  AGENT_INTERACTION_SUITE,
  formatAgentName,
  formatContextTier,
} from "@/modules/community/agent-interaction";
import type { FacetOption, GroupBy } from "@/modules/community/benchmark-dimensions";
import type {
  PlatformFilter,
  ReasoningFilter,
  SortKey,
  TuningFilter,
} from "@/modules/community/benchmark-rows";
import type { BenchmarkViewState } from "@/modules/community/benchmark-url-state";

const CHIP_ACTIVE =
  "cursor-pointer bg-surface-selected px-inset-control-compact-x py-inset-control-compact-y text-ink transition-colors duration-150";
const CHIP_IDLE =
  "cursor-pointer px-inset-control-compact-x py-inset-control-compact-y text-ink-3 transition-colors duration-150 hover:bg-surface-hover hover:text-ink";

const GROUP_OPTIONS: readonly GroupBy[] = ["auto", "model", "hardware", "engine", "quant", "none"];

export interface ActiveFacetChip {
  key: string;
  label: string;
  onRemove: () => void;
}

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
  if (options.length === 0 && value === "all") return null;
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

function Divider() {
  return <span aria-hidden="true" className="hidden h-4 w-px bg-rule sm:inline-block" />;
}

export function buildActiveFacets({
  state,
  onChange,
  localizedHardwareOptions,
  engineOptions,
  localizedQuantOptions,
  localizedSuiteOptions,
  agentOptions = [],
  contextTierOptions = [],
  locale,
}: {
  state: BenchmarkViewState;
  onChange: (patch: Partial<BenchmarkViewState>) => void;
  localizedHardwareOptions: readonly FacetOption[];
  engineOptions: readonly FacetOption[];
  localizedQuantOptions: readonly FacetOption[];
  localizedSuiteOptions: readonly FacetOption[];
  agentOptions?: readonly FacetOption[];
  contextTierOptions?: readonly FacetOption[];
  locale: Locale;
}): ActiveFacetChip[] {
  const messages = getBenchmarksMessages(locale);
  const t = messages.toolbar;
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
  if (state.agent !== "all") {
    const agentKey = state.agent.trim().toLowerCase();
    const matched = agentOptions.find((option) => option.key === agentKey);
    activeFacets.push({
      key: "agent",
      label: `${t.agentLabel}: ${matched?.label ?? formatAgentName(state.agent)}`,
      onRemove: () => onChange({ agent: "all" }),
    });
  }
  if (state.contextTier !== "all") {
    const matched = contextTierOptions.find((option) => option.key === state.contextTier);
    const parsedNum = Number(state.contextTier);
    const fallbackLabel = Number.isFinite(parsedNum)
      ? (formatContextTier(parsedNum) ?? state.contextTier)
      : state.contextTier;
    activeFacets.push({
      key: "contextTier",
      label: `${t.contextTierLabel}: ${matched?.label ?? fallbackLabel}`,
      onRemove: () => onChange({ contextTier: "all" }),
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
  if (state.tuning !== "all") {
    const val = state.tuning === "exact" ? t.tuningExact : t.tuningTuned;
    activeFacets.push({
      key: "tuning",
      label: `${t.tuningLabel}: ${val}`,
      onRemove: () => onChange({ tuning: "all" }),
    });
  }

  return activeFacets;
}

export function BenchmarksFilterPanel({
  id,
  open,
  state,
  sortKeys,
  onChange,
  onSort,
  localizedHardwareOptions,
  engineOptions,
  localizedQuantOptions,
  localizedSuiteOptions,
  agentOptions = [],
  contextTierOptions = [],
  locale,
}: {
  id: string;
  open: boolean;
  state: BenchmarkViewState;
  sortKeys: readonly SortKey[];
  onChange: (patch: Partial<BenchmarkViewState>) => void;
  onSort: (key: SortKey) => void;
  localizedHardwareOptions: FacetOption[];
  engineOptions: FacetOption[];
  localizedQuantOptions: FacetOption[];
  localizedSuiteOptions: FacetOption[];
  agentOptions?: FacetOption[];
  contextTierOptions?: FacetOption[];
  locale: Locale;
}) {
  const t = getBenchmarksMessages(locale).toolbar;
  const groupTriggerId = useId();
  const sortTriggerId = useId();
  const DirIcon = state.dir === "asc" ? ArrowUp : ArrowDown;
  const showAgentFilters =
    state.suite === AGENT_INTERACTION_SUITE ||
    agentOptions.length > 0 ||
    state.agent !== "all" ||
    state.contextTier !== "all";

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
  const tuningChips: readonly (readonly [TuningFilter, string])[] = [
    ["all", t.tuningAll],
    ["tuned", t.tuningTuned],
    ["exact", t.tuningExact],
  ];

  return (
    <div
      id={id}
      hidden={!open}
      className={open ? "space-y-rel-group border-t border-rule py-inset-nested-sm" : "hidden"}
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
        {showAgentFilters && (
          <>
            <FacetSelect
              label={t.agentFilterAria}
              allLabel={t.allAgents}
              formatAllLabel={t.allOptionLabel}
              formatTriggerMeta={t.allTriggerMeta}
              formatMissingValue={formatAgentName}
              value={state.agent}
              options={agentOptions}
              onChange={(agent) => onChange({ agent })}
            />
            <FacetSelect
              label={t.contextTierFilterAria}
              allLabel={t.allContextTiers}
              formatAllLabel={t.allOptionLabel}
              formatTriggerMeta={t.allTriggerMeta}
              formatMissingValue={(val) => {
                const n = Number(val);
                return Number.isFinite(n) ? (formatContextTier(n) ?? val) : val;
              }}
              value={state.contextTier}
              options={contextTierOptions}
              onChange={(contextTier) => onChange({ contextTier })}
            />
          </>
        )}
        <div className="inline-flex flex-wrap items-center gap-rel-group sm:ms-auto">
          <div className="hidden items-center gap-rel-tight @min-[64rem]:inline-flex">
            <label
              htmlFor={sortTriggerId}
              className="cursor-pointer font-mono text-[11px] tracking-[0.08em] text-ink-3"
            >
              {t.sortLabel}
            </label>
            <div className="inline-flex items-center gap-rel-atomic">
              <DropdownSelect
                id={sortTriggerId}
                ariaLabel={t.sortLabel}
                value={state.sort}
                active={state.sort !== "pass_rate"}
                align="end"
                options={sortKeys.map((key) => ({
                  value: key,
                  label: t.sortLabels[key],
                }))}
                onChange={(nextSort) => {
                  const matched = sortKeys.find((key) => key === nextSort);
                  if (matched) onSort(matched);
                }}
                triggerClassName="min-w-[112px]"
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
          </div>

          <div className="inline-flex items-center gap-rel-tight">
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
              onChange={(nextGroup) => {
                const matched = GROUP_OPTIONS.find((item) => item === nextGroup);
                if (matched) onChange({ group: matched });
              }}
              triggerClassName="min-w-[104px]"
              menuClassName="min-w-[144px]"
            />
          </div>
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

        <Divider />

        <div className="flex items-center gap-1" data-tuning-filter-group="true">
          <span className="me-1 text-[11px] tracking-[0.08em] text-ink-3">{t.tuningLabel}</span>
          {tuningChips.map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              data-tuning-filter={mode}
              aria-pressed={state.tuning === mode}
              onClick={() => onChange({ tuning: mode })}
              className={state.tuning === mode ? CHIP_ACTIVE : CHIP_IDLE}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

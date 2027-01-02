"use client";

import { ArrowDown, ArrowUp, ChevronDown, Search, SlidersHorizontal } from "lucide-react";
import { useState } from "react";

import { Input } from "@/components/ui/forms";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay, getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksAgentInteractionMessages } from "@/lib/i18n/messages/benchmarks-agent-interaction";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { cn } from "@/lib/utils";
import {
  formatAgentName,
  formatContextTier,
  isAgentSortKey,
  KNOWN_AGENTS,
  KNOWN_CONTEXT_TIERS,
  scenarioFacetOptions,
} from "@/modules/community/agent-interaction";
import type { FacetOption } from "@/modules/community/benchmark-dimensions";
import { MEMORY_BUCKETS } from "@/modules/community/benchmark-hardware-taxonomy";
import {
  ASCENDING_FIRST,
  type HardwareOption,
  type PlatformFilter,
  type ReasoningFilter,
  type TuningFilter,
} from "@/modules/community/benchmark-rows";
import {
  BENCHMARK_TRACK_SPECS,
  PROVENANCE_SCOPES,
  type ScoredTrackSlug,
} from "@/modules/community/benchmark-tracks";
import {
  hasActiveTrackFilters,
  type TrackViewState,
} from "@/modules/community/benchmark-track-url";

const SEG_BTN =
  "inline-flex max-sm:min-h-11 cursor-pointer items-center justify-center border-e border-rule px-3 py-0 font-mono text-xs leading-4 transition-colors last:border-e-0";

export function BenchmarksTrackControls({
  track,
  state,
  onChange,
  onReset,
  hardwareOptions,
  engineOptions,
  quantOptions,
  scenarioOptions,
  isCapabilityMode,
  locale = DEFAULT_LOCALE,
}: {
  track: ScoredTrackSlug;
  state: TrackViewState;
  onChange: (patch: Partial<TrackViewState>) => void;
  onReset: () => void;
  hardwareOptions: readonly HardwareOption[];
  engineOptions: readonly FacetOption[];
  quantOptions: readonly FacetOption[];
  scenarioOptions?: readonly FacetOption[];
  isCapabilityMode: boolean;
  locale?: Locale;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const hub = getBenchmarksHubMessages(locale);
  const t = hub.controls;
  const legacyT = getBenchmarksMessages(locale).toolbar;
  const agentT = getBenchmarksAgentInteractionMessages(locale);
  const spec = BENCHMARK_TRACK_SPECS[track];
  const hasFilters = hasActiveTrackFilters(track, state);
  const isAgent = track === "agent";
  const resolvedScenarioOptions = scenarioOptions ?? scenarioFacetOptions([], locale, true);

  const selectedHwValue =
    state.memoryBucket !== "all"
      ? `mem:${state.memoryBucket}`
      : state.hardware !== "all"
        ? `hw:${state.hardware}`
        : "all";

  const handleHardwareLensChange = (raw: string) => {
    if (raw === "all") {
      onChange({ hardware: "all", memoryBucket: "all" });
    } else if (raw.startsWith("mem:")) {
      const candidate = raw.slice(4);
      const bucket = MEMORY_BUCKETS.find((b) => b === candidate);
      if (bucket) {
        onChange({ hardware: "all", memoryBucket: bucket });
      }
    } else if (raw.startsWith("hw:")) {
      onChange({ hardware: raw.slice(3), memoryBucket: "all" });
    }
  };

  const handleSortSelectChange = (raw: string) => {
    const matched = spec.sortKeys.find((k) => k === raw);
    if (!matched) return;
    onChange({
      sort: matched,
      dir: ASCENDING_FIRST.has(matched) ? "asc" : "desc",
    });
  };

  const reasoningOptions: readonly (readonly [ReasoningFilter, string])[] = [
    ["all", legacyT.reasoningAll],
    ["on", legacyT.reasoningOn],
    ["off", legacyT.reasoningOff],
  ];
  const tuningOptions: readonly (readonly [TuningFilter, string])[] = [
    ["all", legacyT.tuningAll],
    ["tuned", legacyT.tuningTuned],
    ["exact", legacyT.tuningExact],
  ];
  const platformOptions: readonly (readonly [PlatformFilter, string])[] = [
    ["all", legacyT.platformAll],
    ["huggingface", "HF"],
    ["modelscope", "ModelScope"],
  ];

  const activeLensLabel =
    state.memoryBucket !== "all"
      ? t.memoryBuckets[state.memoryBucket]
      : formatHardwareDisplay(
          state.hardware,
          hardwareOptions.find((h) => h.key === state.hardware)?.label,
          locale,
        );

  const extraFilterCount = [
    state.engine !== "all",
    state.quant !== "all",
    state.platform !== "all",
    state.reasoning !== "all",
    state.tuning !== "all",
  ].filter(Boolean).length;

  return (
    <div className="@container space-y-3 border-b border-rule-strong pb-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={t.hardwareLensLabel}
            data-hardware-lens="true"
            value={selectedHwValue}
            onChange={(event) => handleHardwareLensChange(event.target.value)}
            className="h-9 max-sm:min-h-11 max-w-[280px] cursor-pointer border border-ink bg-paper px-3 font-mono text-xs text-ink"
          >
            <option value="all">{t.allHardwareOption}</option>
            {hardwareOptions.length > 0 && (
              <optgroup label={t.devicesOptGroup}>
                {hardwareOptions.map((opt) => (
                  <option key={opt.key} value={`hw:${opt.key}`}>
                    {formatHardwareDisplay(opt.key, opt.label, locale)} ({opt.count})
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label={t.memoryOptGroup}>
              {MEMORY_BUCKETS.filter((b) => b !== "all").map((bucket) => (
                <option key={bucket} value={`mem:${bucket}`}>
                  {t.memoryBuckets[bucket]}
                </option>
              ))}
            </optgroup>
          </select>

          <div
            role="group"
            aria-label={t.provenanceAria}
            data-provenance-toggle="true"
            className="inline-flex min-h-9 max-sm:min-h-11 items-stretch border border-rule-strong"
          >
            {PROVENANCE_SCOPES.map((scope) => (
              <button
                key={scope}
                type="button"
                aria-pressed={state.source === scope}
                onClick={() => onChange({ source: scope })}
                className={cn(
                  SEG_BTN,
                  state.source === scope
                    ? "bg-surface-selected text-seal"
                    : "text-ink-2 hover:bg-surface-hover hover:text-ink",
                )}
              >
                <span className="optical-trim">{t.provenanceLabels[scope]}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 sm:w-[312px] sm:flex-none">
            <Search
              aria-hidden="true"
              size={14}
              strokeWidth={1.5}
              className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-3"
            />
            <Input
              controlSize="sm"
              type="search"
              aria-label={legacyT.searchAria}
              value={state.query}
              onChange={(event) => onChange({ query: event.target.value })}
              placeholder={t.searchPlaceholder}
              className="h-9 max-sm:min-h-11 border-rule-strong ps-8 pe-3 font-mono text-xs leading-4"
            />
          </div>

          <div
            role="group"
            aria-label={t.viewModeAria}
            data-view-mode-toggle="true"
            className="inline-flex min-h-9 max-sm:min-h-11 items-stretch border border-rule-strong"
          >
            {spec.supportedViews.map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={state.view === mode}
                onClick={() => onChange({ view: mode })}
                className={cn(
                  SEG_BTN,
                  state.view === mode
                    ? "bg-surface-selected text-seal"
                    : "text-ink-2 hover:bg-surface-hover hover:text-ink",
                )}
              >
                <span className="optical-trim">{t.viewModeLabels[mode]}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((prev) => !prev)}
            className={cn(
              "inline-flex h-9 max-sm:min-h-11 cursor-pointer items-center gap-2 border px-3 font-mono text-xs leading-4 transition-colors",
              moreOpen || extraFilterCount > 0
                ? "border-seal bg-surface-selected text-seal"
                : "border-rule-strong text-ink-2 hover:border-ink hover:text-ink",
            )}
          >
            <SlidersHorizontal size={13} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
            <span className="optical-trim">
              {t.moreFilters}
              {extraFilterCount > 0 ? ` (${extraFilterCount})` : ""}
            </span>
          </button>

          {hasFilters && (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex h-9 max-sm:min-h-11 cursor-pointer items-center px-2 font-mono text-xs leading-4 text-seal hover:underline"
            >
              <span className="optical-trim">{t.resetAll}</span>
            </button>
          )}
        </div>
      </div>

      {state.view === "table" && spec.sortKeys.length > 1 && (
        <div
          data-mobile-sort-bar="true"
          className="flex flex-wrap items-center gap-2 @min-[60rem]:hidden"
        >
          <span className="font-mono text-xs text-ink-3">{legacyT.sortLabel}</span>
          <select
            aria-label={t.sortSelectAria}
            value={state.sort}
            onChange={(event) => handleSortSelectChange(event.target.value)}
            className="min-h-11 flex-1 cursor-pointer border border-rule-strong bg-paper px-3 font-mono text-xs text-ink"
          >
            {spec.sortKeys.map((key) => (
              <option key={key} value={key}>
                {isAgent && isAgentSortKey(key) ? agentT.sortLabels[key] : legacyT.sortLabels[key]}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-label={t.sortDirToggleAria(state.dir)}
            onClick={() => onChange({ dir: state.dir === "desc" ? "asc" : "desc" })}
            className="inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1 border border-rule-strong bg-paper px-3 font-mono text-xs text-ink hover:border-ink"
          >
            {state.dir === "asc" ? (
              <ArrowUp size={13} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <ArrowDown size={13} strokeWidth={1.5} aria-hidden="true" />
            )}
            <span>{state.dir === "asc" ? t.sortAscShort : t.sortDescShort}</span>
          </button>
        </div>
      )}

      {isAgent && (
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <div className="inline-flex min-h-8 max-sm:min-h-11 items-stretch border border-rule-strong">
            <button
              type="button"
              aria-pressed={state.agent === "all"}
              onClick={() => onChange({ agent: "all" })}
              className={cn(
                SEG_BTN,
                state.agent === "all" ? "bg-surface-selected text-seal" : "text-ink-2 hover:text-ink",
              )}
            >
              <span className="optical-trim">{t.allAgents}</span>
            </button>
            {KNOWN_AGENTS.map((ag) => (
              <button
                key={ag.id}
                type="button"
                aria-pressed={state.agent === ag.id}
                onClick={() => onChange({ agent: ag.id })}
                className={cn(
                  SEG_BTN,
                  state.agent === ag.id
                    ? "bg-surface-selected text-seal"
                    : "text-ink-2 hover:text-ink",
                )}
              >
                <span className="optical-trim">{formatAgentName(ag.id)}</span>
              </button>
            ))}
          </div>

          <div className="inline-flex min-h-8 max-sm:min-h-11 items-stretch border border-rule-strong">
            <button
              type="button"
              aria-pressed={state.contextTier === "all"}
              onClick={() => onChange({ contextTier: "all" })}
              className={cn(
                SEG_BTN,
                state.contextTier === "all"
                  ? "bg-surface-selected text-seal"
                  : "text-ink-2 hover:text-ink",
              )}
            >
              <span className="optical-trim">{t.allContexts}</span>
            </button>
            {KNOWN_CONTEXT_TIERS.map((tier) => {
              const key = String(tier);
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={state.contextTier === key}
                  onClick={() => onChange({ contextTier: key })}
                  className={cn(
                    SEG_BTN,
                    state.contextTier === key
                      ? "bg-surface-selected text-seal"
                      : "text-ink-2 hover:text-ink",
                  )}
                >
                  <span className="optical-trim">{formatContextTier(tier) ?? key}</span>
                </button>
              );
            })}
          </div>

          <span className="relative inline-flex max-sm:w-full">
            <select
              aria-label={agentT.scenarioFilter.ariaLabel}
              data-scenario-filter="true"
              value={state.scenario}
              onChange={(event) => onChange({ scenario: event.target.value })}
              className={cn(
                "h-8 max-sm:min-h-11 max-sm:w-full sm:max-w-[320px] appearance-none cursor-pointer border ps-3 pe-8 font-mono text-xs leading-4 transition-colors",
                state.scenario !== "all"
                  ? "border-seal bg-surface-selected text-seal"
                  : "border-rule-strong bg-paper text-ink hover:border-ink",
              )}
            >
              <option value="all">{agentT.scenarioFilter.allScenarios}</option>
              {resolvedScenarioOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.count > 0 ? `${opt.label} (${opt.count})` : opt.label}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden="true"
              size={14}
              strokeWidth={1.5}
              className={cn(
                "pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2",
                state.scenario !== "all" ? "text-seal" : "text-ink-3",
              )}
            />
          </span>
        </div>
      )}

      {moreOpen && (
        <div className="flex flex-wrap items-center gap-3 border-t border-rule pt-3 font-mono text-xs">
          <select
            aria-label={legacyT.engineFilterAria}
            value={state.engine}
            onChange={(event) => onChange({ engine: event.target.value })}
            className="h-8 max-sm:min-h-11 cursor-pointer border border-rule-strong bg-paper px-2 text-xs text-ink"
          >
            <option value="all">{legacyT.allEngines}</option>
            {engineOptions.map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.label} ({opt.count})
              </option>
            ))}
          </select>

          <select
            aria-label={legacyT.quantFilterAria}
            value={state.quant}
            onChange={(event) => onChange({ quant: event.target.value })}
            className="h-8 max-sm:min-h-11 cursor-pointer border border-rule-strong bg-paper px-2 text-xs text-ink"
          >
            <option value="all">{legacyT.allQuants}</option>
            {quantOptions.map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.label} ({opt.count})
              </option>
            ))}
          </select>

          <div className="inline-flex min-h-8 max-sm:min-h-11 items-stretch border border-rule-strong">
            {reasoningOptions.map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                aria-pressed={state.reasoning === val}
                onClick={() => onChange({ reasoning: val })}
                className={cn(
                  SEG_BTN,
                  state.reasoning === val ? "bg-surface-selected text-seal" : "text-ink-2",
                )}
              >
                <span className="optical-trim">
                  {val === "all" ? `${legacyT.reasoningLabel}: ${lbl}` : lbl}
                </span>
              </button>
            ))}
          </div>

          <div className="inline-flex min-h-8 max-sm:min-h-11 items-stretch border border-rule-strong">
            {tuningOptions.map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                aria-pressed={state.tuning === val}
                onClick={() => onChange({ tuning: val })}
                className={cn(
                  SEG_BTN,
                  state.tuning === val ? "bg-surface-selected text-seal" : "text-ink-2",
                )}
              >
                <span className="optical-trim">
                  {val === "all" ? `${legacyT.tuningLabel}: ${lbl}` : lbl}
                </span>
              </button>
            ))}
          </div>

          <div className="inline-flex min-h-8 max-sm:min-h-11 items-stretch border border-rule-strong">
            {platformOptions.map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                aria-pressed={state.platform === val}
                onClick={() => onChange({ platform: val })}
                className={cn(
                  SEG_BTN,
                  state.platform === val ? "bg-surface-selected text-seal" : "text-ink-2",
                )}
              >
                <span className="optical-trim">
                  {val === "all" ? `${legacyT.platformLabel}: ${lbl}` : lbl}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-ink-3">
        <span>
          <strong className="font-normal text-ink">
            {isCapabilityMode ? t.capabilityLensNote : t.hardwareLensNote(activeLensLabel)}
          </strong>{" "}
          · {t.provenanceNote[state.source]}
        </span>
        <span>{t.interactionHint}</span>
      </div>
    </div>
  );
}

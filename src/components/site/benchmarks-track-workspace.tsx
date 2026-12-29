"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";

import { BenchmarksCompareTray } from "@/components/site/benchmarks-compare-tray";
import { BenchmarksDossierDrawer } from "@/components/site/benchmarks-dossier-drawer";
import { BenchmarksMatrixView } from "@/components/site/benchmarks-matrix-view";
import { BenchmarksParetoChart } from "@/components/site/benchmarks-pareto-chart";
import {
  BenchmarksShell,
  type BenchmarksHubViewProps,
} from "@/components/site/benchmarks-shell";
import { BenchmarksTrackControls } from "@/components/site/benchmarks-track-controls";
import { BenchmarksTrackKpiStrip } from "@/components/site/benchmarks-track-kpi";
import { BenchmarksTrackTable } from "@/components/site/benchmarks-track-table";
import { ModelSecurityBanner } from "@/components/site/model-security-banner";
import { useBenchmarkCompare } from "@/components/site/use-benchmark-compare";
import { useBenchmarkData } from "@/components/site/use-benchmark-data";
import { SearchParamsSync } from "@/components/ui/search-params-sync";
import { DEFAULT_LOCALE } from "@/lib/i18n/config";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { facetOptions } from "@/modules/community/benchmark-dimensions";
import {
  ASCENDING_FIRST,
  hardwareOptions,
  type SortKey,
} from "@/modules/community/benchmark-rows";
import type { ScoredTrackSlug } from "@/modules/community/benchmark-tracks";
import {
  defaultTrackViewState,
  parseTrackViewState,
  serializeTrackViewState,
  type TrackViewState,
} from "@/modules/community/benchmark-track-url";
import {
  buildUnifiedDataset,
  lookupRowByKey,
  rowsForScope,
  selectTrackEntries,
  type RankedTrackEntry,
  type UnifiedBenchmarkRow,
} from "@/modules/community/benchmark-unified";
import { findBlockedQueryAdvisory } from "@/modules/community/model-security";

type BenchmarksTrackWorkspaceProps = BenchmarksHubViewProps & {
  track: ScoredTrackSlug;
};

export function BenchmarksTrackWorkspace({
  track,
  officialBenchmarks = [],
  artifactMeta = {},
  officialCatalogSha256 = null,
  securityPolicy: initialSecurityPolicy = null,
  locale = DEFAULT_LOCALE,
}: BenchmarksTrackWorkspaceProps) {
  const t = getBenchmarksHubMessages(locale);
  const trackCopy = t.tracks[track];
  const [state, setState] = useState<TrackViewState>(defaultTrackViewState(track));
  const [hydrated, setHydrated] = useState(false);
  const hydratedRef = useRef(false);

  const handleQueryString = useCallback(
    (queryString: string) => {
      if (hydratedRef.current) return;
      hydratedRef.current = true;
      setState(parseTrackViewState(track, queryString));
      setHydrated(true);
    },
    [track, setState],
  );

  const update = useCallback(
    (patch: Partial<TrackViewState>) => {
      setState((prev) => ({ ...prev, ...patch }));
    },
    [setState],
  );

  useEffect(() => {
    if (!hydrated) return;
    const qs = serializeTrackViewState(track, state);
    const next = `${window.location.pathname}${qs ? `?${qs}` : ""}`;
    const current = `${window.location.pathname}${window.location.search}`;
    if (next !== current) {
      window.history.replaceState(null, "", next);
    }
  }, [hydrated, track, state]);

  const {
    official,
    artifactMeta: meta,
    securityPolicy,
    community,
    status,
  } = useBenchmarkData(officialBenchmarks, artifactMeta, {
    initialCatalogSha256: officialCatalogSha256,
    initialSecurityPolicy,
    loadCommunity: true,
  });

  const activePolicy = securityPolicy ?? initialSecurityPolicy ?? null;
  const deferredQuery = useDeferredValue(state.query);
  const effectiveState = useMemo(
    () => ({ ...state, query: deferredQuery }),
    [state, deferredQuery],
  );

  const dataset = useMemo(
    () =>
      buildUnifiedDataset({
        official,
        aggregates: community.aggregates,
        submissions: community.submissions,
        artifactMeta: meta,
        securityPolicy: activePolicy,
      }),
    [official, community, meta, activePolicy],
  );

  const scopeRows = useMemo(
    () => rowsForScope(dataset, track, state.source),
    [dataset, track, state.source],
  );

  const facetOpts = useMemo(
    () => ({
      hardware: hardwareOptions(scopeRows, dataset.hwIndex),
      engine: facetOptions(scopeRows, "engine"),
      quant: facetOptions(scopeRows, "quant"),
    }),
    [scopeRows, dataset.hwIndex],
  );

  const { entries, flatRows, isCapabilityMode } = useMemo(
    () => selectTrackEntries(dataset, track, effectiveState),
    [dataset, track, effectiveState],
  );

  const blockedQueryAdvisory = useMemo(
    () => findBlockedQueryAdvisory(deferredQuery, activePolicy, dataset.blocked),
    [deferredQuery, activePolicy, dataset.blocked],
  );

  const rowsByKey = useMemo(() => {
    const map = new Map<string, UnifiedBenchmarkRow>();
    for (const row of dataset.allUnified) map.set(row.key, row);
    return map;
  }, [dataset.allUnified]);

  const activeRow = useMemo(
    () => lookupRowByKey(dataset, state.runKey),
    [dataset, state.runKey],
  );

  const activeOtherConfigs = useMemo(() => {
    if (!activeRow) return [];
    return dataset.unifiedByTrack[track].filter(
      (r) => r.artifactId === activeRow.artifactId && r.key !== activeRow.key,
    );
  }, [activeRow, dataset.unifiedByTrack, track]);

  const compare = useBenchmarkCompare();

  const onSort = useCallback(
    (key: SortKey) => {
      update(
        key === state.sort
          ? { dir: state.dir === "desc" ? "asc" : "desc" }
          : { sort: key, dir: ASCENDING_FIRST.has(key) ? "asc" : "desc" },
      );
    },
    [state.sort, state.dir, update],
  );

  const onSelectEntry = useCallback(
    (entry: RankedTrackEntry) => {
      update({ runKey: entry.row.key });
    },
    [update],
  );

  const trackCounts = useMemo(
    () => ({
      core: dataset.unifiedByTrack.core.length,
      vision: dataset.unifiedByTrack.vision.length,
      "os-ops": dataset.unifiedByTrack["os-ops"].length,
      agent: dataset.unifiedByTrack.agent.length,
    }),
    [dataset.unifiedByTrack],
  );

  return (
    <BenchmarksShell
      active={track}
      locale={locale}
      counts={{
        official: dataset.officialTotalCount,
        community: dataset.communityTotalCount,
        byTrack: trackCounts,
        syncing: status === "loading",
      }}
    >
      <SearchParamsSync onChange={handleQueryString} />

      <div className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="token-label text-ink-3">{trackCopy.code}</p>
            <h2 className="mt-1 text-2xl font-normal tracking-[-0.02em] text-ink">
              {trackCopy.title}
            </h2>
            <p className="mt-1 max-w-[72ch] text-sm text-ink-2">{trackCopy.tagline}</p>
          </div>
          <span className="font-mono text-xs tabular-nums text-ink-3">
            {t.controls.countSummary(entries.length, scopeRows.length, isCapabilityMode)}
          </span>
        </div>

        <BenchmarksTrackKpiStrip track={track} rows={flatRows} locale={locale} />

        <BenchmarksTrackControls
          track={track}
          state={state}
          onChange={update}
          onReset={() => setState(defaultTrackViewState(track))}
          hardwareOptions={facetOpts.hardware}
          engineOptions={facetOpts.engine}
          quantOptions={facetOpts.quant}
          isCapabilityMode={isCapabilityMode}
          locale={locale}
        />

        {blockedQueryAdvisory && (
          <ModelSecurityBanner advisory={blockedQueryAdvisory} locale={locale} />
        )}

        {entries.length === 0 ? (
          <div className="border-y border-rule py-10 text-sm text-ink-2">
            {trackCopy.empty}
            <button
              type="button"
              onClick={() => setState(defaultTrackViewState(track))}
              className="ms-2 cursor-pointer text-seal hover:underline"
            >
              {t.controls.resetAll}
            </button>
          </div>
        ) : state.view === "pareto" ? (
          <BenchmarksParetoChart
            track={track}
            entries={entries}
            onSelectEntry={onSelectEntry}
            locale={locale}
          />
        ) : state.view === "matrix" ? (
          <BenchmarksMatrixView
            track={track}
            entries={entries}
            onSelectEntry={onSelectEntry}
            locale={locale}
          />
        ) : (
          <BenchmarksTrackTable
            track={track}
            entries={entries}
            sort={{ key: state.sort, dir: state.dir }}
            onSort={onSort}
            activeRunKey={state.runKey}
            onSelectEntry={onSelectEntry}
            comparedKeys={compare.keys}
            onToggleCompare={compare.toggle}
            locale={locale}
          />
        )}
      </div>

      <BenchmarksDossierDrawer
        row={activeRow}
        otherConfigs={activeOtherConfigs}
        onSelectOther={(next) => update({ runKey: next.key })}
        onClose={() => update({ runKey: null })}
        isCompared={activeRow ? compare.has(activeRow.key) : false}
        onToggleCompare={compare.toggle}
        securityPolicy={activePolicy}
        locale={locale}
      />

      <BenchmarksCompareTray rowsByKey={rowsByKey} locale={locale} />
    </BenchmarksShell>
  );
}

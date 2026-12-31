"use client";

import Link from "next/link";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";

import { BenchmarksCompareTray } from "@/components/site/benchmarks-compare-tray";
import { BenchmarksDossierDrawer } from "@/components/site/benchmarks-dossier-drawer";
import { EngineInline } from "@/components/site/benchmarks-engine-logo";
import { ModelIdentity } from "@/components/site/benchmarks-model-cells";
import {
  BenchmarksModelPicker,
  BenchmarksModelRuns,
  defaultDirForModelSort,
  MODEL_SORT_KEYS,
  type ModelPickerEntry,
  type ModelSortKey,
} from "@/components/site/benchmarks-model-runs";
import {
  BenchmarksShell,
  type BenchmarksHubViewProps,
} from "@/components/site/benchmarks-shell";
import { useBenchmarkCompare } from "@/components/site/use-benchmark-compare";
import { useBenchmarkData } from "@/components/site/use-benchmark-data";
import { SearchParamsSync } from "@/components/ui/search-params-sync";
import { DEFAULT_LOCALE } from "@/lib/i18n/config";
import { formatHardwareDisplay } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { scrollToListTop } from "@/lib/list-return-state";
import { cn } from "@/lib/utils";
import { buildModelProfile } from "@/modules/community/benchmark-entities";
import { modelLabel, sortRows, type SortDir } from "@/modules/community/benchmark-rows";
import {
  SCORED_TRACK_SLUGS,
  type ScoredTrackSlug,
} from "@/modules/community/benchmark-tracks";
import {
  buildUnifiedDataset,
  lookupRowByKey,
} from "@/modules/community/benchmark-unified";
import { ALLOWED_PAGE_SIZES, DEFAULT_LIST_PAGE_SIZE } from "@/modules/content/contracts";
import { parseStrictPositiveInt } from "@/modules/content/filters";

interface ModelViewState {
  artifactId: string;
  query: string;
  track: ScoredTrackSlug | "all";
  sort: ModelSortKey;
  dir: SortDir;
  page: number;
  pageSize: number;
  runKey: string | null;
}

type HistoryMode = "skip" | "replace" | "push";

const DEFAULT_MODEL_STATE: ModelViewState = {
  artifactId: "",
  query: "",
  track: "all",
  sort: "pass_rate",
  dir: "desc",
  page: 1,
  pageSize: DEFAULT_LIST_PAGE_SIZE,
  runKey: null,
};

function parseModelViewState(qs: string): ModelViewState {
  const params = new URLSearchParams(qs);
  const artifactId = params.get("id")?.trim() ?? "";
  const query = params.get("q") ?? "";
  const rawTrack = params.get("track")?.trim().toLowerCase() ?? "";
  const track: ScoredTrackSlug | "all" =
    SCORED_TRACK_SLUGS.find((s) => s === rawTrack) ?? "all";
  const rawSort = params.get("sort")?.trim().toLowerCase() ?? "";
  const sort: ModelSortKey = MODEL_SORT_KEYS.find((k) => k === rawSort) ?? "pass_rate";
  const rawDir = params.get("dir")?.trim().toLowerCase();
  const dir: SortDir = rawDir === "asc" || rawDir === "desc" ? rawDir : "desc";
  const page = parseStrictPositiveInt(params.get("page")) ?? 1;
  const rawPageSize = parseStrictPositiveInt(params.get("pageSize"), 100);
  const pageSize =
    rawPageSize !== undefined && ALLOWED_PAGE_SIZES.some((s) => s === rawPageSize)
      ? rawPageSize
      : DEFAULT_LIST_PAGE_SIZE;
  const runKey = params.get("run")?.trim() || null;

  return { artifactId, query, track, sort, dir, page, pageSize, runKey };
}

function serializeModelViewState(state: ModelViewState): string {
  const params = new URLSearchParams();
  if (state.artifactId) params.set("id", state.artifactId);
  if (!state.artifactId && state.query.trim()) params.set("q", state.query);
  if (state.artifactId && state.track !== "all") params.set("track", state.track);
  if (state.artifactId && state.sort !== "pass_rate") params.set("sort", state.sort);
  if (state.artifactId && state.dir !== "desc") params.set("dir", state.dir);
  if (state.pageSize !== DEFAULT_LIST_PAGE_SIZE) params.set("pageSize", String(state.pageSize));
  if (state.page > 1) params.set("page", String(state.page));
  if (state.artifactId && state.runKey) params.set("run", state.runKey);
  return params.toString();
}

export function BenchmarksModelView({
  officialBenchmarks = [],
  artifactMeta = {},
  officialCatalogSha256 = null,
  securityPolicy: initialSecurityPolicy = null,
  locale = DEFAULT_LOCALE,
}: BenchmarksHubViewProps) {
  const hub = getBenchmarksHubMessages(locale);
  const t = hub.modelPage;
  const [state, setState] = useState<ModelViewState>(DEFAULT_MODEL_STATE);
  const [hydrated, setHydrated] = useState(false);
  const historyModeRef = useRef<HistoryMode>("skip");
  const lastSerializedRef = useRef<string | null>(null);
  const listTopRef = useRef<HTMLDivElement>(null);
  const compare = useBenchmarkCompare();

  const handleQueryString = useCallback(
    (qs: string) => {
      const normalized = qs.replace(/^\?/, "");
      if (lastSerializedRef.current === normalized && hydrated) return;
      const parsed = parseModelViewState(normalized);
      historyModeRef.current = "skip";
      lastSerializedRef.current = serializeModelViewState(parsed);
      setState(parsed);
      setHydrated(true);
    },
    [hydrated],
  );

  useEffect(() => {
    const onPopState = () => {
      const qs = window.location.search.replace(/^\?/, "");
      const parsed = parseModelViewState(qs);
      historyModeRef.current = "skip";
      lastSerializedRef.current = serializeModelViewState(parsed);
      setState(parsed);
      setHydrated(true);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const mode = historyModeRef.current;
    const qs = serializeModelViewState(state);
    lastSerializedRef.current = qs;
    if (mode === "skip") return;
    historyModeRef.current = "skip";
    const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}`;
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (nextUrl === currentUrl) return;
    if (mode === "push") {
      window.history.pushState(null, "", nextUrl);
    } else {
      window.history.replaceState(null, "", nextUrl);
    }
  }, [hydrated, state]);

  const updateState = useCallback(
    (patch: Partial<ModelViewState>, mode: "push" | "replace") => {
      historyModeRef.current = mode;
      setState((prev) => ({ ...prev, ...patch }));
    },
    [],
  );

  const {
    official,
    artifactMeta: meta,
    securityPolicy,
    community,
    status,
    error,
    retry,
  } = useBenchmarkData(officialBenchmarks, artifactMeta, {
    initialCatalogSha256: officialCatalogSha256,
    initialSecurityPolicy,
    loadCommunity: true,
  });

  const activePolicy = securityPolicy ?? initialSecurityPolicy ?? null;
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

  const profile = useMemo(
    () => (state.artifactId ? buildModelProfile(dataset, state.artifactId, meta[state.artifactId]) : null),
    [dataset, state.artifactId, meta],
  );

  const allModels = useMemo(() => {
    const seen = new Map<string, ModelPickerEntry>();
    for (const row of dataset.allUnified) {
      const existing = seen.get(row.artifactId);
      if (existing) {
        existing.count += 1;
      } else {
        seen.set(row.artifactId, {
          id: row.artifactId,
          title: modelLabel(row),
          quantization: row.meta?.quantization ?? "",
          publisher: row.meta?.model_publisher || row.meta?.artifact_publisher || "",
          count: 1,
        });
      }
    }
    return [...seen.values()].sort(
      (a, b) =>
        b.count - a.count || a.title.localeCompare(b.title) || a.id.localeCompare(b.id),
    );
  }, [dataset.allUnified]);

  const deferredQuery = useDeferredValue(state.query);
  const filteredModels = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return allModels;
    return allModels.filter((item) =>
      [item.title, item.id, item.quantization, item.publisher].some((field) =>
        field.toLowerCase().includes(q),
      ),
    );
  }, [allModels, deferredQuery]);

  const detailRows = useMemo(() => {
    if (!profile) return [];
    const base =
      state.track === "all"
        ? profile.allRows
        : profile.allRows.filter((row) => row.track === state.track);
    return sortRows(base, { key: state.sort, dir: state.dir });
  }, [profile, state.track, state.sort, state.dir]);

  const activeRow = useMemo(
    () => lookupRowByKey(dataset, state.runKey),
    [dataset, state.runKey],
  );

  const handleSort = (key: ModelSortKey) => {
    if (key === state.sort) {
      updateState({ dir: state.dir === "desc" ? "asc" : "desc", page: 1 }, "replace");
    } else {
      updateState({ sort: key, dir: defaultDirForModelSort(key), page: 1 }, "replace");
    }
  };

  return (
    <BenchmarksShell
      active="models"
      locale={locale}
      communityError={status === "error" ? (error ?? "") : null}
      onRetry={retry}
      counts={{
        official: dataset.officialTotalCount,
        community: dataset.communityTotalCount,
        syncing: status === "loading",
      }}
    >
      <SearchParamsSync onChange={handleQueryString} />

      {!profile ? (
        <div className="space-y-5">
          <div>
            <h2 className="text-2xl font-normal tracking-[-0.02em] text-ink">
              {t.missingTitle}
            </h2>
            <p className="mt-1 text-sm text-ink-2">{t.missingHint}</p>
          </div>
          <div ref={listTopRef} />
          <BenchmarksModelPicker
            allCount={allModels.length}
            filtered={filteredModels}
            query={state.query}
            onQueryChange={(q) => updateState({ query: q, page: 1 }, "replace")}
            onResetQuery={() => updateState({ query: "", page: 1 }, "replace")}
            page={state.page}
            pageSize={state.pageSize}
            onPageChange={(nextPage) => {
              updateState({ page: nextPage }, "push");
              scrollToListTop(listTopRef.current);
            }}
            onPageSizeChange={(nextSize) => {
              updateState({ pageSize: nextSize, page: 1 }, "replace");
              scrollToListTop(listTopRef.current);
            }}
            syncing={status === "loading"}
            locale={locale}
          />
        </div>
      ) : (
        <div className="space-y-6">
          <header className="flex flex-wrap items-start justify-between gap-4 border-b border-rule-strong pb-4">
            <ModelIdentity
              artifactId={profile.artifactId}
              title={profile.meta?.title}
              quantization={profile.meta?.quantization}
              modelPublisher={profile.meta?.model_publisher}
              artifactPublisher={profile.meta?.artifact_publisher}
              baseModel={profile.meta?.base_model}
              sources={profile.meta?.sources}
              locale={locale}
            />
            <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-ink-3">
              <span>{t.tracksCovered(Object.keys(profile.tracks).length)}</span>
              <span>·</span>
              <span>{t.devicesCovered(profile.hardwareKeys.length)}</span>
              <span>·</span>
              <span>{t.runsCovered(profile.allRows.length)}</span>
            </div>
          </header>

          <section>
            <p className="token-label text-ink-3">{t.scorecardHeading}</p>
            <div className="mt-3 grid grid-cols-1 gap-px border border-rule-strong bg-rule sm:grid-cols-2 lg:grid-cols-4">
              {SCORED_TRACK_SLUGS.map((slug) => {
                const trackRows = profile.tracks[slug] ?? [];
                const lead = trackRows[0] ?? null;
                return (
                  <div key={slug} className="bg-paper p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-ink-3">
                        {hub.scoredTrackNames[slug]}
                      </span>
                      <Link
                        href={asRoute(localizePath(`/benchmarks/${slug}`, locale))}
                        className="font-mono text-[11px] text-seal no-underline hover:underline"
                      >
                        {t.openTrack}
                      </Link>
                    </div>
                    {lead ? (
                      <div className="mt-2">
                        <div className="font-mono text-2xl tabular-nums text-seal">
                          {lead.passRate !== null ? `${(lead.passRate * 100).toFixed(1)}%` : "—"}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1 font-mono text-xs text-ink-2">
                          <span>{lead.speed !== null ? `${lead.speed.toFixed(1)} tok/s` : "—"}</span>
                          <span>·</span>
                          <EngineInline engine={lead.engine} tone="ink-2" />
                        </div>
                        <p className="mt-1 truncate font-mono text-[11px] text-ink-3">
                          {formatHardwareDisplay(lead.hardwareKey, lead.hardwareLabel, locale)}
                        </p>
                      </div>
                    ) : (
                      <p className="mt-3 font-mono text-xs text-ink-3">{t.notTestedYet}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="space-y-3">
            <p className="token-label text-ink-3">{t.allRunsHeading}</p>
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
              <button
                type="button"
                aria-pressed={state.track === "all"}
                onClick={() => updateState({ track: "all", page: 1 }, "replace")}
                className={cn(
                  "inline-flex h-7 max-sm:min-h-11 cursor-pointer items-center border px-3 py-0 leading-4",
                  state.track === "all"
                    ? "border-seal bg-surface-selected text-seal"
                    : "border-rule-strong text-ink-2 hover:border-ink",
                )}
              >
                <span className="optical-trim">
                  {hub.hardwarePage.trackFilterAll} ({profile.allRows.length})
                </span>
              </button>
              {SCORED_TRACK_SLUGS.map((slug) => {
                const count = profile.tracks[slug]?.length ?? 0;
                if (count === 0) return null;
                return (
                  <button
                    key={slug}
                    type="button"
                    aria-pressed={state.track === slug}
                    onClick={() => updateState({ track: slug, page: 1 }, "replace")}
                    className={cn(
                      "inline-flex h-7 max-sm:min-h-11 cursor-pointer items-center border px-3 py-0 leading-4",
                      state.track === slug
                        ? "border-seal bg-surface-selected text-seal"
                        : "border-rule-strong text-ink-2 hover:border-ink",
                    )}
                  >
                    <span className="optical-trim">
                      {hub.scoredTrackNames[slug]} ({count})
                    </span>
                  </button>
                );
              })}
            </div>

            <div ref={listTopRef} />

            <BenchmarksModelRuns
              rows={detailRows}
              sortKey={state.sort}
              sortDir={state.dir}
              onSort={handleSort}
              onToggleDir={() =>
                updateState({ dir: state.dir === "desc" ? "asc" : "desc", page: 1 }, "replace")
              }
              page={state.page}
              pageSize={state.pageSize}
              onPageChange={(nextPage) => {
                updateState({ page: nextPage }, "push");
                scrollToListTop(listTopRef.current);
              }}
              onPageSizeChange={(nextSize) => {
                updateState({ pageSize: nextSize, page: 1 }, "replace");
                scrollToListTop(listTopRef.current);
              }}
              activeRunKey={state.runKey}
              onSelectRun={(key) => updateState({ runKey: key }, "push")}
              comparedKeys={compare.keys}
              onToggleCompare={compare.toggle}
              syncing={status === "loading"}
              onResetTrack={
                state.track !== "all"
                  ? () => updateState({ track: "all", page: 1 }, "replace")
                  : undefined
              }
              locale={locale}
            />
          </section>
        </div>
      )}

      <BenchmarksDossierDrawer
        row={activeRow}
        onClose={() => updateState({ runKey: null }, "replace")}
        isCompared={activeRow ? compare.has(activeRow.key) : false}
        onToggleCompare={compare.toggle}
        securityPolicy={activePolicy}
        locale={locale}
      />

      <BenchmarksCompareTray rowsByKey={dataset.rowsByKey} locale={locale} />
    </BenchmarksShell>
  );
}

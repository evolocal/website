"use client";

import { useCallback, useMemo, useState } from "react";

import { BenchmarksCompareTray } from "@/components/site/benchmarks-compare-tray";
import { BenchmarksDossierDrawer } from "@/components/site/benchmarks-dossier-drawer";
import {
  BenchmarksShell,
  type BenchmarksHubViewProps,
} from "@/components/site/benchmarks-shell";
import { useBenchmarkCompare } from "@/components/site/use-benchmark-compare";
import { useBenchmarkData } from "@/components/site/use-benchmark-data";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SearchParamsSync } from "@/components/ui/search-params-sync";
import { DEFAULT_LOCALE } from "@/lib/i18n/config";
import { formatHardwareDisplay, getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { cn } from "@/lib/utils";
import { buildHardwareProfiles } from "@/modules/community/benchmark-entities";
import {
  HARDWARE_VENDORS,
  type HardwareVendor,
} from "@/modules/community/benchmark-hardware-taxonomy";
import { modelLabel } from "@/modules/community/benchmark-rows";
import {
  SCORED_TRACK_SLUGS,
  type ScoredTrackSlug,
} from "@/modules/community/benchmark-tracks";
import {
  buildUnifiedDataset,
  lookupRowByKey,
} from "@/modules/community/benchmark-unified";
import { formatBytes } from "@/modules/community/metric-format";

const HARDWARE_PAGE_SIZE = 25;

export function BenchmarksHardwareView({
  officialBenchmarks = [],
  artifactMeta = {},
  officialCatalogSha256 = null,
  securityPolicy: initialSecurityPolicy = null,
  locale = DEFAULT_LOCALE,
}: BenchmarksHubViewProps) {
  const hub = getBenchmarksHubMessages(locale);
  const tableMessages = getBenchmarksMessages(locale).table;
  const t = hub.hardwarePage;
  const [vendor, setVendor] = useState<HardwareVendor | "all">("all");
  const [selectedHw, setSelectedHw] = useState<string | null>(null);
  const [trackFilter, setTrackFilter] = useState<ScoredTrackSlug | "all">("all");
  const [visibleCount, setVisibleCount] = useState(HARDWARE_PAGE_SIZE);
  const [activeRunKey, setActiveRunKey] = useState<string | null>(null);
  const compare = useBenchmarkCompare();

  const handleQueryString = useCallback((qs: string) => {
    const hw = new URLSearchParams(qs).get("hw")?.trim().toLowerCase() ?? "";
    if (hw) setSelectedHw(hw);
  }, []);

  const {
    official,
    artifactMeta: meta,
    securityPolicy,
    community,
    status,
    error,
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

  const allProfiles = useMemo(() => buildHardwareProfiles(dataset, "unified"), [dataset]);
  const visibleProfiles = useMemo(
    () => (vendor === "all" ? allProfiles : allProfiles.filter((p) => p.classified.vendor === vendor)),
    [allProfiles, vendor],
  );

  const activeProfile = useMemo(() => {
    if (visibleProfiles.length === 0) return null;
    if (selectedHw) {
      const matched = visibleProfiles.find((p) => p.key === selectedHw);
      if (matched) return matched;
    }
    return visibleProfiles[0] ?? null;
  }, [visibleProfiles, selectedHw]);

  const filteredRows = useMemo(() => {
    if (!activeProfile) return [];
    if (trackFilter === "all") return activeProfile.rows;
    return activeProfile.rows.filter((row) => row.track === trackFilter);
  }, [activeProfile, trackFilter]);

  const activeRow = useMemo(
    () => lookupRowByKey(dataset, activeRunKey),
    [dataset, activeRunKey],
  );

  const selectHardware = (key: string) => {
    setSelectedHw(key);
    if (typeof window !== "undefined") {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}?hw=${encodeURIComponent(key)}`,
      );
    }
  };

  return (
    <BenchmarksShell
      active="hardware"
      locale={locale}
      communityError={status === "error" ? (error ?? "") : null}
      counts={{
        official: dataset.officialTotalCount,
        community: dataset.communityTotalCount,
        syncing: status === "loading",
      }}
    >
      <SearchParamsSync onChange={handleQueryString} />

      <div className="space-y-5">
        <div>
          <p className="token-label text-ink-3">HARDWARE MATRIX</p>
          <h2 className="mt-1 text-2xl font-normal tracking-[-0.02em] text-ink">{t.heading}</h2>
          <p className="mt-1 max-w-[70ch] text-sm text-ink-2">{t.subtitle}</p>
        </div>

        <div className="space-y-3 border border-rule-strong bg-surface-subtle p-4">
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
            <button
              type="button"
              aria-pressed={vendor === "all"}
              onClick={() => setVendor("all")}
              className={cn(
                "inline-flex h-8 cursor-pointer items-center border px-3 py-0 leading-4 transition-colors",
                vendor === "all"
                  ? "border-seal bg-surface-selected text-seal"
                  : "border-rule-strong bg-paper text-ink-2 hover:border-ink hover:text-ink",
              )}
            >
              <span className="optical-trim">
                {t.vendorAll} ({allProfiles.length})
              </span>
            </button>
            {HARDWARE_VENDORS.map((v) => {
              const count = allProfiles.filter((p) => p.classified.vendor === v).length;
              if (count === 0) return null;
              return (
                <button
                  key={v}
                  type="button"
                  aria-pressed={vendor === v}
                  onClick={() => setVendor(v)}
                  className={cn(
                    "inline-flex h-8 cursor-pointer items-center border px-3 py-0 leading-4 transition-colors",
                    vendor === v
                      ? "border-seal bg-surface-selected text-seal"
                      : "border-rule-strong bg-paper text-ink-2 hover:border-ink hover:text-ink",
                  )}
                >
                  <span className="optical-trim">
                    {t.vendors[v]} ({count})
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {visibleProfiles.map((profile) => {
              const active = activeProfile?.key === profile.key;
              return (
                <button
                  key={profile.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => selectHardware(profile.key)}
                  className={cn(
                    "inline-flex h-8 cursor-pointer items-center gap-2 border px-3 py-0 font-mono text-xs leading-4 transition-colors",
                    active
                      ? "border-seal bg-surface-selected text-seal"
                      : "border-rule bg-paper text-ink hover:border-ink",
                  )}
                >
                  <span className="optical-trim">
                    {formatHardwareDisplay(profile.key, profile.label, locale)}
                  </span>
                  <span className="optical-trim tabular-nums text-ink-3">{profile.totalRows}</span>
                </button>
              );
            })}
          </div>
        </div>

        {!activeProfile ? (
          <div className="border-y border-rule py-8 text-sm text-ink-2">{t.noHardware}</div>
        ) : (
          <div className="space-y-5">
            <dl className="grid grid-cols-2 gap-px border-y border-rule-strong bg-rule lg:grid-cols-4">
              <div className="min-w-0 bg-paper px-4 py-3">
                <dt className="truncate font-mono text-[11px] tracking-[0.1em] text-ink-3">
                  {t.deviceSpecLabel}
                </dt>
                <dd className="mt-1 flex min-h-8 items-center truncate text-lg leading-8 text-ink">
                  <span className="truncate">
                    {formatHardwareDisplay(activeProfile.key, activeProfile.label, locale)}
                  </span>
                </dd>
                <p className="mt-1 truncate font-mono text-xs text-ink-3">
                  {t.vendors[activeProfile.classified.vendor]} ·{" "}
                  {activeProfile.classified.budgetGb !== null
                    ? `${activeProfile.classified.budgetGb} GB`
                    : activeProfile.classified.accelerator.toUpperCase()}{" "}
                  · {hub.overview.modelsCount(activeProfile.modelCount)}
                </p>
              </div>
              <div className="min-w-0 bg-paper px-4 py-3">
                <dt className="truncate font-mono text-[11px] tracking-[0.1em] text-ink-3">
                  {t.topQualityLabel}
                </dt>
                <dd className="mt-1 flex min-h-8 items-baseline font-mono text-2xl leading-8 tabular-nums text-seal">
                  {activeProfile.bestQuality?.passRate !== null &&
                  activeProfile.bestQuality?.passRate !== undefined
                    ? `${(activeProfile.bestQuality.passRate * 100).toFixed(1)}%`
                    : "—"}
                </dd>
                <p className="mt-1 truncate text-xs text-ink-2">
                  {activeProfile.bestQuality
                    ? `${modelLabel(activeProfile.bestQuality)} · ${activeProfile.bestQuality.engine}`
                    : "—"}
                </p>
              </div>
              <div className="min-w-0 bg-paper px-4 py-3">
                <dt className="truncate font-mono text-[11px] tracking-[0.1em] text-ink-3">
                  {t.topSpeedLabel}
                </dt>
                <dd className="mt-1 flex min-h-8 items-baseline font-mono text-2xl leading-8 tabular-nums text-ink">
                  {activeProfile.bestSpeed?.speed !== null &&
                  activeProfile.bestSpeed?.speed !== undefined ? (
                    <>
                      {activeProfile.bestSpeed.speed.toFixed(1)}
                      <span className="ms-1 text-xs text-ink-3">tok/s</span>
                    </>
                  ) : (
                    "—"
                  )}
                </dd>
                <p className="mt-1 truncate text-xs text-ink-2">
                  {activeProfile.bestSpeed
                    ? `${modelLabel(activeProfile.bestSpeed)} · ${activeProfile.bestSpeed.engine}`
                    : "—"}
                </p>
              </div>
              <div className="min-w-0 bg-paper px-4 py-3">
                <dt className="truncate font-mono text-[11px] tracking-[0.1em] text-ink-3">
                  {t.topTuningLabel}
                </dt>
                <dd className="mt-1 flex min-h-8 items-baseline font-mono text-2xl leading-8 tabular-nums text-ink">
                  {activeProfile.bestTuning?.launchConfig?.tuning?.gain_pct !== undefined
                    ? `+${activeProfile.bestTuning.launchConfig.tuning.gain_pct.toFixed(1)}%`
                    : "—"}
                </dd>
                <p className="mt-1 truncate text-xs text-ink-2">
                  {activeProfile.bestTuning
                    ? `${modelLabel(activeProfile.bestTuning)} · ${activeProfile.bestTuning.engine}`
                    : "—"}
                </p>
              </div>
            </dl>

            {activeProfile.engineShowdown.length >= 2 && activeProfile.engineShowdownModel && (
              <section
                data-engine-showdown="true"
                className="border border-rule-strong bg-paper p-4"
              >
                <p className="token-label text-ink-3">{t.showdownHeading}</p>
                <p className="mt-1 text-xs text-ink-2">
                  {t.showdownSubtitle(
                    activeProfile.engineShowdownModel,
                    formatHardwareDisplay(activeProfile.key, activeProfile.label, locale),
                  )}
                </p>
                <div className="mt-3 space-y-2">
                  {activeProfile.engineShowdown.map((item) => {
                    const maxSpeed = activeProfile.engineShowdown[0]?.speed ?? 1;
                    const widthPct = Math.max(8, Math.round((item.speed / Math.max(1e-6, maxSpeed)) * 100));
                    return (
                      <button
                        key={`${item.engine}-${item.backend}`}
                        type="button"
                        onClick={() => setActiveRunKey(item.row.key)}
                        className="grid w-full cursor-pointer grid-cols-[120px_minmax(0,1fr)_120px] items-center gap-3 py-1 text-start font-mono text-xs hover:bg-surface-hover"
                      >
                        <span className={cn("truncate", item.isFastest ? "text-seal" : "text-ink")}>
                          {item.engine}
                        </span>
                        <span className="block h-3 border border-rule-strong bg-surface-subtle">
                          <span
                            className={cn("block h-full", item.isFastest ? "bg-seal" : "bg-ink-3/50")}
                            style={{ width: `${widthPct}%` }}
                          />
                        </span>
                        <span className="text-end tabular-nums text-ink">
                          {item.speed.toFixed(1)} tok/s
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
              <button
                type="button"
                aria-pressed={trackFilter === "all"}
                onClick={() => setTrackFilter("all")}
                className={cn(
                  "inline-flex h-7 cursor-pointer items-center border px-3 py-0 leading-4",
                  trackFilter === "all"
                    ? "border-seal bg-surface-selected text-seal"
                    : "border-rule-strong text-ink-2 hover:border-ink",
                )}
              >
                <span className="optical-trim">
                  {t.trackFilterAll} ({activeProfile.rows.length})
                </span>
              </button>
              {SCORED_TRACK_SLUGS.map((slug) => {
                const count = activeProfile.rows.filter((r) => r.track === slug).length;
                if (count === 0) return null;
                return (
                  <button
                    key={slug}
                    type="button"
                    aria-pressed={trackFilter === slug}
                    onClick={() => setTrackFilter(slug)}
                    className={cn(
                      "inline-flex h-7 cursor-pointer items-center border px-3 py-0 leading-4",
                      trackFilter === slug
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

            <ScrollArea axis="x" stickyHorizontal>
              <table className="w-full border-collapse border-y border-ink text-start text-sm">
                <thead>
                  <tr className="border-b border-rule-strong font-mono text-[11px] tracking-[0.08em] text-ink-3">
                    <th className="w-10 py-inset-row-y ps-1 pe-2 text-end font-normal">#</th>
                    <th className="py-inset-row-y pe-4 text-start font-normal">{hub.table.model}</th>
                    <th className="py-inset-row-y pe-4 text-start font-normal">
                      {hub.compare.rows.track}
                    </th>
                    <th className="py-inset-row-y pe-4 text-end font-normal">{hub.table.passRate}</th>
                    <th className="py-inset-row-y pe-4 text-end font-normal">{hub.table.speed}</th>
                    <th className="py-inset-row-y pe-4 text-end font-normal">{hub.table.memory}</th>
                    <th className="py-inset-row-y pe-4 text-start font-normal">
                      {hub.compare.rows.engine}
                    </th>
                    <th className="w-24 py-inset-row-y pe-1 text-end font-normal">
                      {hub.table.actions}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.slice(0, visibleCount).map((row, idx) => {
                    const isCompared = compare.has(row.key);
                    const mem = row.peakGpuMemBytes ?? row.peakMemBytes;
                    return (
                      <tr
                        key={row.key}
                        onClick={() => setActiveRunKey(row.key)}
                        className="cursor-pointer border-b border-rule transition-colors last:border-b-0 hover:bg-surface-hover"
                      >
                        <td
                          className={cn(
                            "py-3 ps-1 pe-2 text-end align-middle font-mono text-xs tabular-nums",
                            idx < 3 ? "text-seal" : "text-ink-3",
                          )}
                        >
                          {String(idx + 1).padStart(2, "0")}
                        </td>
                        <td className="py-3 pe-4 align-middle">
                          <div className="text-sm leading-5 text-ink">{modelLabel(row)}</div>
                          <div className="font-mono text-[11px] leading-4 text-ink-3">
                            {row.meta?.quantization || row.artifactId}
                          </div>
                        </td>
                        <td className="py-3 pe-4 align-middle font-mono text-xs text-ink-2">
                          {hub.scoredTrackNames[row.track]}
                        </td>
                        <td className="py-3 pe-4 text-end align-middle font-mono text-sm tabular-nums text-ink">
                          {row.passRate !== null ? `${(row.passRate * 100).toFixed(1)}%` : "—"}
                        </td>
                        <td className="py-3 pe-4 text-end align-middle font-mono text-sm tabular-nums text-ink">
                          {row.speed !== null ? `${row.speed.toFixed(1)} tok/s` : "—"}
                        </td>
                        <td className="py-3 pe-4 text-end align-middle font-mono text-xs tabular-nums text-ink-2">
                          {mem !== null ? formatBytes(mem) : "—"}
                        </td>
                        <td className="py-3 pe-4 align-middle font-mono text-xs text-seal">{row.engine}</td>
                        <td
                          className="py-3 pe-1 text-end align-middle"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => compare.toggle(row.key)}
                            className={cn(
                              "inline-flex h-7 cursor-pointer items-center justify-center border px-2 font-mono text-[11px] leading-4 whitespace-nowrap",
                              isCompared
                                ? "border-seal bg-surface-selected text-seal"
                                : "border-rule-strong text-ink-2 hover:border-ink",
                            )}
                          >
                            <span className="optical-trim">
                              {isCompared ? hub.table.addedCompare : hub.table.addCompare}
                            </span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ScrollArea>

            {filteredRows.length > visibleCount && (
              <div className="flex items-center justify-between gap-2 pt-1 font-mono text-xs text-ink-3">
                <span className="tabular-nums">
                  {Math.min(visibleCount, filteredRows.length)} / {filteredRows.length}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setVisibleCount((c) => c + HARDWARE_PAGE_SIZE)}
                    className="h-8 cursor-pointer border border-ink px-3 text-ink hover:bg-ink hover:text-paper"
                  >
                    +{Math.min(HARDWARE_PAGE_SIZE, filteredRows.length - visibleCount)}
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibleCount(filteredRows.length)}
                    className="h-8 cursor-pointer px-2 text-ink-2 hover:text-ink"
                  >
                    {tableMessages.showAll}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <BenchmarksDossierDrawer
        row={activeRow}
        onClose={() => setActiveRunKey(null)}
        isCompared={activeRow ? compare.has(activeRow.key) : false}
        onToggleCompare={compare.toggle}
        securityPolicy={activePolicy}
        locale={locale}
      />

      <BenchmarksCompareTray rowsByKey={dataset.rowsByKey} locale={locale} />
    </BenchmarksShell>
  );
}

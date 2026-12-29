"use client";

import Link from "next/link";
import { useCallback, useMemo, useState } from "react";

import { BenchmarksCompareTray } from "@/components/site/benchmarks-compare-tray";
import { BenchmarksDossierDrawer } from "@/components/site/benchmarks-dossier-drawer";
import { ModelIdentity } from "@/components/site/benchmarks-model-cells";
import {
  BenchmarksShell,
  type BenchmarksHubViewProps,
} from "@/components/site/benchmarks-shell";
import { useBenchmarkCompare } from "@/components/site/use-benchmark-compare";
import { useBenchmarkData } from "@/components/site/use-benchmark-data";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SearchParamsSync } from "@/components/ui/search-params-sync";
import { DEFAULT_LOCALE } from "@/lib/i18n/config";
import { formatHardwareDisplay } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { buildModelProfile } from "@/modules/community/benchmark-entities";
import { modelLabel } from "@/modules/community/benchmark-rows";
import { SCORED_TRACK_SLUGS } from "@/modules/community/benchmark-tracks";
import {
  buildUnifiedDataset,
  lookupRowByKey,
} from "@/modules/community/benchmark-unified";
import { formatBytes } from "@/modules/community/metric-format";

export function BenchmarksModelView({
  officialBenchmarks = [],
  artifactMeta = {},
  officialCatalogSha256 = null,
  securityPolicy: initialSecurityPolicy = null,
  locale = DEFAULT_LOCALE,
}: BenchmarksHubViewProps) {
  const hub = getBenchmarksHubMessages(locale);
  const t = hub.modelPage;
  const [artifactId, setArtifactId] = useState<string>("");
  const [activeRunKey, setActiveRunKey] = useState<string | null>(null);
  const compare = useBenchmarkCompare();

  const handleQueryString = useCallback((qs: string) => {
    const id = new URLSearchParams(qs).get("id")?.trim() ?? "";
    setArtifactId(id);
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

  const profile = useMemo(
    () => (artifactId ? buildModelProfile(dataset, artifactId, meta[artifactId]) : null),
    [dataset, artifactId, meta],
  );

  const featuredModels = useMemo(() => {
    const seen = new Map<string, { id: string; title: string; count: number }>();
    for (const row of dataset.allUnified) {
      const existing = seen.get(row.artifactId);
      if (existing) existing.count += 1;
      else seen.set(row.artifactId, { id: row.artifactId, title: modelLabel(row), count: 1 });
    }
    return [...seen.values()].sort((a, b) => b.count - a.count).slice(0, 18);
  }, [dataset.allUnified]);

  const activeRow = useMemo(
    () => lookupRowByKey(dataset, activeRunKey),
    [dataset, activeRunKey],
  );

  return (
    <BenchmarksShell
      active="models"
      locale={locale}
      communityError={status === "error" ? (error ?? "") : null}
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
            <p className="token-label text-ink-3">MODEL DOSSIER</p>
            <h2 className="mt-1 text-2xl font-normal tracking-[-0.02em] text-ink">
              {t.missingTitle}
            </h2>
            <p className="mt-1 text-sm text-ink-2">{t.missingHint}</p>
          </div>
          <div className="grid grid-cols-1 gap-px border border-rule-strong bg-rule sm:grid-cols-2 lg:grid-cols-3">
            {featuredModels.map((item) => (
              <Link
                key={item.id}
                href={asRoute(
                  `${localizePath("/benchmarks/models", locale)}?id=${encodeURIComponent(item.id)}`,
                )}
                className="flex items-center justify-between gap-2 bg-paper p-4 no-underline transition-colors hover:bg-surface-hover"
              >
                <span className="truncate text-sm text-ink">{item.title}</span>
                <span className="shrink-0 font-mono text-xs text-seal">
                  {t.runsCovered(item.count)}
                </span>
              </Link>
            ))}
          </div>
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
                        <p className="mt-1 font-mono text-xs text-ink-2">
                          {lead.speed !== null ? `${lead.speed.toFixed(1)} tok/s` : "—"} ·{" "}
                          {lead.engine}
                        </p>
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

          <section>
            <p className="token-label text-ink-3">{t.allRunsHeading}</p>
            <ScrollArea axis="x" stickyHorizontal className="mt-3">
              <table className="w-full border-collapse border-y border-ink text-start text-sm">
                <thead>
                  <tr className="border-b border-rule-strong font-mono text-[11px] tracking-[0.08em] text-ink-3">
                    <th className="py-inset-row-y ps-1 pe-4 text-start font-normal">
                      {hub.compare.rows.track}
                    </th>
                    <th className="py-inset-row-y pe-4 text-start font-normal">
                      {hub.compare.rows.hardware}
                    </th>
                    <th className="py-inset-row-y pe-4 text-start font-normal">
                      {hub.compare.rows.engine}
                    </th>
                    <th className="py-inset-row-y pe-4 text-end font-normal">
                      {hub.table.passRate}
                    </th>
                    <th className="py-inset-row-y pe-4 text-end font-normal">{hub.table.speed}</th>
                    <th className="py-inset-row-y pe-4 text-end font-normal">{hub.table.memory}</th>
                    <th className="py-inset-row-y pe-1 text-end font-normal">{hub.table.actions}</th>
                  </tr>
                </thead>
                <tbody>
                  {profile.allRows.map((row) => {
                    const isCompared = compare.has(row.key);
                    const mem = row.peakGpuMemBytes ?? row.peakMemBytes;
                    return (
                      <tr
                        key={row.key}
                        onClick={() => setActiveRunKey(row.key)}
                        className="cursor-pointer border-b border-rule transition-colors last:border-b-0 hover:bg-surface-hover"
                      >
                        <td className="py-3 ps-1 pe-4 align-middle font-mono text-xs text-ink-2">
                          {hub.scoredTrackNames[row.track]}
                        </td>
                        <td className="py-3 pe-4 align-middle text-sm text-ink">
                          {formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale)}
                        </td>
                        <td className="py-3 pe-4 align-middle font-mono text-xs text-seal">
                          {row.engine} / {row.backend}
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
          </section>
        </div>
      )}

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

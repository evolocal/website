"use client";

import { Check, Copy, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { EngineInline } from "@/components/site/benchmarks-engine-logo";
import {
  hasMemoryOverride,
  MemoryOverrideBadge,
} from "@/components/site/benchmarks-memory-override-badge";
import {
  BenchmarksShell,
  type BenchmarksHubViewProps,
} from "@/components/site/benchmarks-shell";
import { useBenchmarkCompare } from "@/components/site/use-benchmark-compare";
import { useBenchmarkData } from "@/components/site/use-benchmark-data";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SearchParamsSync } from "@/components/ui/search-params-sync";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE } from "@/lib/i18n/config";
import { formatHardwareDisplay, getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import {
  decodeCompareKeys,
  encodeCompareKeys,
  isCompareWinner,
} from "@/modules/community/benchmark-compare";
import { memoryFootprint, modelLabel } from "@/modules/community/benchmark-rows";
import {
  CORE_CATEGORY_KEYS,
  VISION_CATEGORY_KEYS,
} from "@/modules/community/benchmark-tracks";
import {
  buildUnifiedDataset,
  lookupRowByKey,
  type UnifiedBenchmarkRow,
} from "@/modules/community/benchmark-unified";
import { formatLaunchCommand } from "@/modules/community/launch-config";
import { formatBytes, formatContext, formatLatency } from "@/modules/community/metric-format";
import { OS_OPS_KEYS } from "@/modules/community/os-ops";

const CANONICAL_CATEGORY_ORDER: readonly string[] = [
  ...CORE_CATEGORY_KEYS,
  ...VISION_CATEGORY_KEYS,
  ...OS_OPS_KEYS,
];

function CompareLoadingSkeleton({
  colCount,
  label,
}: {
  colCount: number;
  label: string;
}) {
  const cols = Math.min(Math.max(colCount, 2), 4);
  return (
    <div className="space-y-3 border-y border-rule py-6 opacity-60" aria-busy="true">
      <p className="font-mono text-xs text-ink-3">{label}</p>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {Array.from({ length: cols }, (_, idx) => (
          <div key={idx} className="space-y-2 border border-rule p-3">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-3 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function BenchmarksCompareView({
  officialBenchmarks = [],
  artifactMeta = {},
  officialCatalogSha256 = null,
  securityPolicy: initialSecurityPolicy = null,
  locale = DEFAULT_LOCALE,
}: BenchmarksHubViewProps) {
  const hub = getBenchmarksHubMessages(locale);
  const t = hub.compare;
  const catLabels = getBenchmarksMessages(locale).rowDetail.categoryLabels;
  const compare = useBenchmarkCompare();
  const [urlKeys, setUrlKeys] = useState<string[] | null>(null);
  const [copied, setCopied] = useState(false);

  const handleQueryString = useCallback((qs: string) => {
    const params = new URLSearchParams(qs);
    const rawIds = params.get("ids");
    if (rawIds) {
      setUrlKeys(decodeCompareKeys(rawIds));
    } else {
      setUrlKeys(null);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      handleQueryString(window.location.search.replace(/^\?/, ""));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [handleQueryString]);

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

  const dataset = useMemo(
    () =>
      buildUnifiedDataset({
        official,
        aggregates: community.aggregates,
        submissions: community.submissions,
        artifactMeta: meta,
        securityPolicy: securityPolicy ?? initialSecurityPolicy,
      }),
    [official, community, meta, securityPolicy, initialSecurityPolicy],
  );

  const activeKeys = urlKeys && urlKeys.length > 0 ? urlKeys : compare.keys;
  const rows: UnifiedBenchmarkRow[] = useMemo(() => {
    return activeKeys
      .map((k) => lookupRowByKey(dataset, k))
      .filter((r): r is UnifiedBenchmarkRow => r !== null);
  }, [dataset, activeKeys]);

  const hasUnresolvedKeys = activeKeys.length > rows.length;
  const awaitingUnresolved = status === "loading" && hasUnresolvedKeys;

  const sharedCategories = useMemo(() => {
    const keys = new Set<string>();
    for (const row of rows) {
      if (!row.categoryScores) continue;
      for (const k of Object.keys(row.categoryScores)) keys.add(k);
    }
    return [...keys].sort((a, b) => {
      const ia = CANONICAL_CATEGORY_ORDER.indexOf(a);
      const ib = CANONICAL_CATEGORY_ORDER.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });
  }, [rows]);

  const removeColumn = (key: string) => {
    compare.remove(key);
    if (urlKeys) {
      const next = urlKeys.filter((k) => k !== key);
      setUrlKeys(next);
      const qs = next.length > 0 ? `?ids=${encodeCompareKeys(next)}` : "";
      window.history.replaceState(null, "", `${window.location.pathname}${qs}`);
    }
  };

  const copyShareUrl = async () => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}${window.location.pathname}?ids=${encodeCompareKeys(
      rows.map((r) => r.key),
    )}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      return;
    }
  };

  return (
    <BenchmarksShell
      active="compare"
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

      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-2xl font-normal tracking-[-0.02em] text-ink">{t.heading}</h2>
            <p className="mt-1 text-sm text-ink-2">{t.subtitle}</p>
          </div>
          {rows.length > 0 && (
            <button
              type="button"
              onClick={copyShareUrl}
              className="inline-flex h-8 max-sm:min-h-11 cursor-pointer items-center gap-2 border border-rule-strong px-3 font-mono text-xs leading-4 text-ink hover:border-ink"
            >
              {copied ? (
                <Check size={13} aria-hidden="true" className="shrink-0" />
              ) : (
                <Copy size={13} aria-hidden="true" className="shrink-0" />
              )}
              <span className="optical-trim">{copied ? t.copiedShareLink : t.copyShareLink}</span>
            </button>
          )}
        </div>

        {awaitingUnresolved && rows.length === 0 ? (
          <CompareLoadingSkeleton colCount={activeKeys.length} label={t.loadingRows} />
        ) : rows.length === 0 ? (
          <div className="border-y border-rule py-12">
            <h3 className="text-lg font-normal text-ink">{t.emptyTitle}</h3>
            <p className="mt-2 max-w-[60ch] text-sm text-ink-2">{t.emptyHint}</p>
            <Link
              href={asRoute(localizePath("/benchmarks/core", locale))}
              className="mt-4 inline-flex max-sm:min-h-11 items-center font-mono text-xs text-seal no-underline hover:underline"
            >
              {t.browseCore}
            </Link>
          </div>
        ) : (
          <div className="space-y-3">
            {awaitingUnresolved && (
              <p className="font-mono text-xs text-ink-3" role="status">
                {t.loadingRows}
              </p>
            )}
            <ScrollArea
              axis="x"
              stickyHorizontal
              className={cn(awaitingUnresolved && "opacity-60 transition-opacity")}
            >
              <table
                data-compare-table="true"
                className="w-full min-w-[680px] table-fixed border-collapse border-y border-ink text-start text-sm"
              >
                <thead>
                  <tr className="border-b border-rule-strong">
                    <th className="w-36 py-3 pe-4 align-top font-mono text-[11px] font-normal tracking-[0.08em] text-ink-3">
                      {t.dimensionCol}
                    </th>
                    {rows.map((row) => (
                      <th key={row.key} className="px-3 py-3 align-top font-normal">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <Link
                              href={asRoute(
                                `${localizePath("/benchmarks/models", locale)}?id=${encodeURIComponent(row.artifactId)}`,
                              )}
                              className="block truncate text-sm text-ink no-underline hover:text-seal"
                            >
                              {modelLabel(row)}
                            </Link>
                            <span className="font-mono text-[11px] text-ink-3">
                              {row.meta?.quantization || row.artifactId}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => removeColumn(row.key)}
                            aria-label={`${t.removeCol}: ${modelLabel(row)}`}
                            className="inline-flex size-6 max-sm:min-h-11 max-sm:min-w-11 shrink-0 cursor-pointer items-center justify-center text-ink-3 hover:text-ink"
                          >
                            <X size={13} strokeWidth={1.5} aria-hidden="true" />
                          </button>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule font-mono text-xs tabular-nums">
                  <tr>
                    <td className="py-3 pe-4 text-ink-3">{t.rows.track}</td>
                    {rows.map((r) => (
                      <td key={r.key} className="px-3 py-3 text-ink">
                        {hub.scoredTrackNames[r.track]}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pe-4 text-ink-3">{t.rows.provenance}</td>
                    {rows.map((r) => (
                      <td
                        key={r.key}
                        className={cn("px-3 py-3", r.provenance === "official" ? "text-seal" : "text-ink-2")}
                      >
                        {r.provenance === "official"
                          ? hub.table.provenanceOfficial
                          : hub.table.provenanceCommunity(r.sampleCount ?? 1)}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pe-4 text-ink-3">{t.rows.hardware}</td>
                    {rows.map((r) => (
                      <td key={r.key} className="px-3 py-3 text-ink">
                        {formatHardwareDisplay(r.hardwareKey, r.hardwareLabel, locale)}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pe-4 text-ink-3">{t.rows.engine}</td>
                    {rows.map((r) => (
                      <td key={r.key} className="px-3 py-3 text-ink">
                        <span className="inline-flex flex-wrap items-center gap-1">
                          <EngineInline engine={r.engine} />
                          <span>/ {r.backend}</span>
                        </span>
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pe-4 text-ink-3">{t.rows.passRate}</td>
                    {rows.map((r) => {
                      const win = isCompareWinner(rows, r.key, (item) => item.passRate, "max");
                      return (
                        <td
                          key={r.key}
                          className={cn("px-3 py-3", win ? "bg-surface-selected text-seal" : "text-ink")}
                        >
                          {r.passRate !== null ? `${(r.passRate * 100).toFixed(1)}%` : "—"}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-3 pe-4 text-ink-3">{t.rows.speed}</td>
                    {rows.map((r) => {
                      const win = isCompareWinner(rows, r.key, (item) => item.speed, "max");
                      return (
                        <td
                          key={r.key}
                          className={cn("px-3 py-3", win ? "bg-surface-selected text-seal" : "text-ink")}
                        >
                          {r.speed !== null ? `${r.speed.toFixed(1)} tok/s` : "—"}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-3 pe-4 text-ink-3">{t.rows.tuningGain}</td>
                    {rows.map((r) => {
                      const gain = r.launchConfig?.tuning?.gain_pct;
                      const win = isCompareWinner(
                        rows,
                        r.key,
                        (item) => item.launchConfig?.tuning?.gain_pct ?? null,
                        "max",
                      );
                      return (
                        <td
                          key={r.key}
                          className={cn("px-3 py-3", win ? "bg-surface-selected text-seal" : "text-ink-2")}
                        >
                          {typeof gain === "number" ? `+${gain.toFixed(1)}%` : "—"}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-3 pe-4 text-ink-3">{t.rows.memory}</td>
                    {rows.map((r) => {
                      const mem = memoryFootprint(r);
                      const win = isCompareWinner(rows, r.key, (item) => memoryFootprint(item), "min");
                      return (
                        <td
                          key={r.key}
                          className={cn("px-3 py-3", win ? "bg-surface-selected text-seal" : "text-ink")}
                        >
                          {mem !== null ? formatBytes(mem) : "—"}
                        </td>
                      );
                    })}
                  </tr>
                  {rows.some((r) => hasMemoryOverride(r.launchConfig)) && (
                    <tr data-compare-memory-limit="true">
                      <td className="py-3 pe-4 text-ink-3">{t.rows.memoryLimit}</td>
                      {rows.map((r) => (
                        <td key={r.key} className="px-3 py-3 text-ink-2">
                          {hasMemoryOverride(r.launchConfig) ? (
                            <MemoryOverrideBadge launchConfig={r.launchConfig} compact locale={locale} />
                          ) : (
                            t.rows.memoryLimitStandard
                          )}
                        </td>
                      ))}
                    </tr>
                  )}
                  <tr>
                    <td className="py-3 pe-4 text-ink-3">{t.rows.latency}</td>
                    {rows.map((r) => {
                      const win = isCompareWinner(rows, r.key, (item) => item.latencyP50Ms, "min");
                      return (
                        <td
                          key={r.key}
                          className={cn("px-3 py-3", win ? "bg-surface-selected text-seal" : "text-ink")}
                        >
                          {r.latencyP50Ms !== null ? formatLatency(r.latencyP50Ms) : "—"}
                        </td>
                      );
                    })}
                  </tr>
                  <tr>
                    <td className="py-3 pe-4 text-ink-3">{t.rows.reasoning}</td>
                    {rows.map((r) => (
                      <td key={r.key} className="px-3 py-3 text-ink-2">
                        {r.reasoningMode.toUpperCase()}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 pe-4 text-ink-3">{t.rows.context}</td>
                    {rows.map((r) => (
                      <td key={r.key} className="px-3 py-3 text-ink-2">
                        {formatContext(r.contextSize) ?? "—"}
                      </td>
                    ))}
                  </tr>
                  {sharedCategories.map((catKey) => (
                    <tr key={`cat-${catKey}`}>
                      <td className="py-2 pe-4 text-ink-3">{catLabels[catKey] ?? catKey}</td>
                      {rows.map((r) => {
                        const rate = r.categoryScores?.[catKey]?.passRate;
                        return (
                          <td key={r.key} className="px-3 py-2 text-ink-2">
                            {rate !== undefined ? `${(rate * 100).toFixed(1)}%` : "—"}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                  <tr>
                    <td className="py-3 pe-4 align-top text-ink-3">{t.rows.launchCmd}</td>
                    {rows.map((r) => {
                      const cmd = formatLaunchCommand(r.launchConfig, {
                        engine: r.engine,
                        contextSize: r.contextSize,
                      });
                      return (
                        <td key={r.key} className="px-3 py-3 align-top">
                          {cmd ? (
                            <pre className="border border-rule bg-surface-subtle p-2 text-[11px] leading-relaxed whitespace-pre-wrap break-words text-ink">
                              <code>{cmd}</code>
                            </pre>
                          ) : (
                            <span className="text-ink-3">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                </tbody>
              </table>
            </ScrollArea>
          </div>
        )}
      </div>
    </BenchmarksShell>
  );
}

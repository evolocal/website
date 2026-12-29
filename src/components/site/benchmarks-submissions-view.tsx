"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useCallback, useDeferredValue, useMemo, useState } from "react";

import {
  BenchmarksShell,
  type BenchmarksHubViewProps,
} from "@/components/site/benchmarks-shell";
import {
  resolveCommunityErrorMessage,
  useBenchmarkData,
} from "@/components/site/use-benchmark-data";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/forms";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SearchParamsSync } from "@/components/ui/search-params-sync";
import { DEFAULT_LOCALE } from "@/lib/i18n/config";
import { formatHardwareDisplay, getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { modelLabel, type BenchmarkRow } from "@/modules/community/benchmark-rows";
import { buildUnifiedDataset } from "@/modules/community/benchmark-unified";

const PAGE_SIZE = 30;

export function BenchmarksSubmissionsView({
  officialBenchmarks = [],
  artifactMeta = {},
  officialCatalogSha256 = null,
  securityPolicy: initialSecurityPolicy = null,
  locale = DEFAULT_LOCALE,
}: BenchmarksHubViewProps) {
  const hub = getBenchmarksHubMessages(locale);
  const t = hub.submissionsPage;
  const benchmarksT = getBenchmarksMessages(locale);
  const cellsT = benchmarksT.cells;
  const [suiteFilter, setSuiteFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [includeSmoke, setIncludeSmoke] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const deferredQuery = useDeferredValue(query);

  const handleQueryString = useCallback((qs: string) => {
    const params = new URLSearchParams(qs);
    const s = params.get("suite")?.trim().toLowerCase() ?? "";
    if (s) {
      setSuiteFilter(s);
      if (s === "zh-smoke") setIncludeSmoke(true);
    }
    const q = params.get("q") ?? "";
    if (q) setQuery(q);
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

  const sourceList: BenchmarkRow[] = useMemo(() => {
    const merged = includeSmoke
      ? [...dataset.submissions, ...dataset.smokeSubmissions]
      : dataset.submissions;
    return [...merged].sort((a, b) => b.date.localeCompare(a.date));
  }, [dataset.submissions, dataset.smokeSubmissions, includeSmoke]);

  const suites = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of sourceList) {
      counts.set(row.suite, (counts.get(row.suite) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [sourceList]);

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return sourceList.filter((row) => {
      if (suiteFilter !== "all" && row.suite.toLowerCase() !== suiteFilter) return false;
      if (!q) return true;
      return [
        modelLabel(row),
        row.artifactId,
        row.hardwareLabel,
        row.engine,
        row.suite,
        row.submitter ?? "",
      ].some((field) => field.toLowerCase().includes(q));
    });
  }, [sourceList, suiteFilter, deferredQuery]);

  const shown = filtered.slice(0, visibleCount);
  const remaining = filtered.length - shown.length;

  return (
    <BenchmarksShell
      active="submissions"
      locale={locale}
      counts={{
        official: dataset.officialTotalCount,
        community: dataset.communityTotalCount,
        syncing: status === "loading",
      }}
    >
      <SearchParamsSync onChange={handleQueryString} />

      <div className="space-y-4">
        <div>
          <p className="token-label text-ink-3">SUBMISSIONS LEDGER</p>
          <h2 className="mt-1 text-2xl font-normal tracking-[-0.02em] text-ink">{t.heading}</h2>
          <p className="mt-1 text-sm text-ink-2">{t.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-y border-rule-strong py-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t.colSuite}
              value={suiteFilter}
              onChange={(event) => setSuiteFilter(event.target.value)}
              className="h-9 border border-rule-strong bg-paper px-3 font-mono text-xs text-ink"
            >
              <option value="all">{t.allSuites}</option>
              {suites.map(([suite, count]) => (
                <option key={suite} value={suite}>
                  {suite} ({count})
                </option>
              ))}
            </select>

            <label className="inline-flex h-9 cursor-pointer items-center gap-2 border border-rule-strong px-3 font-mono text-xs leading-4 text-ink-2">
              <input
                type="checkbox"
                checked={includeSmoke}
                onChange={(event) => setIncludeSmoke(event.target.checked)}
              />
              <span className="optical-trim">{t.includeSmokeLabel}</span>
            </label>
          </div>

          <div className="relative min-w-[220px] flex-1 sm:w-[312px] sm:flex-none">
            <Search
              aria-hidden="true"
              size={14}
              strokeWidth={1.5}
              className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-3"
            />
            <Input
              controlSize="sm"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={hub.controls.searchPlaceholder}
              className="h-9 border-rule-strong ps-8 pe-3 font-mono text-xs leading-4"
            />
          </div>
        </div>

        {status === "unconfigured" ? (
          <div className="border-y border-rule py-8 text-sm text-ink-2">{t.unconfigured}</div>
        ) : status === "loading" ? (
          <div className="border-y border-rule py-8 font-mono text-xs text-ink-3">{t.loading}</div>
        ) : status === "error" ? (
          <div
            role="alert"
            data-community-load-error="true"
            className="border-y border-rule py-8 text-sm text-ink-2"
          >
            {resolveCommunityErrorMessage(error, benchmarksT.community.loadErrorFallback)}
          </div>
        ) : shown.length === 0 ? (
          <div className="border-y border-rule py-8 text-sm text-ink-2">{t.empty}</div>
        ) : (
          <>
            <ScrollArea axis="x" stickyHorizontal>
              <table className="w-full border-collapse border-y border-ink text-start text-sm">
                <thead>
                  <tr className="border-b border-rule-strong font-mono text-[11px] tracking-[0.08em] text-ink-3">
                    <th className="w-28 py-inset-row-y ps-1 pe-3 text-start font-normal">{t.colDate}</th>
                    <th className="w-36 py-inset-row-y pe-3 text-start font-normal">{t.colSuite}</th>
                    <th className="min-w-[200px] py-inset-row-y pe-4 text-start font-normal">{t.colModel}</th>
                    <th className="min-w-[180px] py-inset-row-y pe-4 text-start font-normal">{t.colEnv}</th>
                    <th className="w-36 py-inset-row-y pe-4 text-end font-normal">{t.colMetrics}</th>
                    <th className="w-36 py-inset-row-y pe-1 text-end font-normal">{t.colSubmitter}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((row) => (
                    <tr
                      key={row.key}
                      className="border-b border-rule transition-colors last:border-b-0 hover:bg-surface-hover"
                    >
                      <td className="py-3 ps-1 pe-3 align-middle font-mono text-xs whitespace-nowrap tabular-nums text-ink-3">
                        {row.date.slice(0, 10)}
                      </td>
                      <td className="py-3 pe-3 align-middle font-mono text-xs">
                        <span className="inline-flex h-5 items-center border border-rule bg-surface-subtle px-2 py-0 leading-4 text-ink-2">
                          <span className="optical-trim">{row.suite}</span>
                        </span>
                      </td>
                      <td className="py-3 pe-4 align-middle">
                        <Link
                          href={asRoute(
                            `${localizePath("/benchmarks/models", locale)}?id=${encodeURIComponent(row.artifactId)}`,
                          )}
                          className="text-sm text-ink no-underline hover:text-seal"
                        >
                          {modelLabel(row)}
                        </Link>
                        {row.meta?.quantization && (
                          <span className="ms-2 font-mono text-[11px] text-ink-3">
                            {row.meta.quantization}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pe-4 align-middle font-mono text-xs text-ink-2">
                        {formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale)} ·{" "}
                        <span className="text-seal">{row.engine}</span>
                      </td>
                      <td className="py-3 pe-4 text-end align-middle font-mono text-xs whitespace-nowrap tabular-nums text-ink">
                        <span>{row.passRate !== null ? `${(row.passRate * 100).toFixed(1)}%` : "—"}</span>
                        <span className="mx-1 text-ink-3">·</span>
                        <span>{row.speed !== null ? `${row.speed.toFixed(1)} tok/s` : "—"}</span>
                      </td>
                      <td className="py-3 pe-1 text-end align-middle font-mono text-xs">
                        {row.submitter ? (
                          <Link
                            href={asRoute(
                              localizePath(`/u?login=${encodeURIComponent(row.submitter)}`, locale),
                            )}
                            className="text-seal no-underline hover:underline"
                          >
                            @{row.submitter}
                          </Link>
                        ) : (
                          <span className="text-ink-3">{cellsT.anonymousContributor}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollArea>

            {remaining > 0 && (
              <div className="flex items-center justify-between gap-2 pt-2">
                <span className="font-mono text-xs text-ink-3">
                  {shown.length} / {filtered.length}
                </span>
                <Button size="sm" onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}>
                  +{Math.min(PAGE_SIZE, remaining)}
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </BenchmarksShell>
  );
}

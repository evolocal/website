"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { ActiveFilters, FilterPanel, SortLinks, directoryFilterGroups } from "@/components/site/filters";
import { FilterLayout } from "@/components/site/filter-layout";
import { hasVisibleToolMatch, ToolRow } from "@/components/site/tool-row";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { SearchForm } from "@/components/ui/search-form";
import { SearchParamsSync } from "@/components/ui/search-params-sync";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import {
  getHardwareLabel,
  getPricingLabel,
  PLATFORM_LABELS,
  toolCategory,
  type HardwareTier,
  type Platform,
  type PricingModel,
} from "@/modules/content/contracts";
import {
  buildHref,
  parseToolFilters,
  toggleParam,
  toolFiltersToParams,
  totalPages,
  type Params,
} from "@/modules/content/filters";
import type { ToolFacets, ToolListItem } from "@/modules/content/queries";
import { localizeTopicName } from "@/modules/i18n/catalog";
import {
  interceptSamePathClick,
  loadStaticTools,
  searchParamsToRecord,
} from "@/modules/static/client-loader";
import { STATIC_PAGE_SIZE, queryStaticTools } from "@/modules/static/client-query";
import { toToolListItem, type StaticToolRecord, type StaticToolsPayload } from "@/modules/static/types";

const FILTER_KEYS = ["category", "platform", "pricing", "hardware", "open", "topic"] as const;
type FilterKey = (typeof FILTER_KEYS)[number];

interface StaticDirectoryViewProps {
  initialItems: StaticToolRecord[];
  initialTotal: number;
  initialFacets: ToolFacets;
  initialTopics: Array<{ slug: string; name: string }>;
  locale?: Locale;
}

export function StaticDirectoryView({
  initialItems,
  initialTotal,
  initialFacets,
  initialTopics,
  locale: explicitLocale,
}: StaticDirectoryViewProps) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getContentMessages(locale);
  const directoryPath = localizePath("/directory", locale);
  const router = useRouter();
  const [queryString, setQueryString] = useState("");
  const [payload, setPayload] = useState<StaticToolsPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const handleQueryChange = useCallback((next: string) => {
    setQueryString(next);
  }, []);

  const filters = useMemo(
    () => parseToolFilters(searchParamsToRecord(new URLSearchParams(queryString))),
    [queryString],
  );

  const isDefaultView =
    filters.q === "" &&
    !filters.category &&
    !filters.platform &&
    !filters.pricing &&
    !filters.hardware &&
    !filters.open &&
    !filters.topic &&
    filters.sort === "recommended" &&
    filters.page === 1;

  useEffect(() => {
    if (payload) return;
    let active = true;
    loadStaticTools()
      .then((data) => {
        if (active) {
          setPayload(data);
          setLoadError(null);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setLoadError(error instanceof Error ? error.message : t.directory.loadFailedFallback);
        }
      });
    return () => {
      active = false;
    };
  }, [payload, retryTick, queryString, t.directory.loadFailedFallback]);

  const facets = payload?.facets ?? initialFacets;
  const topicList = payload?.topics ?? initialTopics;

  const { items, total }: { items: ToolListItem[]; total: number } = useMemo(() => {
    if (isDefaultView) {
      return { items: initialItems.map(toToolListItem), total: initialTotal };
    }
    if (payload) {
      return queryStaticTools(payload.tools, filters, STATIC_PAGE_SIZE.tools);
    }
    return { items: [], total: 0 };
  }, [payload, filters, isDefaultView, initialItems, initialTotal]);

  const base = toolFiltersToParams(filters);
  const paramsFor = (page: number): Params => ({ ...base, page: page > 1 ? page : undefined });
  const hrefFor = (key: string, value: string) => buildHref(directoryPath, toggleParam(base, key, value));
  const clearHrefFor = (key: string) => {
    const next: Params = { ...base, page: undefined };
    delete next[key];
    return buildHref(directoryPath, next);
  };

  const labelFor = (key: FilterKey, value: string): string => {
    switch (key) {
      case "category":
        return toolCategory(value, locale).label;
      case "platform":
        return PLATFORM_LABELS[value as Platform] ?? value;
      case "pricing":
        return getPricingLabel(value as PricingModel, locale) ?? value;
      case "hardware":
        return getHardwareLabel(value as HardwareTier, locale) ?? value;
      case "open":
        return value === "false" ? t.directory.onlyClosedSource : t.directory.onlyOpenSource;
      case "topic": {
        const fallback = topicList.find((topic) => topic.slug === value)?.name ?? value;
        return localizeTopicName(value, fallback, locale);
      }
    }
  };

  const sep = locale === "zh" ? "：" : ": ";
  const chips = [
    ...(filters.q
      ? [
          {
            key: "q",
            label: `${t.directory.queryChipTitle}${sep}${filters.q}`,
            href: clearHrefFor("q"),
          },
        ]
      : []),
    ...FILTER_KEYS.filter((key) => filters[key] !== undefined).map((key) => ({
      key,
      label: `${t.directory.filterChipTitles[key]}${sep}${labelFor(key, filters[key] as string)}`,
      href: clearHrefFor(key),
    })),
  ];

  const pages = totalPages(total, STATIC_PAGE_SIZE.tools);
  const hasAnyFilter = filters.q !== "" || chips.length > 0;
  const activeLoadError = !isDefaultView && !payload ? loadError : null;
  const isLoadingFiltered = !payload && !isDefaultView && !activeLoadError;

  const retryLoad = () => {
    setLoadError(null);
    setRetryTick((tick) => tick + 1);
  };

  const navigate = (href: string) => {
    router.push(asRoute(href), { scroll: false });
  };

  const replaceNavigate = (href: string) => {
    router.replace(asRoute(href), { scroll: false });
  };

  return (
    <div onClick={(event) => interceptSamePathClick(event, directoryPath, navigate)}>
      <SearchParamsSync onChange={handleQueryChange} />
      <div className="mt-7 flex flex-wrap items-center justify-between gap-4">
        <SearchForm
          action={directoryPath}
          defaultValue={filters.q}
          placeholder={t.directory.searchPlaceholder}
          className="w-full sm:max-w-md"
          locale={locale}
          debounceMs={200}
          onDebouncedQuery={(query) =>
            replaceNavigate(buildHref(directoryPath, { ...base, q: query || undefined, page: undefined }))
          }
          onSubmitQuery={(query) =>
            navigate(buildHref(directoryPath, { ...base, q: query || undefined, page: undefined }))
          }
        />
        <SortLinks
          label={t.common.sortLabel}
          current={filters.sort}
          options={[
            {
              value: "recommended",
              label: t.directory.sortRecommended,
              href: buildHref(directoryPath, { ...base, sort: undefined, page: undefined }),
            },
            {
              value: "popular",
              label: t.directory.sortPopular,
              href: buildHref(directoryPath, { ...base, sort: "popular", page: undefined }),
            },
            {
              value: "newest",
              label: t.directory.sortNewest,
              href: buildHref(directoryPath, { ...base, sort: "newest", page: undefined }),
            },
          ]}
        />
      </div>

      <FilterLayout
        locale={locale}
        summary={
          <>
            <div className="flex max-w-full min-w-0 flex-wrap items-baseline gap-x-rel-tight">
              <p className="min-w-0 break-words font-mono text-[13px] leading-6 text-ink-2">
                {isLoadingFiltered
                  ? t.directory.loadingIndex
                  : t.directory.totalTools(total, filters.q || undefined)}
              </p>
              {!isLoadingFiltered && filters.q && total > 0 && (
                <span className="font-mono text-xs leading-6 text-ink-3">
                  · {t.directory.searchMatchScope}
                </span>
              )}
            </div>
            <ActiveFilters chips={chips} locale={locale} />
          </>
        }
        panel={
          <FilterPanel
            groups={directoryFilterGroups({
              facets,
              filters,
              hrefFor,
              clearHrefFor,
              topics: topicList,
              locale,
            })}
          />
        }
        results={
          activeLoadError ? (
            <div className="border-b border-rule py-8">
              <p className="text-sm text-red">{activeLoadError}</p>
              <Button size="sm" onClick={retryLoad} className="mt-3">
                {t.common.retryLoadIndex}
              </Button>
            </div>
          ) : isLoadingFiltered ? (
            <p className="border-b border-rule py-8 text-sm text-ink-3">{t.directory.filteringItems}</p>
          ) : (
            <>
              {items.length === 0 ? (
                <div className="border-b border-rule py-10">
                  <p className="font-display text-xl leading-snug tracking-[-0.01em]">{t.directory.emptyTitle}</p>
                  <p className="mt-2 max-w-[52ch] text-sm leading-relaxed text-ink-2">
                    {filters.q ? t.directory.emptyWithQuery : t.directory.emptyWithoutQuery}
                  </p>
                  {hasAnyFilter && (
                    <Link
                      href={asRoute(directoryPath)}
                      className="mt-rel-cluster inline-flex items-center gap-rel-tight border border-ink px-inset-control-compact-x py-inset-control-y text-sm leading-6 text-ink transition-colors hover:bg-ink hover:text-paper"
                    >
                      <X className="h-4 w-4" strokeWidth={1.5} aria-hidden />
                      {t.common.clearFilters}
                    </Link>
                  )}
                </div>
              ) : (
                <ul className="border-t border-rule">
                  {items.map((tool) => (
                    <ToolRow
                      key={tool.slug}
                      tool={tool}
                      locale={locale}
                      matchHint={
                        filters.q && !hasVisibleToolMatch(tool, filters.q, locale)
                          ? t.directory.matchedInDetails
                          : undefined
                      }
                    />
                  ))}
                </ul>
              )}

              <Pagination
                page={filters.page}
                totalPages={pages}
                hrefFor={(page) => buildHref(directoryPath, paramsFor(page))}
                locale={locale}
              />
            </>
          )
        }
      />
    </div>
  );
}

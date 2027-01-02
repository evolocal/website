"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";

import { ActiveFilters, FilterPanel, SortLinks, directoryFilterGroups } from "@/components/site/filters";
import { FilterLayout } from "@/components/site/filter-layout";
import { hasVisibleToolMatch, ToolRow } from "@/components/site/tool-row";
import { ListEmptyState, ListErrorStrip, OfflineNotice } from "@/components/ui/list-state-feedback";
import { Pagination } from "@/components/ui/pagination";
import { SearchForm } from "@/components/ui/search-form";
import { SearchParamsSync } from "@/components/ui/search-params-sync";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { localizePath } from "@/lib/i18n/routing";
import {
  clearListReturnSnapshot,
  readListReturnSnapshot,
  restoreScrollInstant,
  saveListReturnSnapshot,
  scrollToListTop,
} from "@/lib/list-return-state";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import {
  ALLOWED_PAGE_SIZES,
  DEFAULT_LIST_PAGE_SIZE,
  getHardwareLabel,
  getPricingLabel,
  PLATFORM_LABELS,
  toolCategory,
} from "@/modules/content/contracts";
import {
  buildHref,
  parseToolFilters,
  toggleParam,
  toolFiltersToParams,
  totalPages,
  type Params,
  type ToolFilters,
} from "@/modules/content/filters";
import type { ToolFacets, ToolListItem } from "@/modules/content/queries";
import {
  interceptSamePathClick,
  loadStaticTools,
  peekStaticTools,
  searchParamsToRecord,
} from "@/modules/static/client-loader";
import { STATIC_PAGE_SIZE, queryStaticTools } from "@/modules/static/client-query";
import { toToolListItem, type StaticToolRecord, type StaticToolsPayload } from "@/modules/static/types";

interface StaticDirectoryViewProps {
  initialItems: StaticToolRecord[];
  initialTotal: number;
  initialFacets: ToolFacets;
  spotlight?: ReactNode;
  initialQueryString?: string;
  locale?: Locale;
}

export function shouldShowDirectorySpotlight(filters: ToolFilters): boolean {
  return (
    filters.q === "" &&
    !filters.category &&
    !filters.platform &&
    !filters.pricing &&
    !filters.hardware &&
    !filters.open &&
    filters.page === 1
  );
}

interface DirectorySlice {
  items: ToolListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export function StaticDirectoryView({
  initialItems,
  initialTotal,
  initialFacets,
  spotlight,
  initialQueryString = "",
  locale: explicitLocale,
}: StaticDirectoryViewProps) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getContentMessages(locale);
  const directoryPath = localizePath("/directory", locale);
  const toolPrefix = localizePath("/tools/", locale);
  const router = useRouter();
  const listTopRef = useRef<HTMLDivElement>(null);
  const restoredKeyRef = useRef<string | null>(null);
  const [queryString, setQueryString] = useState(initialQueryString);
  const [querySynced, setQuerySynced] = useState(false);
  const [payload, setPayload] = useState<StaticToolsPayload | null>(() => peekStaticTools());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const handleQueryChange = useCallback((next: string) => {
    setQueryString(next);
    setQuerySynced(true);
  }, []);

  const filters = useMemo(
    () => parseToolFilters(searchParamsToRecord(new URLSearchParams(queryString))),
    [queryString],
  );

  const requestedPageSize = filters.pageSize ?? STATIC_PAGE_SIZE.tools;
  const isDefaultView =
    filters.q === "" &&
    !filters.category &&
    !filters.platform &&
    !filters.pricing &&
    !filters.hardware &&
    !filters.open &&
    filters.sort === "recommended" &&
    filters.page === 1 &&
    requestedPageSize === DEFAULT_LIST_PAGE_SIZE;

  useEffect(() => {
    if (payload) return;
    let active = true;
    void loadStaticTools()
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

  const initialSlice: DirectorySlice = useMemo(
    () => ({
      items: initialItems.map(toToolListItem),
      total: initialTotal,
      page: 1,
      pageSize: DEFAULT_LIST_PAGE_SIZE,
    }),
    [initialItems, initialTotal],
  );

  const computed: DirectorySlice | null = useMemo(() => {
    if (isDefaultView) {
      return initialSlice;
    }
    if (payload) {
      return queryStaticTools(payload.tools, filters, requestedPageSize);
    }
    return null;
  }, [payload, filters, requestedPageSize, isDefaultView, initialSlice]);

  const returnKey = `directory:${directoryPath}?${queryString}`;

  useEffect(() => {
    if (!querySynced || !computed || restoredKeyRef.current === returnKey) return;
    const snap = readListReturnSnapshot(returnKey);
    if (!snap) return;
    restoredKeyRef.current = returnKey;
    const safeSelector =
      snap.openedItemKey && typeof CSS !== "undefined" && typeof CSS.escape === "function"
        ? `a[href="${CSS.escape(snap.openedItemKey)}"]`
        : undefined;
    restoreScrollInstant({ scrollY: snap.scrollY, itemSelector: safeSelector });
    clearListReturnSnapshot(returnKey);
  }, [querySynced, computed, returnKey]);

  const display = computed ?? initialSlice;
  const resolvedFilters = { ...filters, page: display.page, pageSize: display.pageSize };
  const base = toolFiltersToParams(resolvedFilters);
  const paramsFor = (nextPage: number): Params => ({
    ...base,
    page: nextPage > 1 ? nextPage : undefined,
  });
  const pageSizeHrefFor = (nextSize: number) =>
    buildHref(directoryPath, {
      ...base,
      pageSize: nextSize !== DEFAULT_LIST_PAGE_SIZE ? nextSize : undefined,
      page: undefined,
    });
  const hrefFor = (key: string, value: string) => buildHref(directoryPath, toggleParam(base, key, value));
  const clearHrefFor = (key: string) => {
    const next: Params = { ...base, page: undefined };
    delete next[key];
    return buildHref(directoryPath, next);
  };

  const sep = locale === "zh" ? "：" : ": ";
  const chips: Array<{ key: string; label: string; href: string }> = [];
  if (filters.q) {
    chips.push({
      key: "q",
      label: `${t.directory.queryChipTitle}${sep}${filters.q}`,
      href: clearHrefFor("q"),
    });
  }
  if (filters.category !== undefined) {
    chips.push({
      key: "category",
      label: `${t.directory.filterChipTitles.category}${sep}${toolCategory(filters.category, locale).label}`,
      href: clearHrefFor("category"),
    });
  }
  if (filters.platform !== undefined) {
    chips.push({
      key: "platform",
      label: `${t.directory.filterChipTitles.platform}${sep}${PLATFORM_LABELS[filters.platform]}`,
      href: clearHrefFor("platform"),
    });
  }
  if (filters.pricing !== undefined) {
    chips.push({
      key: "pricing",
      label: `${t.directory.filterChipTitles.pricing}${sep}${getPricingLabel(filters.pricing, locale)}`,
      href: clearHrefFor("pricing"),
    });
  }
  if (filters.hardware !== undefined) {
    chips.push({
      key: "hardware",
      label: `${t.directory.filterChipTitles.hardware}${sep}${getHardwareLabel(filters.hardware, locale)}`,
      href: clearHrefFor("hardware"),
    });
  }
  if (filters.open !== undefined) {
    chips.push({
      key: "open",
      label: `${t.directory.filterChipTitles.open}${sep}${filters.open === "false" ? t.directory.onlyClosedSource : t.directory.onlyOpenSource}`,
      href: clearHrefFor("open"),
    });
  }

  const pages = totalPages(display.total, display.pageSize);
  const hasActiveFilters = filters.q !== "" || chips.length > 0;
  const showSpotlight = Boolean(spotlight) && shouldShowDirectorySpotlight(filters);
  const isEmptyCatalog = facets.total === 0;
  const activeLoadError = !isDefaultView && !payload ? loadError : null;
  const isLoadingFiltered = !payload && !isDefaultView && !activeLoadError;
  const sentenceJoin = locale === "zh" ? "。" : ". ";

  const retryLoad = () => {
    setLoadError(null);
    setRetryTick((tick) => tick + 1);
  };

  const navigate = (href: string, anchor?: HTMLAnchorElement) => {
    router.push(asRoute(href), { scroll: false });
    if (anchor?.dataset.pageNav === "true") {
      scrollToListTop(listTopRef.current);
    }
  };

  const replaceNavigate = (href: string) => {
    router.replace(asRoute(href), { scroll: false });
  };

  const handleRootClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target instanceof Element ? event.target : null;
    const anchor = target?.closest("a");
    if (anchor) {
      const rawHref = anchor.getAttribute("href");
      if (rawHref) {
        const url = new URL(rawHref, window.location.origin);
        if (url.origin === window.location.origin && url.pathname.startsWith(toolPrefix)) {
          saveListReturnSnapshot(returnKey, {
            scrollY: window.scrollY,
            openedItemKey: `${url.pathname}${url.search}`,
          });
        }
      }
    }
    interceptSamePathClick(event, directoryPath, navigate);
  };

  return (
    <div onClick={handleRootClick}>
      <SearchParamsSync onChange={handleQueryChange} />
      {showSpotlight ? spotlight : null}
      <OfflineNotice locale={locale} className="mt-rel-cluster" />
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

      <div ref={listTopRef}>
        <FilterLayout
          locale={locale}
          summary={
            <>
              <div className="flex max-w-full min-w-0 flex-wrap items-baseline gap-x-rel-tight">
                <p className="min-w-0 break-words font-mono text-[13px] leading-6 text-ink-2">
                  {isLoadingFiltered
                    ? t.directory.loadingIndex
                    : t.directory.totalTools(display.total, filters.q || undefined)}
                </p>
                {!isLoadingFiltered && filters.q && display.total > 0 && (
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
                locale,
              })}
            />
          }
          results={
            <>
              {activeLoadError && (
                <ListErrorStrip
                  message={activeLoadError}
                  onRetry={retryLoad}
                  locale={locale}
                  className="my-rel-cluster"
                />
              )}

              {display.items.length === 0 && !activeLoadError ? (
                <ListEmptyState
                  kind={isEmptyCatalog && !hasActiveFilters ? "empty" : "no-match"}
                  message={
                    isEmptyCatalog && !hasActiveFilters
                      ? t.directory.catalogEmptyTitle
                      : `${t.directory.emptyTitle}${sentenceJoin}${filters.q ? t.directory.emptyWithQuery : t.directory.emptyWithoutQuery}`
                  }
                  resetHref={hasActiveFilters ? directoryPath : undefined}
                  resetLabel={t.common.clearFilters}
                  locale={locale}
                />
              ) : display.items.length > 0 ? (
                <div
                  aria-busy={isLoadingFiltered || undefined}
                  className={cn(
                    "transition-opacity",
                    isLoadingFiltered && "pointer-events-none opacity-60",
                  )}
                >
                  <ul className="border-t border-rule">
                    {display.items.map((tool) => (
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
                </div>
              ) : null}

              <Pagination
                page={display.page}
                totalPages={pages}
                total={display.total}
                pageSize={display.pageSize}
                pageSizeOptions={ALLOWED_PAGE_SIZES}
                pageSizeHrefFor={pageSizeHrefFor}
                hrefFor={(nextPage) => buildHref(directoryPath, paramsFor(nextPage))}
                busy={isLoadingFiltered}
                ready={!isLoadingFiltered}
                locale={locale}
              />
            </>
          }
        />
      </div>
    </div>
  );
}

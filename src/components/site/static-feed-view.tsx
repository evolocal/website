"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { FeedRow } from "@/components/site/feed-row";
import { ActiveFilters, SortLinks } from "@/components/site/filters";
import { Select } from "@/components/ui/forms";
import { ListEmptyState, ListErrorStrip, OfflineNotice } from "@/components/ui/list-state-feedback";
import { Pagination } from "@/components/ui/pagination";
import { SearchParamsSync } from "@/components/ui/search-params-sync";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { localizePath } from "@/lib/i18n/routing";
import { scrollToListTop } from "@/lib/list-return-state";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import {
  ALLOWED_PAGE_SIZES,
  DEFAULT_LIST_PAGE_SIZE,
  FEED_ITEM_TYPES,
  getFeedItemTypeLabel,
  localizeSourceName,
} from "@/modules/content/contracts";
import {
  buildHref,
  feedFiltersToParams,
  parseFeedFilters,
  totalPages,
  type Params,
} from "@/modules/content/filters";
import type { FeedFacets, FeedItemListItem } from "@/modules/content/queries";
import {
  interceptSamePathClick,
  loadStaticFeed,
  peekStaticFeed,
  searchParamsToRecord,
} from "@/modules/static/client-loader";
import { STATIC_PAGE_SIZE, queryStaticFeed } from "@/modules/static/client-query";
import { toFeedListItem, type StaticFeedPayload, type StaticFeedRecord } from "@/modules/static/types";

interface StaticFeedViewProps {
  initialItems: StaticFeedRecord[];
  initialTotal: number;
  initialFacets: FeedFacets;
  initialSnapshotBefore?: number;
  locale?: Locale;
}

interface FeedSlice {
  items: FeedItemListItem[];
  total: number;
  page: number;
  pageSize: number;
  snapshotBefore?: number;
}

export function StaticFeedView({
  initialItems,
  initialTotal,
  initialFacets,
  initialSnapshotBefore,
  locale: explicitLocale,
}: StaticFeedViewProps) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getContentMessages(locale);
  const feedPath = localizePath("/feed", locale);
  const router = useRouter();
  const listTopRef = useRef<HTMLDivElement>(null);
  const [queryString, setQueryString] = useState("");
  const [payload, setPayload] = useState<StaticFeedPayload | null>(() => peekStaticFeed());
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const handleQueryChange = useCallback((next: string) => {
    setQueryString(next);
  }, []);

  const filters = useMemo(
    () => parseFeedFilters(searchParamsToRecord(new URLSearchParams(queryString))),
    [queryString],
  );

  const requestedPageSize = filters.pageSize ?? STATIC_PAGE_SIZE.feed;
  const isDefaultView =
    !filters.source &&
    !filters.type &&
    filters.sort === "latest" &&
    filters.page === 1 &&
    !filters.before &&
    requestedPageSize === DEFAULT_LIST_PAGE_SIZE;

  useEffect(() => {
    if (payload) return;
    let active = true;
    void loadStaticFeed()
      .then((data) => {
        if (active) {
          setPayload(data);
          setLoadError(null);
        }
      })
      .catch((error: unknown) => {
        if (active) setLoadError(error instanceof Error ? error.message : t.feed.loadFailedFallback);
      });
    return () => {
      active = false;
    };
  }, [payload, retryTick, queryString, t.feed.loadFailedFallback]);

  const facets = payload?.facets ?? initialFacets;

  const initialSlice: FeedSlice = useMemo(() => {
    let fallbackMaxId: number | undefined;
    for (const item of initialItems) {
      if (fallbackMaxId === undefined || item.id > fallbackMaxId) fallbackMaxId = item.id;
    }
    return {
      items: initialItems.map(toFeedListItem),
      total: initialTotal,
      page: 1,
      pageSize: DEFAULT_LIST_PAGE_SIZE,
      snapshotBefore: initialSnapshotBefore ?? fallbackMaxId,
    };
  }, [initialItems, initialTotal, initialSnapshotBefore]);

  const computed: FeedSlice | null = useMemo(() => {
    if (isDefaultView) {
      return initialSlice;
    }
    if (payload) {
      return queryStaticFeed(payload.items, filters, requestedPageSize);
    }
    return null;
  }, [payload, filters, requestedPageSize, isDefaultView, initialSlice]);

  const display = computed ?? initialSlice;
  const resolvedFilters = { ...filters, page: display.page, pageSize: display.pageSize };
  const base = feedFiltersToParams(resolvedFilters);
  const pages = totalPages(display.total, display.pageSize);
  const pinnedBefore =
    filters.sort === "latest" ? (filters.before ?? display.snapshotBefore) : undefined;

  const navigate = (href: string, anchor?: HTMLAnchorElement) => {
    router.push(asRoute(href), { scroll: false });
    if (anchor?.dataset.pageNav === "true") {
      scrollToListTop(listTopRef.current);
    }
  };

  const updateFilter = (patch: Partial<Params>) => {
    navigate(buildHref(feedPath, { ...base, ...patch, page: undefined, before: undefined }));
  };

  const clearHrefFor = (key: string) => {
    const next: Params = { ...base, page: undefined, before: undefined };
    delete next[key];
    return buildHref(feedPath, next);
  };

  const pageSizeHrefFor = (nextSize: number) =>
    buildHref(feedPath, {
      ...base,
      pageSize: nextSize !== DEFAULT_LIST_PAGE_SIZE ? nextSize : undefined,
      page: undefined,
      before: undefined,
    });

  const hrefForPage = (nextPage: number) =>
    buildHref(feedPath, {
      ...base,
      before:
        filters.sort === "latest" && (nextPage > 1 || filters.before !== undefined)
          ? pinnedBefore
          : undefined,
      page: nextPage > 1 ? nextPage : undefined,
    });

  const activeSourceName = filters.source
    ? facets.sources.find((s) => s.id === filters.source)?.name
    : undefined;

  const chips = [
    ...(filters.type
      ? [
          {
            key: "type",
            label: t.feed.chipType(getFeedItemTypeLabel(filters.type, locale)),
            href: clearHrefFor("type"),
          },
        ]
      : []),
    ...(filters.source
      ? [
          {
            key: "source",
            label: t.feed.chipSource(
              activeSourceName ? localizeSourceName(activeSourceName, locale) : filters.source,
            ),
            href: clearHrefFor("source"),
          },
        ]
      : []),
  ];

  const catalogTotal = Object.values(facets.types).reduce((sum, count) => sum + count, 0);
  const hasActiveFilters = chips.length > 0 || filters.before !== undefined;
  const activeLoadError = !isDefaultView && !payload ? loadError : null;
  const isLoadingFiltered = !payload && !isDefaultView && !activeLoadError;
  const sentenceJoin = locale === "zh" ? "。" : ". ";

  const retryLoad = () => {
    setLoadError(null);
    setRetryTick((tick) => tick + 1);
  };

  return (
    <div onClick={(event) => interceptSamePathClick(event, feedPath, navigate)}>
      <SearchParamsSync onChange={handleQueryChange} />
      <OfflineNotice locale={locale} className="mt-rel-cluster" />
      <div className="mt-6 flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-ink-2">
            {t.feed.typeLabel}
            <span className="w-36">
              <Select
                name="type"
                value={filters.type ?? ""}
                onChange={(event) => updateFilter({ type: event.target.value || undefined })}
              >
                <option value="">{t.common.all}</option>
                {FEED_ITEM_TYPES.filter((type) => (facets.types[type] ?? 0) > 0).map((type) => (
                  <option key={type} value={type}>
                    {getFeedItemTypeLabel(type, locale)}
                  </option>
                ))}
              </Select>
            </span>
          </label>
          <label className="flex items-center gap-2 text-sm text-ink-2">
            {t.feed.sourceLabel}
            <span className="w-56">
              <Select
                name="source"
                value={filters.source ? String(filters.source) : ""}
                onChange={(event) => updateFilter({ source: event.target.value || undefined })}
              >
                <option value="">{t.common.all}</option>
                {facets.sources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {localizeSourceName(source.name, locale)}
                  </option>
                ))}
              </Select>
            </span>
          </label>
        </div>

        <SortLinks
          label={t.common.sortLabel}
          current={filters.sort}
          options={[
            {
              value: "latest",
              label: t.feed.sortLatest,
              href: buildHref(feedPath, {
                ...base,
                sort: undefined,
                page: undefined,
                before: undefined,
              }),
            },
            {
              value: "score",
              label: t.feed.sortScore,
              href: buildHref(feedPath, {
                ...base,
                sort: "score",
                page: undefined,
                before: undefined,
              }),
            },
          ]}
        />
      </div>

      <div
        ref={listTopRef}
        className="mt-6 flex min-h-9 flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule-strong pb-2"
      >
        <p className="font-mono text-[13px] leading-6 text-ink-2">
          {isLoadingFiltered ? t.feed.loadingIndex : t.feed.totalItems(display.total)}
        </p>
        <ActiveFilters chips={chips} locale={locale} />
      </div>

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
          kind={catalogTotal === 0 && !hasActiveFilters ? "empty" : "no-match"}
          message={
            catalogTotal === 0 && !hasActiveFilters
              ? t.feed.feedEmptyTitle
              : `${t.feed.emptyTitle}${sentenceJoin}${t.feed.emptyHint}`
          }
          resetHref={hasActiveFilters ? feedPath : undefined}
          resetLabel={t.common.clearFilters}
          locale={locale}
        />
      ) : display.items.length > 0 ? (
        <div
          aria-busy={isLoadingFiltered || undefined}
          className={cn("transition-opacity", isLoadingFiltered && "pointer-events-none opacity-60")}
        >
          <ul className="border-t border-rule">
            {display.items.map((item) => (
              <FeedRow key={item.id} item={item} showSummary locale={locale} />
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
        hrefFor={hrefForPage}
        busy={isLoadingFiltered}
        ready={!isLoadingFiltered}
        locale={locale}
      />
    </div>
  );
}

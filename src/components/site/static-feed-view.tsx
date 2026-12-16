"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { FeedRow } from "@/components/site/feed-row";
import { ActiveFilters, SortLinks } from "@/components/site/filters";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/forms";
import { Pagination } from "@/components/ui/pagination";
import { SearchParamsSync } from "@/components/ui/search-params-sync";
import { intlLocale, type Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { FEED_ITEM_TYPES, getFeedItemTypeLabel, localizeSourceName } from "@/modules/content/contracts";
import {
  buildHref,
  feedFiltersToParams,
  parseFeedFilters,
  totalPages,
  type Params,
} from "@/modules/content/filters";
import type { FeedFacets, FeedItemListItem } from "@/modules/content/queries";
import { localizeTopicMap } from "@/modules/i18n/catalog";
import {
  interceptSamePathClick,
  loadStaticFeed,
  searchParamsToRecord,
} from "@/modules/static/client-loader";
import { STATIC_PAGE_SIZE, queryStaticFeed } from "@/modules/static/client-query";
import { toFeedListItem, type StaticFeedPayload, type StaticFeedRecord } from "@/modules/static/types";

interface StaticFeedViewProps {
  initialItems: StaticFeedRecord[];
  initialTotal: number;
  initialFacets: FeedFacets;
  initialTopicNames: Record<string, string>;
  locale?: Locale;
}

export function StaticFeedView({
  initialItems,
  initialTotal,
  initialFacets,
  initialTopicNames,
  locale: explicitLocale,
}: StaticFeedViewProps) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getContentMessages(locale);
  const feedPath = localizePath("/feed", locale);
  const router = useRouter();
  const [queryString, setQueryString] = useState("");
  const [payload, setPayload] = useState<StaticFeedPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const handleQueryChange = useCallback((next: string) => {
    setQueryString(next);
  }, []);

  const filters = useMemo(
    () => parseFeedFilters(searchParamsToRecord(new URLSearchParams(queryString))),
    [queryString],
  );

  const isDefaultView =
    !filters.topic && !filters.source && !filters.type && filters.sort === "latest" && filters.page === 1;

  useEffect(() => {
    if (payload) return;
    let active = true;
    loadStaticFeed()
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
  const topicNames = useMemo(
    () => localizeTopicMap(payload?.topicNames ?? initialTopicNames, locale),
    [payload?.topicNames, initialTopicNames, locale],
  );

  const { items, total }: { items: FeedItemListItem[]; total: number } = useMemo(() => {
    if (isDefaultView) {
      return { items: initialItems.map(toFeedListItem), total: initialTotal };
    }
    if (payload) {
      return queryStaticFeed(payload.items, filters, STATIC_PAGE_SIZE.feed);
    }
    return { items: [], total: 0 };
  }, [payload, filters, isDefaultView, initialItems, initialTotal]);

  const base = feedFiltersToParams(filters);
  const pages = totalPages(total, STATIC_PAGE_SIZE.feed);

  const navigate = (href: string) => {
    router.push(asRoute(href), { scroll: false });
  };

  const updateFilter = (patch: Partial<Params>) => {
    navigate(buildHref(feedPath, { ...base, ...patch, page: undefined }));
  };

  const clearHrefFor = (key: string) => {
    const next: Params = { ...base, page: undefined };
    delete next[key];
    return buildHref(feedPath, next);
  };

  const activeSourceName = filters.source
    ? facets.sources.find((s) => s.id === filters.source)?.name
    : undefined;

  const chips = [
    ...(filters.topic
      ? [{ key: "topic", label: t.feed.chipTopic(topicNames[filters.topic] ?? filters.topic), href: clearHrefFor("topic") }]
      : []),
    ...(filters.type
      ? [{ key: "type", label: t.feed.chipType(getFeedItemTypeLabel(filters.type, locale)), href: clearHrefFor("type") }]
      : []),
    ...(filters.source
      ? [
          {
            key: "source",
            label: t.feed.chipSource(activeSourceName ? localizeSourceName(activeSourceName, locale) : filters.source),
            href: clearHrefFor("source"),
          },
        ]
      : []),
  ];

  const topicOptions = Object.entries(facets.topics)
    .map(([slug, count]) => ({
      value: slug,
      label: locale === "zh" ? `${topicNames[slug] ?? slug}（${count}）` : `${topicNames[slug] ?? slug} (${count})`,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, intlLocale(locale)));

  const activeLoadError = !isDefaultView && !payload ? loadError : null;
  const isLoadingFiltered = !payload && !isDefaultView && !activeLoadError;

  const retryLoad = () => {
    setLoadError(null);
    setRetryTick((tick) => tick + 1);
  };

  return (
    <div onClick={(event) => interceptSamePathClick(event, feedPath, navigate)}>
      <SearchParamsSync onChange={handleQueryChange} />
      <div className="mt-6 flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-ink-2">
            {t.feed.topicLabel}
            <span className="w-48">
              <Select
                name="topic"
                value={filters.topic ?? ""}
                onChange={(event) => updateFilter({ topic: event.target.value || undefined })}
              >
                <option value="">{t.common.all}</option>
                {topicOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </span>
          </label>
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
              href: buildHref(feedPath, { ...base, sort: undefined, page: undefined }),
            },
            {
              value: "score",
              label: t.feed.sortScore,
              href: buildHref(feedPath, { ...base, sort: "score", page: undefined }),
            },
          ]}
        />
      </div>

      <div className="mt-6 flex min-h-9 flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule-strong pb-2">
        <p className="font-mono text-[13px] leading-6 text-ink-2">
          {isLoadingFiltered ? t.feed.loadingIndex : t.feed.totalItems(total)}
        </p>
        <ActiveFilters chips={chips} locale={locale} />
      </div>

      {activeLoadError ? (
        <div className="border-b border-rule py-8">
          <p className="text-sm text-red">{activeLoadError}</p>
          <Button size="sm" onClick={retryLoad} className="mt-3">
            {t.common.retryLoadIndex}
          </Button>
        </div>
      ) : isLoadingFiltered ? (
        <p className="border-b border-rule py-8 text-sm text-ink-3">{t.feed.filteringItems}</p>
      ) : items.length === 0 ? (
        <div className="border-b border-rule py-10">
          <p className="font-display text-xl leading-snug">{t.feed.emptyTitle}</p>
          <p className="mt-2 max-w-[52ch] text-sm leading-relaxed text-ink-2">{t.feed.emptyHint}</p>
          {chips.length > 0 && (
            <Link
              href={asRoute(feedPath)}
              className="mt-rel-cluster inline-flex items-center gap-rel-tight border border-ink px-inset-control-compact-x py-inset-control-y text-sm leading-6 text-ink transition-colors hover:bg-ink hover:text-paper"
            >
              <X className="h-4 w-4" strokeWidth={1.5} aria-hidden />
              {t.common.clearFilters}
            </Link>
          )}
        </div>
      ) : (
        <ul className="border-t border-rule">
          {items.map((item) => (
            <FeedRow key={item.id} item={item} showSummary locale={locale} />
          ))}
        </ul>
      )}

      <Pagination
        page={filters.page}
        totalPages={pages}
        hrefFor={(page) => buildHref(feedPath, { ...base, page: page > 1 ? page : undefined })}
        locale={locale}
      />
    </div>
  );
}

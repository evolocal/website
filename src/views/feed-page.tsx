import { Rss } from "lucide-react";
import { Suspense } from "react";
import type { Metadata } from "next";

import { FeedRow } from "@/components/site/feed-row";
import { ActiveFilters, SortLinks } from "@/components/site/filters";
import { StaticFeedView } from "@/components/site/static-feed-view";
import { AutoSubmitForm } from "@/components/ui/auto-submit-form";
import { Select } from "@/components/ui/forms";
import { ListEmptyState } from "@/components/ui/list-state-feedback";
import { Pagination } from "@/components/ui/pagination";
import { SectionHeading } from "@/components/ui/section-heading";
import { ListSkeleton } from "@/components/ui/skeleton";
import { DEFAULT_LOCALE, ogLocale, type Locale } from "@/lib/i18n/config";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { buildLocaleAlternates, localizePath } from "@/lib/i18n/routing";
import { getSiteMeta, shareCardImages, SITE_URL } from "@/lib/site";
import { IS_STATIC_EXPORT } from "@/lib/static-export";
import {
  ALLOWED_PAGE_SIZES,
  DEFAULT_LIST_PAGE_SIZE,
  FEED_ITEM_TYPES,
  getFeedItemTypeLabel,
  localizeSourceName,
} from "@/modules/content/contracts";
import { buildHref, feedFiltersToParams, parseFeedFilters, totalPages, type Params } from "@/modules/content/filters";
import { getFeedFacets, listFeedItems } from "@/modules/content/queries";
import type { StaticFeedRecord } from "@/modules/static/types";

export function buildFeedMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  const t = getContentMessages(locale).feed;
  const site = getSiteMeta(locale);
  const path = localizePath("/feed", locale);

  return {
    metadataBase: new URL(SITE_URL),
    title: t.metaTitle,
    description: t.metaDescription(site.name),
    alternates: {
      ...buildLocaleAlternates("/feed", locale),
      types: {
        "application/rss+xml": `${SITE_URL}${localizePath("/feed.xml", locale)}`,
      },
    },
    openGraph: {
      images: shareCardImages(),
      type: "website",
      locale: ogLocale(locale),
      siteName: site.name,
      url: `${SITE_URL}${path}`,
      title: `${t.metaTitle} · ${site.name}`,
      description: t.metaDescription(site.name),
    },
  };
}

async function StaticFeedBody({ locale }: { locale: Locale }) {
  const defaultFilters = parseFeedFilters({});
  const [{ items, total, snapshotBefore }, facets] = await Promise.all([
    listFeedItems(defaultFilters),
    getFeedFacets(),
  ]);
  const initialItems: StaticFeedRecord[] = items.map((item) => ({
    ...item,
    publishedAt: item.publishedAt?.toISOString() ?? null,
    searchTitle: "",
    searchBody: "",
  }));

  return (
    <StaticFeedView
      initialItems={initialItems}
      initialTotal={total}
      initialSnapshotBefore={snapshotBefore}
      initialFacets={facets}
      locale={locale}
    />
  );
}

async function FeedBody({
  searchParams,
  locale,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  locale: Locale;
}) {
  const t = getContentMessages(locale);
  const feedPath = localizePath("/feed", locale);
  const filters = parseFeedFilters(await searchParams);
  const [{ items, total, page, pageSize, snapshotBefore }, facets] = await Promise.all([
    listFeedItems(filters),
    getFeedFacets(),
  ]);

  const resolvedFilters = { ...filters, page, pageSize };
  const base = feedFiltersToParams(resolvedFilters);
  const pages = totalPages(total, pageSize);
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
  const pinnedBefore = filters.sort === "latest" ? (filters.before ?? snapshotBefore) : undefined;
  const hrefForPage = (nextPage: number) =>
    buildHref(feedPath, {
      ...base,
      before:
        filters.sort === "latest" && (nextPage > 1 || filters.before !== undefined)
          ? pinnedBefore
          : undefined,
      page: nextPage > 1 ? nextPage : undefined,
    });
  const catalogTotal = Object.values(facets.types).reduce((sum, count) => sum + count, 0);
  const sentenceJoin = locale === "zh" ? "。" : ". ";

  const activeSourceName = filters.source
    ? facets.sources.find((s) => s.id === filters.source)?.name
    : undefined;

  const chips = [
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

  const hasActiveFilters = chips.length > 0 || filters.before !== undefined;

  return (
    <>
      <div className="mt-6 flex flex-wrap items-start justify-between gap-4">
        <AutoSubmitForm action={feedPath} className="flex flex-wrap items-center gap-3">
          {filters.sort !== "latest" && <input type="hidden" name="sort" value={filters.sort} />}
          {pageSize !== DEFAULT_LIST_PAGE_SIZE && (
            <input type="hidden" name="pageSize" value={pageSize} />
          )}
          <label className="flex items-center gap-2 text-sm text-ink-2">
            {t.feed.typeLabel}
            <span className="w-36">
              <Select name="type" defaultValue={filters.type ?? ""}>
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
              <Select name="source" defaultValue={filters.source ?? ""}>
                <option value="">{t.common.all}</option>
                {facets.sources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {localizeSourceName(source.name, locale)}
                  </option>
                ))}
              </Select>
            </span>
          </label>
        </AutoSubmitForm>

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

      <div className="mt-6 flex min-h-9 flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule-strong pb-2">
        <p className="font-mono text-[13px] leading-6 text-ink-2">{t.feed.totalItems(total)}</p>
        <ActiveFilters chips={chips} locale={locale} />
      </div>

      {items.length === 0 ? (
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
      ) : (
        <ul className="border-t border-rule">
          {items.map((item) => (
            <FeedRow key={item.id} item={item} showSummary locale={locale} />
          ))}
        </ul>
      )}

      <Pagination
        page={page}
        totalPages={pages}
        total={total}
        pageSize={pageSize}
        pageSizeOptions={ALLOWED_PAGE_SIZES}
        pageSizeHrefFor={pageSizeHrefFor}
        hrefFor={hrefForPage}
        locale={locale}
      />
    </>
  );
}

export function FeedPageView({
  searchParams,
  locale = DEFAULT_LOCALE,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  locale?: Locale;
}) {
  const t = getContentMessages(locale).feed;

  return (
    <div className="page-container py-10 lg:py-14">
      <SectionHeading
        as="h1"
        title={t.headingTitle}
        note={t.headingNote}
        actions={
          <a
            href={localizePath("/feed.xml", locale)}
            className="inline-flex items-center gap-1 text-seal hover:underline"
          >
            <Rss className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden />
            RSS
          </a>
        }
      />
      <Suspense fallback={<ListSkeleton rows={12} className="mt-8" />}>
        {IS_STATIC_EXPORT ? (
          <StaticFeedBody locale={locale} />
        ) : (
          <FeedBody searchParams={searchParams} locale={locale} />
        )}
      </Suspense>
    </div>
  );
}

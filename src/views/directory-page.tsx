import { Suspense } from "react";
import type { Metadata } from "next";

import {
  COMMUNITY_SPOTLIGHT_SLUG,
  CommunityToolSpotlight,
} from "@/components/site/community-tool-spotlight";
import { ActiveFilters, FilterPanel, SortLinks, directoryFilterGroups } from "@/components/site/filters";
import { FilterLayout } from "@/components/site/filter-layout";
import { StaticDirectoryView } from "@/components/site/static-directory-view";
import { hasVisibleToolMatch, ToolRow } from "@/components/site/tool-row";
import { JsonLd } from "@/components/ui/json-ld";
import { ListEmptyState } from "@/components/ui/list-state-feedback";
import { LiveSearchForm } from "@/components/ui/live-search-form";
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
} from "@/modules/content/filters";
import { getTool, getToolFacets, listTools } from "@/modules/content/queries";
import type { StaticToolRecord } from "@/modules/static/types";

export function buildDirectoryMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  const t = getContentMessages(locale).directory;
  const site = getSiteMeta(locale);
  const path = localizePath("/directory", locale);

  return {
    metadataBase: new URL(SITE_URL),
    title: t.metaTitle,
    description: t.metaDescription,
    alternates: buildLocaleAlternates("/directory", locale),
    openGraph: {
      images: shareCardImages(),
      type: "website",
      locale: ogLocale(locale),
      siteName: site.name,
      url: `${SITE_URL}${path}`,
      title: `${t.metaTitle} · ${site.name}`,
      description: t.metaDescription,
    },
  };
}

async function DirectoryBody({
  searchParams,
  locale,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  locale: Locale;
}) {
  const t = getContentMessages(locale);
  const directoryPath = localizePath("/directory", locale);
  const filters = parseToolFilters(await searchParams);
  const [{ items, total, page, pageSize }, facets, spotlightTool] = await Promise.all([
    listTools(filters),
    getToolFacets(),
    getTool(COMMUNITY_SPOTLIGHT_SLUG),
  ]);

  const resolvedFilters = { ...filters, page, pageSize };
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

  const pages = totalPages(total, pageSize);
  const hasActiveFilters = filters.q !== "" || chips.length > 0;
  const isEmptyCatalog = facets.total === 0;
  const sentenceJoin = locale === "zh" ? "。" : ". ";
  const hiddenParams = Object.fromEntries(
    Object.entries(base).flatMap(([key, value]) =>
      key === "q" || key === "page" || value === undefined || value === "" ? [] : [[key, String(value)]],
    ),
  );

  return (
    <>
      <CommunityToolSpotlight tool={spotlightTool} locale={locale} />

      <div className="mt-7 flex flex-wrap items-center justify-between gap-4">
        <LiveSearchForm
          action={directoryPath}
          defaultValue={filters.q}
          placeholder={t.directory.searchPlaceholder}
          className="w-full sm:max-w-md"
          hiddenParams={hiddenParams}
          locale={locale}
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
                {t.directory.totalTools(total, filters.q || undefined)}
              </p>
              {filters.q && total > 0 && (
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
            {items.length === 0 ? (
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
              page={page}
              totalPages={pages}
              total={total}
              pageSize={pageSize}
              pageSizeOptions={ALLOWED_PAGE_SIZES}
              pageSizeHrefFor={pageSizeHrefFor}
              hrefFor={(nextPage) => buildHref(directoryPath, paramsFor(nextPage))}
              locale={locale}
            />
          </>
        }
      />
    </>
  );
}

async function StaticDirectoryBody({ locale }: { locale: Locale }) {
  const defaultFilters = parseToolFilters({});
  const [{ items, total }, facets, spotlightTool] = await Promise.all([
    listTools(defaultFilters),
    getToolFacets(),
    getTool(COMMUNITY_SPOTLIGHT_SLUG),
  ]);
  const initialItems: StaticToolRecord[] = items.map((tool) => ({
    ...tool,
    verifiedAt: tool.verifiedAt?.toISOString() ?? null,
    searchTitle: "",
    searchBody: "",
  }));

  return (
    <>
      <CommunityToolSpotlight tool={spotlightTool} locale={locale} />
      <StaticDirectoryView
        initialItems={initialItems}
        initialTotal={total}
        initialFacets={facets}
        locale={locale}
      />
    </>
  );
}

export function DirectoryPageView({
  searchParams,
  locale = DEFAULT_LOCALE,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  locale?: Locale;
}) {
  const t = getContentMessages(locale).directory;
  const site = getSiteMeta(locale);
  const collectionLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `${t.metaTitle} · ${site.name}`,
    description: t.metaDescription,
    url: `${SITE_URL}${localizePath("/directory", locale)}`,
    inLanguage: locale === "zh" ? "zh-CN" : "en",
    isPartOf: {
      "@type": "WebSite",
      name: site.name,
      url: SITE_URL,
    },
  };

  return (
    <div className="page-container py-10 lg:py-14">
      <JsonLd data={collectionLd} />
      <SectionHeading as="h1" title={t.headingTitle} note={t.headingNote} />
      <Suspense fallback={<ListSkeleton rows={12} className="mt-8" />}>
        {IS_STATIC_EXPORT ? (
          <StaticDirectoryBody locale={locale} />
        ) : (
          <DirectoryBody searchParams={searchParams} locale={locale} />
        )}
      </Suspense>
    </div>
  );
}

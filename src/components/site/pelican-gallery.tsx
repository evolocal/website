"use client";

import { Search, X } from "lucide-react";
import { useCallback, useDeferredValue, useMemo, useState } from "react";

import {
  artworkKey,
  GalleryCard,
  GallerySkeleton,
  toPelicanLightboxItem,
} from "@/components/site/pelican-gallery-card";
import {
  filterPelicanArtworks,
  resolveLightboxRows,
} from "@/components/site/pelican-gallery-helpers";
import { useCatalogArtifactMeta } from "@/components/site/use-catalog-meta";
import {
  PELICAN_LOAD_ERROR_FALLBACK,
  PELICAN_PAGE_SIZE,
  usePelicanGallery,
} from "@/components/site/use-pelican-gallery";
import { CropMarks } from "@/components/ui/crop-marks";
import { Input } from "@/components/ui/forms";
import { LightboxDialog } from "@/components/ui/lightbox-dialog";
import { ListEmptyState, ListErrorStrip, OfflineNotice } from "@/components/ui/list-state-feedback";
import { ShowMoreFooter } from "@/components/ui/show-more-footer";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { isSupabaseBrowserConfigured } from "@/lib/supabase-browser";
import { resolveSubmissionMeta } from "@/modules/community/benchmark-rows";
import type { PublicBenchmarkSvg } from "@/modules/community/contracts";
import type { CatalogArtifactMeta } from "@/modules/community/official-catalog";

const VIRTUALIZE_THRESHOLD = 100;

interface PelicanGalleryProps {
  artifactMeta: Record<string, CatalogArtifactMeta>;
  officialCatalogSha256?: string | null;
  locale?: Locale;
}

export function PelicanGallery({
  artifactMeta,
  officialCatalogSha256 = null,
  locale: explicitLocale,
}: PelicanGalleryProps) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const messages = getBenchmarksMessages(locale);
  const t = messages.pelicanGallery;
  const configured = isSupabaseBrowserConfigured();
  const effectiveMeta = useCatalogArtifactMeta(artifactMeta, officialCatalogSha256);

  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearch = useDeferredValue(searchQuery);
  const hasSearch = deferredSearch.trim() !== "";

  const {
    gallery,
    status,
    initialError,
    loadMoreError,
    loadingMore,
    announcement,
    activeKey,
    deepLinkedRow,
    deepLinkNotice,
    cardBtnRefs,
    sentinelRef,
    persistSnapshot,
    loadMore,
    openArtwork,
    closeArtwork,
    retryInitial,
  } = usePelicanGallery({ configured, locale, searchActive: hasSearch });

  const metaOf = useCallback(
    (row: PublicBenchmarkSvg) => resolveSubmissionMeta(row, effectiveMeta[row.artifact_id]),
    [effectiveMeta],
  );
  const filteredRows = useMemo(
    () => filterPelicanArtworks(gallery.rows, deferredSearch, metaOf),
    [gallery.rows, deferredSearch, metaOf],
  );
  const lightboxRows = useMemo(
    () => resolveLightboxRows(filteredRows.length > 0 ? filteredRows : gallery.rows, deepLinkedRow),
    [filteredRows, gallery.rows, deepLinkedRow],
  );
  const lightboxItems = activeKey
    ? lightboxRows.map((row) => toPelicanLightboxItem(row, metaOf(row), messages))
    : [];

  const { rows, total, done } = gallery;
  const displayInitialError =
    initialError === PELICAN_LOAD_ERROR_FALLBACK ? t.loadErrorFallback : initialError;
  const displayLoadMoreError =
    loadMoreError === PELICAN_LOAD_ERROR_FALLBACK ? t.loadMoreErrorFallback : loadMoreError;

  if (status === "unconfigured") {
    return (
      <div className="space-y-4">
        <OfflineNotice locale={locale} />
        <div className="border-y border-rule py-6 text-sm text-ink-2">{t.unconfigured}</div>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="space-y-4">
        <OfflineNotice locale={locale} />
        <ListErrorStrip
          message={displayInitialError ?? t.loadErrorFallback}
          onRetry={retryInitial}
          locale={locale}
        />
      </div>
    );
  }

  if (status === "loading") {
    return (
      <div className="space-y-4">
        <OfflineNotice locale={locale} />
        <span className="sr-only">{t.loadingSr}</span>
        <GallerySkeleton />
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="space-y-4">
        <OfflineNotice locale={locale} />
        <div className="border-y border-rule py-8 text-sm leading-relaxed text-ink-2 text-pretty">
          {t.empty}
        </div>
      </div>
    );
  }

  const activeIndex = activeKey
    ? lightboxRows.findIndex((row) => artworkKey(row) === activeKey)
    : -1;
  const remaining = total !== null ? Math.max(0, total - rows.length) : null;
  const nextBatchCount = remaining !== null ? Math.min(PELICAN_PAGE_SIZE, remaining) : PELICAN_PAGE_SIZE;
  const virtualize = filteredRows.length > VIRTUALIZE_THRESHOLD;

  return (
    <div>
      <OfflineNotice locale={locale} className="mb-4" />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="font-mono text-xs text-ink-3">
          {hasSearch
            ? t.filteredSummary(filteredRows.length, rows.length)
            : t.countSummary(total ?? rows.length)}
        </p>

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
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            aria-label={t.searchAria}
            placeholder={t.searchPlaceholder}
            className="h-9 max-sm:min-h-11 border-rule-strong ps-8 pe-8 font-mono text-xs leading-4"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label={t.clearSearch}
              className="absolute end-1 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 cursor-pointer items-center justify-center text-ink-3 hover:text-ink"
            >
              <X size={14} strokeWidth={1.5} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {deepLinkNotice && (
        <p
          role="status"
          className="mb-4 border border-rule bg-surface-subtle px-3 py-2 font-mono text-xs text-ink-2"
        >
          {deepLinkNotice}
        </p>
      )}

      {filteredRows.length === 0 ? (
        <ListEmptyState
          kind="no-match"
          message={t.noSearchMatch}
          onReset={() => setSearchQuery("")}
          resetLabel={t.clearSearch}
          locale={locale}
        />
      ) : (
        <div className="relative">
          <CropMarks />
          <div
            role="list"
            className="grid grid-cols-2 border-s border-t border-rule sm:grid-cols-3 lg:grid-cols-4"
          >
            {filteredRows.map((row, index) => (
              <GalleryCard
                key={artworkKey(row)}
                row={row}
                meta={metaOf(row)}
                virtualize={virtualize}
                locale={locale}
                onOpen={openArtwork}
                onBeforeNavigate={persistSnapshot}
                buttonRef={(el) => {
                  cardBtnRefs.current[index] = el;
                }}
              />
            ))}
          </div>
        </div>
      )}

      <div ref={sentinelRef} aria-hidden="true" className="h-1 w-full" />

      <ShowMoreFooter
        shownCount={rows.length}
        totalCount={total}
        nextBatchCount={nextBatchCount}
        done={done}
        loading={loadingMore}
        error={displayLoadMoreError}
        onLoadMore={() => void loadMore("manual")}
        onRetry={() => void loadMore("manual")}
        announcement={announcement}
        locale={locale}
      />

      {activeIndex >= 0 && activeKey && (
        <LightboxDialog
          key={activeKey}
          items={lightboxItems}
          initialIndex={activeIndex}
          canvas
          zoomable
          cropMarks
          locale={locale}
          onClose={closeArtwork}
        />
      )}
    </div>
  );
}

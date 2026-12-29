"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  artworkCursor,
  artworkKey,
  artworkUrlId,
  findArtworkByUrlId,
  GalleryCard,
  GallerySkeleton,
  parsePelicanSavedData,
  toPelicanLightboxItem,
} from "@/components/site/pelican-gallery-card";
import { CropMarks } from "@/components/ui/crop-marks";
import { LightboxDialog } from "@/components/ui/lightbox-dialog";
import { ListErrorStrip, OfflineNotice } from "@/components/ui/list-state-feedback";
import { ShowMoreFooter } from "@/components/ui/show-more-footer";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import {
  clearListReturnSnapshot,
  readListReturnSnapshot,
  restoreScrollInstant,
  saveListReturnSnapshot,
} from "@/lib/list-return-state";
import { isSupabaseBrowserConfigured } from "@/lib/supabase-browser";
import { resolveSubmissionMeta } from "@/modules/community/benchmark-rows";
import { fetchPublicBenchmarkSvgsCursor } from "@/modules/community/client-paging-api";
import type { PublicBenchmarkSvg } from "@/modules/community/contracts";
import {
  mergeGalleryCursorPage,
  type GalleryState,
} from "@/modules/community/gallery-paging";
import {
  fetchOfficialCatalogIfChanged,
  type CatalogArtifactMeta,
} from "@/modules/community/official-catalog";

const PAGE_SIZE = 24;
const MAX_AUTO_LOADS = 2;
const VIRTUALIZE_THRESHOLD = 100;
const RETURN_KEY = "pelican-gallery";
const LOAD_ERROR_FALLBACK = "__pelican_load_error__";

const EMPTY_GALLERY: GalleryState<PublicBenchmarkSvg> = {
  rows: [],
  total: null,
  done: false,
  cursor: null,
  snapshotBefore: null,
};

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

type Status = "unconfigured" | "loading" | "error" | "ready";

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
  const listT = getCommonMessages(locale).listContinuation;
  const configured = isSupabaseBrowserConfigured();

  const [refreshedMeta, setRefreshedMeta] = useState<Record<string, CatalogArtifactMeta> | null>(
    null,
  );
  const [gallery, setGallery] = useState<GalleryState<PublicBenchmarkSvg>>(EMPTY_GALLERY);
  const [status, setStatus] = useState<Status>(configured ? "loading" : "unconfigured");
  const [initialError, setInitialError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [autoLoadsUsed, setAutoLoadsUsed] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [initialRetryTick, setInitialRetryTick] = useState(0);

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const restoredFromSnapshotRef = useRef(false);
  const pendingScrollRef = useRef<{ scrollY: number; openedItemKey?: string } | null>(null);
  const galleryRef = useRef(gallery);
  const autoLoadsUsedRef = useRef(autoLoadsUsed);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const cardBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pendingFocusIndexRef = useRef<number | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const deepLinkHandledRef = useRef(false);

  const hasInitialMeta = Object.keys(artifactMeta).length > 0;

  useEffect(() => {
    galleryRef.current = gallery;
    autoLoadsUsedRef.current = autoLoadsUsed;
  }, [gallery, autoLoadsUsed]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useIsomorphicLayoutEffect(() => {
    if (!configured) return;
    const snap = readListReturnSnapshot(RETURN_KEY);
    if (!snap) return;
    const saved = parsePelicanSavedData(snap.data);
    if (!saved || saved.gallery.rows.length === 0) return;
    restoredFromSnapshotRef.current = true;
    galleryRef.current = saved.gallery;
    autoLoadsUsedRef.current = saved.autoLoadsUsed;
    setGallery(saved.gallery);
    setAutoLoadsUsed(saved.autoLoadsUsed);
    setStatus("ready");
    pendingScrollRef.current = {
      scrollY: snap.scrollY,
      openedItemKey: snap.openedItemKey,
    };
    clearListReturnSnapshot(RETURN_KEY);
  }, [configured]);

  useIsomorphicLayoutEffect(() => {
    const pending = pendingScrollRef.current;
    if (!pending || status !== "ready" || gallery.rows.length === 0) return;
    pendingScrollRef.current = null;
    const selector = pending.openedItemKey
      ? `[data-artwork-key="${CSS.escape(pending.openedItemKey)}"]`
      : undefined;
    restoreScrollInstant({ scrollY: pending.scrollY, itemSelector: selector });
  }, [status, gallery.rows.length]);

  const persistSnapshot = useCallback((openedItemKey?: string) => {
    if (typeof window === "undefined") return;
    const current = galleryRef.current;
    if (current.rows.length === 0) return;
    saveListReturnSnapshot(RETURN_KEY, {
      scrollY: window.scrollY,
      openedItemKey,
      data: {
        gallery: current,
        autoLoadsUsed: autoLoadsUsedRef.current,
      },
    });
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onScroll = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        persistSnapshot();
      }, 150);
    };
    const onPageHide = () => {
      persistSnapshot();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", onPageHide);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [persistSnapshot]);

  useEffect(() => {
    let alive = true;
    void fetchOfficialCatalogIfChanged({
      knownSha256: officialCatalogSha256,
      hasInitialData: hasInitialMeta,
    }).then((fresh) => {
      if (alive && fresh) setRefreshedMeta(fresh.artifactMeta);
    });
    return () => {
      alive = false;
    };
  }, [officialCatalogSha256, hasInitialMeta]);

  useEffect(() => {
    if (!configured) return;
    if (restoredFromSnapshotRef.current && initialRetryTick === 0) return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    setStatus("loading");
    setInitialError(null);
    setLoadMoreError(null);

    void fetchPublicBenchmarkSvgsCursor({ pageSize: PAGE_SIZE })
      .then((page) => {
        if (!mountedRef.current || requestSeqRef.current !== seq) return;
        const { next } = mergeGalleryCursorPage(
          EMPTY_GALLERY,
          page,
          PAGE_SIZE,
          artworkKey,
          artworkCursor,
        );
        setGallery(next);
        setAutoLoadsUsed(0);
        setStatus("ready");
      })
      .catch((err: unknown) => {
        if (!mountedRef.current || requestSeqRef.current !== seq) return;
        setInitialError(
          err instanceof Error && err.message.trim() ? err.message.trim() : LOAD_ERROR_FALLBACK,
        );
        setStatus("error");
      });
  }, [configured, initialRetryTick]);

  const loadMore = useCallback(
    async (trigger: "auto" | "manual") => {
      const current = galleryRef.current;
      if (loadingMoreRef.current || current.done) return;
      loadingMoreRef.current = true;
      setLoadingMore(true);
      setLoadMoreError(null);
      const seq = requestSeqRef.current;
      const prevLength = current.rows.length;

      try {
        const page = await fetchPublicBenchmarkSvgsCursor({
          pageSize: PAGE_SIZE,
          cursor: current.cursor,
          before: current.snapshotBefore,
        });
        if (!mountedRef.current || requestSeqRef.current !== seq) return;
        const { next, addedCount } = mergeGalleryCursorPage(
          galleryRef.current,
          page,
          PAGE_SIZE,
          artworkKey,
          artworkCursor,
        );
        setGallery(next);
        if (trigger === "auto") {
          setAutoLoadsUsed((prev) => prev + 1);
        } else if (addedCount > 0) {
          pendingFocusIndexRef.current = prevLength;
          setAnnouncement(listT.loadedNMore(addedCount));
        }
      } catch (err: unknown) {
        if (!mountedRef.current || requestSeqRef.current !== seq) return;
        setLoadMoreError(
          err instanceof Error && err.message.trim() ? err.message.trim() : LOAD_ERROR_FALLBACK,
        );
      } finally {
        if (mountedRef.current && requestSeqRef.current === seq) {
          loadingMoreRef.current = false;
          setLoadingMore(false);
        }
      }
    },
    [listT],
  );

  useEffect(() => {
    const idx = pendingFocusIndexRef.current;
    if (idx === null) return;
    pendingFocusIndexRef.current = null;
    const btn = cardBtnRefs.current[idx];
    if (btn) {
      btn.focus();
    }
  }, [gallery.rows.length]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (
      !sentinel ||
      status !== "ready" ||
      autoLoadsUsed >= MAX_AUTO_LOADS ||
      loadingMore ||
      gallery.done ||
      Boolean(loadMoreError) ||
      gallery.rows.length === 0 ||
      typeof IntersectionObserver === "undefined"
    ) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          void loadMore("auto");
        }
      },
      { rootMargin: "500px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [status, autoLoadsUsed, loadingMore, gallery.done, loadMoreError, gallery.rows.length, loadMore]);

  useEffect(() => {
    if (status !== "ready" || deepLinkHandledRef.current || gallery.rows.length === 0) return;
    deepLinkHandledRef.current = true;
    const raw = new URLSearchParams(window.location.search).get("artwork");
    const found = findArtworkByUrlId(gallery.rows, raw);
    if (found) {
      const targetKey = artworkKey(found);
      void Promise.resolve().then(() => {
        if (mountedRef.current) setActiveKey(targetKey);
      });
    }
  }, [status, gallery.rows]);

  useEffect(() => {
    const onPopState = () => {
      const raw = new URLSearchParams(window.location.search).get("artwork");
      if (!raw) {
        setActiveKey(null);
        triggerRef.current?.focus();
        return;
      }
      const found = findArtworkByUrlId(galleryRef.current.rows, raw);
      setActiveKey(found ? artworkKey(found) : null);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const effectiveMeta = refreshedMeta ?? artifactMeta;
  const metaOf = (row: PublicBenchmarkSvg) =>
    resolveSubmissionMeta(row, effectiveMeta[row.artifact_id]);
  const lightboxItems = activeKey
    ? gallery.rows.map((row) => toPelicanLightboxItem(row, metaOf(row), messages))
    : [];

  const openArtwork = (row: PublicBenchmarkSvg, trigger: HTMLButtonElement) => {
    triggerRef.current = trigger;
    const key = artworkKey(row);
    setActiveKey(key);
    persistSnapshot(key);
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      params.set("artwork", artworkUrlId(row));
      window.history.pushState(null, "", `${window.location.pathname}?${params.toString()}`);
    }
  };

  const closeArtwork = () => {
    setActiveKey(null);
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.has("artwork")) {
        params.delete("artwork");
        const qs = params.toString();
        window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
      }
    }
    triggerRef.current?.focus();
  };

  const retryInitial = () => {
    restoredFromSnapshotRef.current = false;
    setInitialRetryTick((n) => n + 1);
  };

  const { rows, total, done } = gallery;
  const displayInitialError =
    initialError === LOAD_ERROR_FALLBACK ? t.loadErrorFallback : initialError;
  const displayLoadMoreError =
    loadMoreError === LOAD_ERROR_FALLBACK ? t.loadMoreErrorFallback : loadMoreError;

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

  const activeIndex = activeKey ? rows.findIndex((row) => artworkKey(row) === activeKey) : -1;
  const remaining = total !== null ? Math.max(0, total - rows.length) : null;
  const nextBatchCount = remaining !== null ? Math.min(PAGE_SIZE, remaining) : PAGE_SIZE;
  const virtualize = rows.length > VIRTUALIZE_THRESHOLD;

  return (
    <div>
      <OfflineNotice locale={locale} className="mb-4" />

      <p className="mb-3 font-mono text-xs text-ink-3">{t.countSummary(total ?? rows.length)}</p>
      <div className="relative">
        <CropMarks />
        <div
          role="list"
          className="grid grid-cols-2 border-s border-t border-rule sm:grid-cols-3 lg:grid-cols-4"
        >
          {rows.map((row, index) => (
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

      {activeIndex >= 0 && (
        <LightboxDialog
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

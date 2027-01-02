"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import {
  artworkCursor,
  artworkKey,
  artworkUrlId,
  findArtworkByUrlId,
  parsePelicanSavedData,
} from "@/components/site/pelican-gallery-card";
import {
  parseArtworkUrlId,
  resolveLightboxRows,
} from "@/components/site/pelican-gallery-helpers";
import type { Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import {
  clearListReturnSnapshot,
  readListReturnSnapshot,
  restoreScrollInstant,
  saveListReturnSnapshot,
} from "@/lib/list-return-state";
import {
  fetchPublicBenchmarkSvgById,
  fetchPublicBenchmarkSvgsCursor,
} from "@/modules/community/client-paging-api";
import type { PublicBenchmarkSvg } from "@/modules/community/contracts";
import {
  mergeGalleryCursorPage,
  type GalleryState,
} from "@/modules/community/gallery-paging";

export const PELICAN_PAGE_SIZE = 24;
const MAX_AUTO_LOADS = 2;
const RETURN_KEY = "pelican-gallery";
export const PELICAN_LOAD_ERROR_FALLBACK = "__pelican_load_error__";

const EMPTY_GALLERY: GalleryState<PublicBenchmarkSvg> = {
  rows: [],
  total: null,
  done: false,
  cursor: null,
  snapshotBefore: null,
};

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

export type PelicanGalleryStatus = "unconfigured" | "loading" | "error" | "ready";

export function usePelicanGallery({
  configured,
  locale,
  searchActive,
}: {
  configured: boolean;
  locale: Locale;
  searchActive: boolean;
}) {
  const t = getBenchmarksMessages(locale).pelicanGallery;
  const listT = getCommonMessages(locale).listContinuation;

  const [gallery, setGallery] = useState<GalleryState<PublicBenchmarkSvg>>(EMPTY_GALLERY);
  const [status, setStatus] = useState<PelicanGalleryStatus>(
    configured ? "loading" : "unconfigured",
  );
  const [initialError, setInitialError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [autoLoadsUsed, setAutoLoadsUsed] = useState(0);
  const [announcement, setAnnouncement] = useState("");
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [deepLinkedRow, setDeepLinkedRow] = useState<PublicBenchmarkSvg | null>(null);
  const [deepLinkNotice, setDeepLinkNotice] = useState<string | null>(null);
  const [initialRetryTick, setInitialRetryTick] = useState(0);

  const mountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const restoredFromSnapshotRef = useRef(false);
  const pendingScrollRef = useRef<{ scrollY: number; openedItemKey?: string } | null>(null);
  const galleryRef = useRef(gallery);
  const deepLinkedRef = useRef<PublicBenchmarkSvg | null>(null);
  const autoLoadsUsedRef = useRef(autoLoadsUsed);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const cardBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pendingFocusIndexRef = useRef<number | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const deepLinkHandledRef = useRef(false);
  const deepLinkSeqRef = useRef(0);

  useEffect(() => {
    galleryRef.current = gallery;
    autoLoadsUsedRef.current = autoLoadsUsed;
    deepLinkedRef.current = deepLinkedRow;
  }, [gallery, autoLoadsUsed, deepLinkedRow]);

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
    pendingScrollRef.current = { scrollY: snap.scrollY, openedItemKey: snap.openedItemKey };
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
      data: { gallery: current, autoLoadsUsed: autoLoadsUsedRef.current },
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
    const onPageHide = () => persistSnapshot();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", onPageHide);
    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [persistSnapshot]);

  useEffect(() => {
    if (!configured) return;
    if (restoredFromSnapshotRef.current && initialRetryTick === 0) return;
    const seq = requestSeqRef.current + 1;
    requestSeqRef.current = seq;
    setStatus("loading");
    setInitialError(null);
    setLoadMoreError(null);

    void fetchPublicBenchmarkSvgsCursor({ pageSize: PELICAN_PAGE_SIZE })
      .then((page) => {
        if (!mountedRef.current || requestSeqRef.current !== seq) return;
        const { next } = mergeGalleryCursorPage(
          EMPTY_GALLERY,
          page,
          PELICAN_PAGE_SIZE,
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
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : PELICAN_LOAD_ERROR_FALLBACK,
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
          pageSize: PELICAN_PAGE_SIZE,
          cursor: current.cursor,
          before: current.snapshotBefore,
        });
        if (!mountedRef.current || requestSeqRef.current !== seq) return;
        const { next, addedCount } = mergeGalleryCursorPage(
          galleryRef.current,
          page,
          PELICAN_PAGE_SIZE,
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
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : PELICAN_LOAD_ERROR_FALLBACK,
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

  const openDeepLinkedId = useCallback(
    async (raw: string | null) => {
      if (!raw) return;
      const reqSeq = deepLinkSeqRef.current + 1;
      deepLinkSeqRef.current = reqSeq;
      const pool = resolveLightboxRows(galleryRef.current.rows, deepLinkedRef.current);
      const localMatch = findArtworkByUrlId(pool, raw);
      if (localMatch) {
        setDeepLinkNotice(null);
        setActiveKey(artworkKey(localMatch));
        return;
      }
      const parsed = parseArtworkUrlId(raw);
      if (!parsed) {
        setDeepLinkNotice(t.deepLinkNotFound);
        return;
      }
      try {
        const fetched = await fetchPublicBenchmarkSvgById(parsed.submissionId, parsed.caseId);
        if (!mountedRef.current || deepLinkSeqRef.current !== reqSeq) return;
        if (
          typeof window !== "undefined" &&
          new URLSearchParams(window.location.search).get("artwork") !== raw
        ) {
          return;
        }
        if (fetched) {
          setDeepLinkedRow(fetched);
          setDeepLinkNotice(null);
          setActiveKey(artworkKey(fetched));
        } else {
          setDeepLinkNotice(t.deepLinkNotFound);
        }
      } catch {
        if (!mountedRef.current || deepLinkSeqRef.current !== reqSeq) return;
        setDeepLinkNotice(t.deepLinkNotFound);
      }
    },
    [t.deepLinkNotFound],
  );

  useEffect(() => {
    const idx = pendingFocusIndexRef.current;
    if (idx === null) return;
    pendingFocusIndexRef.current = null;
    cardBtnRefs.current[idx]?.focus();
  }, [gallery.rows.length]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (
      !sentinel ||
      status !== "ready" ||
      searchActive ||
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
        if (entries.some((entry) => entry.isIntersecting)) void loadMore("auto");
      },
      { rootMargin: "500px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [status, searchActive, autoLoadsUsed, loadingMore, gallery.done, loadMoreError, gallery.rows.length, loadMore]);

  useEffect(() => {
    if (status !== "ready" || deepLinkHandledRef.current) return;
    deepLinkHandledRef.current = true;
    const raw = new URLSearchParams(window.location.search).get("artwork");
    if (raw) void openDeepLinkedId(raw);
  }, [status, openDeepLinkedId]);

  useEffect(() => {
    const onPopState = () => {
      const raw = new URLSearchParams(window.location.search).get("artwork");
      if (!raw) {
        deepLinkSeqRef.current += 1;
        setActiveKey(null);
        setDeepLinkedRow(null);
        setDeepLinkNotice(null);
        triggerRef.current?.focus();
        return;
      }
      void openDeepLinkedId(raw);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [openDeepLinkedId]);

  const openArtwork = (row: PublicBenchmarkSvg, trigger: HTMLButtonElement) => {
    deepLinkSeqRef.current += 1;
    triggerRef.current = trigger;
    const key = artworkKey(row);
    setDeepLinkedRow(null);
    setDeepLinkNotice(null);
    setActiveKey(key);
    persistSnapshot(key);
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      params.set("artwork", artworkUrlId(row));
      window.history.pushState(null, "", `${window.location.pathname}?${params.toString()}`);
    }
  };

  const closeArtwork = () => {
    deepLinkSeqRef.current += 1;
    setActiveKey(null);
    setDeepLinkedRow(null);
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

  return {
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
  };
}

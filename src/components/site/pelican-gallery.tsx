"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { ModelIdentity } from "@/components/site/benchmarks-model-cells";
import { Button } from "@/components/ui/button";
import { CropMarks } from "@/components/ui/crop-marks";
import { LightboxDialog } from "@/components/ui/lightbox-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { isSupabaseBrowserConfigured } from "@/lib/supabase-browser";
import { resolveSubmissionMeta } from "@/modules/community/benchmark-rows";
import { fetchPublicBenchmarkSvgs } from "@/modules/community/client-api";
import type { PublicBenchmarkSvg } from "@/modules/community/contracts";
import { mergeGalleryPage, type GalleryState } from "@/modules/community/gallery-paging";
import {
  fetchOfficialCatalogIfChanged,
  type CatalogArtifactMeta,
} from "@/modules/community/official-catalog";
import { svgDataUri } from "@/modules/community/svg-thumb";

const PAGE_SIZE = 24;
const LOAD_ERROR_FALLBACK = "__pelican_load_error__";

const EMPTY_GALLERY: GalleryState<PublicBenchmarkSvg> = { rows: [], total: null, done: false };

type Status = "unconfigured" | "loading" | "error" | "ready";

interface PelicanGalleryProps {
  artifactMeta: Record<string, CatalogArtifactMeta>;
  officialCatalogSha256?: string | null;
  locale?: Locale;
}

function artworkKey(row: PublicBenchmarkSvg): string {
  return `${row.submission_id}:${row.case_id}`;
}

function artworkCaption(row: PublicBenchmarkSvg, meta?: CatalogArtifactMeta): string {
  const title = meta?.title || row.artifact_id;
  const label = meta?.quantization ? `${title} (${meta.quantization})` : title;
  return `${label} · ${row.hardware_label} · ${row.engine}`;
}

function GalleryCard({
  row,
  meta,
  onOpen,
  locale,
}: {
  row: PublicBenchmarkSvg;
  meta?: CatalogArtifactMeta;
  onOpen: (row: PublicBenchmarkSvg, trigger: HTMLButtonElement) => void;
  locale: Locale;
}) {
  const t = getBenchmarksMessages(locale).pelicanGallery;
  const src = svgDataUri(row.svg);
  const caption = artworkCaption(row, meta);
  const verifiedDate = row.verified_at.slice(0, 10);
  return (
    <li className="row-span-4 grid grid-rows-[subgrid] border-b border-e border-rule">
      <button
        type="button"
        onClick={(event) => onOpen(row, event.currentTarget)}
        aria-haspopup="dialog"
        aria-label={t.zoomAria(caption)}
        className="group block aspect-square w-full cursor-zoom-in bg-canvas p-inset-nested-sm focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ink"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={caption}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-contain"
        />
      </button>
      <div className="border-t border-rule px-inset-nested-sm pt-inset-nested-sm pb-rel-tight">
        <ModelIdentity
          artifactId={row.artifact_id}
          title={meta?.title}
          quantization={meta?.quantization}
          modelPublisher={meta?.model_publisher}
          artifactPublisher={meta?.artifact_publisher}
          baseModel={meta?.base_model}
          sources={meta?.sources}
          compact
          showLinks={false}
          locale={locale}
        />
      </div>
      <p className="px-inset-nested-sm pb-rel-tight font-mono text-[11px] leading-relaxed text-ink-3">
        {row.hardware_label}
        <br />
        {row.engine} · {row.backend}
        {row.reasoning_mode === "on" && <span className="text-seal"> · {t.reasoningOn}</span>}
        {row.speed_tps !== null && <> · {row.speed_tps.toFixed(1)} tok/s</>}
      </p>
      <p className="flex items-baseline justify-between gap-rel-tight self-end px-inset-nested-sm pt-rel-atomic pb-inset-nested-sm font-mono text-[11px] text-ink-3">
        {row.submitter_login ? (
          <Link
            href={asRoute(localizePath(`/u?login=${encodeURIComponent(row.submitter_login)}`, locale))}
            className="truncate hover:text-seal"
          >
            @{row.submitter_login}
          </Link>
        ) : (
          <span>{t.anonymous}</span>
        )}
        <span
          className="inline-flex shrink-0 items-center gap-rel-atomic tabular-nums"
          title={t.verifiedDate(verifiedDate)}
        >
          <Check aria-hidden="true" size={12} strokeWidth={1.5} className="text-seal" />
          <time dateTime={verifiedDate}>{verifiedDate}</time>
        </span>
      </p>
    </li>
  );
}

function GallerySkeleton() {
  return (
    <ul aria-hidden className="grid grid-cols-2 border-s border-t border-rule sm:grid-cols-3 lg:grid-cols-4">
      {Array.from({ length: 8 }, (_, index) => (
        <li key={index} className="border-b border-e border-rule">
          <Skeleton className="aspect-square w-full" />
          <div className="space-y-2 border-t border-rule px-inset-nested-sm py-inset-nested-sm">
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
        </li>
      ))}
    </ul>
  );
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
  const [refreshedMeta, setRefreshedMeta] = useState<Record<string, CatalogArtifactMeta> | null>(null);
  const [gallery, setGallery] = useState<GalleryState<PublicBenchmarkSvg>>(EMPTY_GALLERY);
  const [status, setStatus] = useState<Status>(configured ? "loading" : "unconfigured");
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [active, setActive] = useState<PublicBenchmarkSvg | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const hasInitialMeta = Object.keys(artifactMeta).length > 0;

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
    let alive = true;
    void fetchPublicBenchmarkSvgs(0, PAGE_SIZE - 1)
      .then((page) => {
        if (!alive) return;
        setGallery(mergeGalleryPage(EMPTY_GALLERY, page, PAGE_SIZE, artworkKey));
        setStatus("ready");
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setError(err instanceof Error && err.message ? err.message : LOAD_ERROR_FALLBACK);
        setStatus("error");
      });
    return () => {
      alive = false;
    };
  }, [configured]);

  const loadMore = () => {
    setLoadingMore(true);
    setError(null);
    const offset = gallery.rawOffset ?? rows.length;
    fetchPublicBenchmarkSvgs(offset, offset + PAGE_SIZE - 1)
      .then((page) => setGallery((prev) => mergeGalleryPage(prev, page, PAGE_SIZE, artworkKey)))
      .catch((err: unknown) =>
        setError(err instanceof Error && err.message ? err.message : LOAD_ERROR_FALLBACK),
      )
      .finally(() => setLoadingMore(false));
  };

  const { rows, total, done } = gallery;
  const effectiveMeta = refreshedMeta ?? artifactMeta;
  const metaOf = (row: PublicBenchmarkSvg) => resolveSubmissionMeta(row, effectiveMeta[row.artifact_id]);
  const displayError = error === LOAD_ERROR_FALLBACK ? t.loadErrorFallback : error;

  const openArtwork = (row: PublicBenchmarkSvg, trigger: HTMLButtonElement) => {
    triggerRef.current = trigger;
    setActive(row);
  };

  const closeArtwork = () => {
    setActive(null);
    triggerRef.current?.focus();
  };

  if (status === "unconfigured") {
    return (
      <div className="border-y border-rule py-6 text-sm text-ink-2">
        {t.unconfigured}
      </div>
    );
  }
  if (status === "error") {
    return <div className="border border-red bg-red-tint p-4 text-sm text-red">{displayError}</div>;
  }
  if (status === "loading") {
    return (
      <div>
        <span className="sr-only">{t.loadingSr}</span>
        <GallerySkeleton />
      </div>
    );
  }
  if (rows.length === 0) {
    return (
      <div className="border-y border-rule py-8 text-sm leading-relaxed text-ink-2 text-pretty">
        {t.empty}
      </div>
    );
  }

  const activeMeta = active ? metaOf(active) : undefined;
  const activeCaption = active ? artworkCaption(active, activeMeta) : "";
  const activeSources = activeMeta?.sources ?? [];
  const activePrimarySource = activeSources[0];
  const activeSourceLinks = activeSources.map((src) => {
    const platformName = src.platform === "huggingface" ? "Hugging Face" : "ModelScope";
    return {
      label: `${platformName} · ${src.repo}`,
      href: src.url,
      title: messages.modelCells.platformTitle(platformName, src.repo),
    };
  });
  const activeOpenExternalLabel = activePrimarySource
    ? messages.modelCells.platformTitle(
        activePrimarySource.platform === "huggingface" ? "Hugging Face" : "ModelScope",
        activePrimarySource.repo,
      )
    : undefined;

  return (
    <div>
      <p className="mb-3 font-mono text-xs text-ink-3">
        {t.countSummary(total ?? rows.length)}
      </p>
      <div className="relative">
        <CropMarks />
        <ul className="grid grid-cols-2 border-s border-t border-rule sm:grid-cols-3 lg:grid-cols-4">
          {rows.map((row) => (
            <GalleryCard
              key={artworkKey(row)}
              row={row}
              meta={metaOf(row)}
              onOpen={openArtwork}
              locale={locale}
            />
          ))}
        </ul>
      </div>
      {displayError && <p className="mt-4 text-sm text-red">{displayError}</p>}
      {!done && (
        <div className="mt-6 flex justify-center">
          <Button
            variant="outline"
            size="sm"
            onClick={loadMore}
            disabled={loadingMore}
            className="h-9 border-rule-strong text-xs tracking-normal text-ink-2 normal-case hover:border-ink"
          >
            {loadingMore ? t.loadingMore : t.loadMore(rows.length, total)}
          </Button>
        </div>
      )}
      {active && (
        <LightboxDialog
          items={[
            {
              id: artworkKey(active),
              src: svgDataUri(active.svg),
              alt: activeCaption,
              caption: activeCaption,
              externalHref: activeSources.length === 1 ? activePrimarySource?.url : undefined,
              links: activeSourceLinks.length > 0 ? activeSourceLinks : undefined,
            },
          ]}
          canvas
          zoomable
          showOpenExternal={activeSources.length === 1 && Boolean(activePrimarySource?.url)}
          cropMarks
          locale={locale}
          labels={activeOpenExternalLabel ? { openExternal: activeOpenExternalLabel } : undefined}
          onClose={closeArtwork}
        />
      )}
    </div>
  );
}

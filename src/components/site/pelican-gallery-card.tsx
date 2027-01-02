"use client";

import { Check } from "lucide-react";
import Link from "next/link";

import { EngineInline } from "@/components/site/benchmarks-engine-logo";
import { ModelIdentity } from "@/components/site/benchmarks-model-cells";
import type { LightboxImageItem } from "@/components/ui/lightbox-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type { Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages, type BenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import type { PublicBenchmarkSvg } from "@/modules/community/contracts";
import type { GalleryCursor, GalleryState } from "@/modules/community/gallery-paging";
import type { CatalogArtifactMeta } from "@/modules/community/official-catalog";
import { svgDataUri } from "@/modules/community/svg-thumb";

export interface PelicanSavedData {
  gallery: GalleryState<PublicBenchmarkSvg>;
  autoLoadsUsed: number;
}

export function artworkKey(row: PublicBenchmarkSvg): string {
  return `${row.submission_id}:${row.case_id}`;
}

export function artworkUrlId(row: PublicBenchmarkSvg): string {
  return `${row.submission_id}-${row.case_id}`;
}

export function artworkCursor(row: PublicBenchmarkSvg): GalleryCursor {
  return {
    verifiedAt: row.verified_at,
    submissionId: row.submission_id,
    caseId: row.case_id,
  };
}

export function findArtworkByUrlId(
  rows: readonly PublicBenchmarkSvg[],
  rawId: string | null,
): PublicBenchmarkSvg | null {
  if (!rawId) return null;
  const trimmed = rawId.trim();
  if (!trimmed) return null;
  return (
    rows.find((row) => artworkUrlId(row) === trimmed || artworkKey(row) === trimmed) ?? null
  );
}

export function artworkCaption(row: PublicBenchmarkSvg, meta?: CatalogArtifactMeta): string {
  const title = meta?.title || row.artifact_id;
  const label = meta?.quantization ? `${title} (${meta.quantization})` : title;
  return `${label} · ${row.hardware_label} · ${row.engine}`;
}

export function toPelicanLightboxItem(
  row: PublicBenchmarkSvg,
  meta: CatalogArtifactMeta | undefined,
  messages: BenchmarksMessages,
): LightboxImageItem {
  const caption = artworkCaption(row, meta);
  const sources = meta?.sources ?? [];
  const primary = sources[0];
  const links = sources.map((src) => {
    const platformName = src.platform === "huggingface" ? "Hugging Face" : "ModelScope";
    return {
      label: `${platformName} · ${src.repo}`,
      href: src.url,
      title: messages.modelCells.platformTitle(platformName, src.repo),
    };
  });
  return {
    id: artworkKey(row),
    src: svgDataUri(row.svg),
    alt: caption,
    caption,
    externalHref: sources.length === 1 ? primary?.url : undefined,
    links: links.length > 0 ? links : undefined,
    copyText: row.svg,
    copyLabel: messages.pelicanGallery.copySvg,
    copiedLabel: messages.pelicanGallery.copiedSvg,
  };
}

function isPlainObj(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isPublicBenchmarkSvg(value: unknown): value is PublicBenchmarkSvg {
  if (!isPlainObj(value)) return false;
  return (
    typeof value.submission_id === "number" &&
    typeof value.case_id === "string" &&
    typeof value.artifact_id === "string" &&
    typeof value.hardware_label === "string" &&
    typeof value.engine === "string" &&
    typeof value.backend === "string" &&
    typeof value.svg === "string" &&
    typeof value.verified_at === "string"
  );
}

function parseSavedCursor(raw: unknown): GalleryCursor | null {
  if (!isPlainObj(raw)) return null;
  if (
    typeof raw.verifiedAt === "string" &&
    typeof raw.submissionId === "number" &&
    typeof raw.caseId === "string"
  ) {
    return {
      verifiedAt: raw.verifiedAt,
      submissionId: raw.submissionId,
      caseId: raw.caseId,
    };
  }
  return null;
}

export function parsePelicanSavedData(raw: unknown): PelicanSavedData | null {
  if (!isPlainObj(raw)) return null;
  if (typeof raw.autoLoadsUsed !== "number" || !Number.isFinite(raw.autoLoadsUsed)) return null;
  if (!isPlainObj(raw.gallery)) return null;
  const rawGallery = raw.gallery;
  if (!Array.isArray(rawGallery.rows) || typeof rawGallery.done !== "boolean") return null;
  const rows: PublicBenchmarkSvg[] = [];
  for (const item of rawGallery.rows) {
    if (!isPublicBenchmarkSvg(item)) return null;
    rows.push(item);
  }
  const total =
    typeof rawGallery.total === "number" && Number.isFinite(rawGallery.total)
      ? rawGallery.total
      : null;
  const snapshotBefore =
    typeof rawGallery.snapshotBefore === "string" ? rawGallery.snapshotBefore : null;
  const cursor = parseSavedCursor(rawGallery.cursor);
  return {
    autoLoadsUsed: Math.max(0, Math.trunc(raw.autoLoadsUsed)),
    gallery: {
      rows,
      total,
      done: rawGallery.done,
      cursor,
      snapshotBefore,
    },
  };
}

interface GalleryCardDataProps {
  row: PublicBenchmarkSvg;
  meta?: CatalogArtifactMeta;
  virtualize: boolean;
  locale: Locale;
}

interface GalleryCardInteractionProps {
  onOpen: (row: PublicBenchmarkSvg, trigger: HTMLButtonElement) => void;
  onBeforeNavigate: (key: string) => void;
  buttonRef?: (el: HTMLButtonElement | null) => void;
}

export function GalleryCard({
  row,
  meta,
  virtualize,
  locale,
  onOpen,
  onBeforeNavigate,
  buttonRef,
}: GalleryCardDataProps & GalleryCardInteractionProps) {
  const t = getBenchmarksMessages(locale).pelicanGallery;
  const key = artworkKey(row);
  const src = svgDataUri(row.svg);
  const caption = artworkCaption(row, meta);
  const verifiedDate = row.verified_at.slice(0, 10);

  return (
    <article
      role="listitem"
      data-artwork-key={key}
      className={cn(
        "flex flex-col border-b border-e border-rule",
        virtualize && "[content-visibility:auto] [contain-intrinsic-size:280px_360px]",
      )}
    >
      <button
        ref={buttonRef}
        type="button"
        onClick={(event) => onOpen(row, event.currentTarget)}
        aria-haspopup="dialog"
        aria-label={t.zoomAria(caption)}
        className="group block aspect-square w-full cursor-zoom-in bg-canvas p-inset-nested-sm focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ink"
      >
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
      <div className="flex-1 px-inset-nested-sm pb-rel-tight font-mono text-[11px] leading-relaxed text-ink-3">
        <p>{row.hardware_label}</p>
        <div className="mt-1 flex flex-wrap items-center gap-1">
          <EngineInline engine={row.engine} tone="ink-2" />
          <span>· {row.backend}</span>
          {row.reasoning_mode === "on" && <span className="text-seal">· {t.reasoningOn}</span>}
          {row.speed_tps !== null && <span>· {row.speed_tps.toFixed(1)} tok/s</span>}
        </div>
      </div>
      <p className="mt-auto flex items-center justify-between gap-rel-tight px-inset-nested-sm pt-rel-atomic pb-inset-nested-sm font-mono text-[11px] leading-4 text-ink-3">
        {row.submitter_login ? (
          <Link
            href={asRoute(localizePath(`/u?login=${encodeURIComponent(row.submitter_login)}`, locale))}
            onClick={() => onBeforeNavigate(key)}
            className="inline-flex max-sm:min-h-11 items-center truncate hover:text-seal"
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
          <Check aria-hidden="true" size={12} strokeWidth={1.5} className="shrink-0 text-seal" />
          <time className="optical-trim" dateTime={verifiedDate}>{verifiedDate}</time>
        </span>
      </p>
    </article>
  );
}

export function GallerySkeleton() {
  return (
    <div
      aria-hidden="true"
      className="grid grid-cols-2 border-s border-t border-rule sm:grid-cols-3 lg:grid-cols-4"
    >
      {Array.from({ length: 8 }, (_, index) => (
        <div key={index} className="border-b border-e border-rule">
          <Skeleton className="aspect-square w-full" />
          <div className="space-y-2 border-t border-rule px-inset-nested-sm py-inset-nested-sm">
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
        </div>
      ))}
    </div>
  );
}

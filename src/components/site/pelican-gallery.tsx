"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { ModelIdentity } from "@/components/site/benchmarks-model-cells";
import { ImageLightbox } from "@/components/ui/article-image";
import { CropMarks } from "@/components/ui/crop-marks";
import { Skeleton } from "@/components/ui/skeleton";
import { isSupabaseBrowserConfigured } from "@/lib/supabase-browser";
import { resolveSubmissionMeta } from "@/modules/community/benchmark-rows";
import { fetchPublicBenchmarkSvgs } from "@/modules/community/client-api";
import type { PublicBenchmarkSvg } from "@/modules/community/contracts";
import {
  fetchOfficialCatalogBrowser,
  type CatalogArtifactMeta,
} from "@/modules/community/official-catalog";
import { mergeGalleryPage, type GalleryState } from "@/modules/community/gallery-paging";
import { svgDataUri } from "@/modules/community/svg-thumb";

const PAGE_SIZE = 24;

const EMPTY_GALLERY: GalleryState<PublicBenchmarkSvg> = { rows: [], total: null, done: false };

type Status = "unconfigured" | "loading" | "error" | "ready";

interface PelicanGalleryProps {
  artifactMeta: Record<string, CatalogArtifactMeta>;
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
}: {
  row: PublicBenchmarkSvg;
  meta?: CatalogArtifactMeta;
  onOpen: (row: PublicBenchmarkSvg, trigger: HTMLButtonElement) => void;
}) {
  const src = svgDataUri(row.svg);
  const caption = artworkCaption(row, meta);
  return (
    <li className="flex flex-col border-b border-r border-rule">
      <button
        type="button"
        onClick={(event) => onOpen(row, event.currentTarget)}
        aria-haspopup="dialog"
        aria-label={`放大查看：${caption}`}
        className="group block aspect-square w-full cursor-zoom-in bg-canvas p-3 focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ink"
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
      <div className="flex flex-1 flex-col gap-2 border-t border-rule px-3 py-2.5">
        <ModelIdentity
          artifactId={row.artifact_id}
          title={meta?.title}
          quantization={meta?.quantization}
          modelPublisher={meta?.model_publisher}
          artifactPublisher={meta?.artifact_publisher}
          sources={meta?.sources}
          compact
        />
        <p className="font-mono text-[11px] leading-relaxed text-ink-3">
          {row.hardware_label}
          <br />
          {row.engine} · {row.backend}
          {row.reasoning_mode === "on" && <span className="text-seal"> · 推理 ON</span>}
          {row.speed_tps !== null && <> · {row.speed_tps.toFixed(1)} tok/s</>}
        </p>
        <p className="mt-auto flex items-baseline justify-between gap-2 pt-1 font-mono text-[11px] text-ink-3">
          {row.submitter_login ? (
            <Link
              href={`/u?login=${encodeURIComponent(row.submitter_login)}` as "/u"}
              className="truncate hover:text-seal"
            >
              @{row.submitter_login}
            </Link>
          ) : (
            <span>匿名</span>
          )}
          <span className="shrink-0 tabular-nums">核实 {row.verified_at.slice(0, 10)}</span>
        </p>
      </div>
    </li>
  );
}

function GallerySkeleton() {
  return (
    <ul aria-hidden className="grid grid-cols-2 border-l border-t border-rule sm:grid-cols-3 lg:grid-cols-4">
      {Array.from({ length: 8 }, (_, index) => (
        <li key={index} className="border-b border-r border-rule">
          <Skeleton className="aspect-square w-full" />
          <div className="space-y-2 border-t border-rule px-3 py-3">
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
        </li>
      ))}
    </ul>
  );
}

export function PelicanGallery({ artifactMeta }: PelicanGalleryProps) {
  const configured = isSupabaseBrowserConfigured();
  const [refreshedMeta, setRefreshedMeta] = useState<Record<string, CatalogArtifactMeta> | null>(null);
  const [gallery, setGallery] = useState<GalleryState<PublicBenchmarkSvg>>(EMPTY_GALLERY);
  const [status, setStatus] = useState<Status>(configured ? "loading" : "unconfigured");
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [active, setActive] = useState<PublicBenchmarkSvg | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    let alive = true;
    void fetchOfficialCatalogBrowser().then((fresh) => {
      if (alive && fresh) setRefreshedMeta(fresh.artifactMeta);
    });
    return () => {
      alive = false;
    };
  }, []);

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
        setError(err instanceof Error ? err.message : "加载作品失败");
        setStatus("error");
      });
    return () => {
      alive = false;
    };
  }, [configured]);

  const loadMore = () => {
    setLoadingMore(true);
    setError(null);
    fetchPublicBenchmarkSvgs(rows.length, rows.length + PAGE_SIZE - 1)
      .then((page) => setGallery((prev) => mergeGalleryPage(prev, page, PAGE_SIZE, artworkKey)))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "加载作品失败"))
      .finally(() => setLoadingMore(false));
  };

  const { rows, total, done } = gallery;
  const effectiveMeta = refreshedMeta ?? artifactMeta;
  const metaOf = (row: PublicBenchmarkSvg) => resolveSubmissionMeta(row, effectiveMeta[row.artifact_id]);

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
        当前环境未配置 Supabase 客户端变量，社区作品将在配置完成后自动加载。
      </div>
    );
  }
  if (status === "error") {
    return <div className="border border-red bg-red-tint p-4 text-sm text-red">{error}</div>;
  }
  if (status === "loading") {
    return (
      <div>
        <span className="sr-only">正在加载社区作品</span>
        <GallerySkeleton />
      </div>
    );
  }
  if (rows.length === 0) {
    return (
      <div className="border-y border-rule py-8 text-sm leading-relaxed text-ink-2 text-pretty">
        还没有已核实的作品。用 InferYard 跑一次 zh-svg-pelican 题包并分享到社区，核实后作品就会出现在这里。
      </div>
    );
  }

  return (
    <div>
      <p className="mb-3 font-mono text-xs text-ink-3">
        共 {total ?? rows.length} 幅 · 按核实时间排序
      </p>
      <div className="relative">
        <CropMarks />
        <ul className="grid grid-cols-2 border-l border-t border-rule sm:grid-cols-3 lg:grid-cols-4">
          {rows.map((row) => (
            <GalleryCard key={artworkKey(row)} row={row} meta={metaOf(row)} onOpen={openArtwork} />
          ))}
        </ul>
      </div>
      {error && <p className="mt-4 text-sm text-red">{error}</p>}
      {!done && (
        <div className="mt-6 flex justify-center">
          <button
            type="button"
            onClick={loadMore}
            disabled={loadingMore}
            className="border border-rule-strong px-4 py-2 font-mono text-xs text-ink-2 transition-colors duration-150 hover:border-ink hover:text-ink disabled:opacity-60"
          >
            {loadingMore ? "加载中..." : `加载更多（已显示 ${rows.length}${total !== null ? ` / ${total}` : ""}）`}
          </button>
        </div>
      )}
      {active && (
        <ImageLightbox
          src={svgDataUri(active.svg)}
          alt={artworkCaption(active, metaOf(active))}
          canvas
          onClose={closeArtwork}
        />
      )}
    </div>
  );
}

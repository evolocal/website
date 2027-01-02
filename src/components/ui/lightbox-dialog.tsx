"use client";

import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  ImageOff,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent } from "react";

import { CropMarks } from "@/components/ui/crop-marks";
import { IconButton, IconButtonAnchor } from "@/components/ui/icon-button";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { cn } from "@/lib/utils";

export interface LightboxImageLink {
  label: string;
  href: string;
  title?: string;
}

interface LightboxImageSource {
  id?: string;
  src?: string;
  alt: string;
}

interface LightboxImageCaption {
  title?: string;
  caption?: string;
  meta?: string;
}

interface LightboxImageExternal {
  externalHref?: string;
  links?: readonly LightboxImageLink[];
}

interface LightboxImageClipboard {
  copyText?: string;
  copyLabel?: string;
  copiedLabel?: string;
}

export type LightboxImageItem = LightboxImageSource &
  LightboxImageCaption &
  LightboxImageExternal &
  LightboxImageClipboard;

interface LightboxLabelsAria {
  dialogAria?: (item: LightboxImageItem, index: number, total: number) => string;
  fallbackCaption?: string;
  loadError?: string;
}

interface LightboxLabelsNavigation {
  prev?: string;
  next?: string;
  close?: string;
}

interface LightboxLabelsControls {
  zoomIn?: string;
  fitWindow?: string;
  openExternal?: string;
}

export type LightboxLabels = LightboxLabelsAria & LightboxLabelsNavigation & LightboxLabelsControls;

interface LightboxDialogDisplayProps {
  initialIndex?: number;
  canvas?: boolean;
  zoomable?: boolean;
}

interface LightboxDialogChromeProps {
  showOpenExternal?: boolean;
  cropMarks?: boolean;
  locale?: Locale;
}

interface LightboxDialogBehaviourProps {
  labels?: LightboxLabels;
  onImageError?: (item: LightboxImageItem, index: number) => void;
}

export interface LightboxDialogProps
  extends LightboxDialogDisplayProps,
    LightboxDialogChromeProps,
    LightboxDialogBehaviourProps {
  items: readonly LightboxImageItem[];
  onClose: () => void;
}

function resolveExternalHref(href: string | undefined): string | undefined {
  if (!href) return undefined;
  if (href.startsWith("/") && !href.startsWith("//")) return href;
  if (/^https?:\/\//i.test(href)) return href;
  return undefined;
}

export function LightboxDialog({
  items,
  initialIndex = 0,
  canvas = false,
  zoomable = false,
  showOpenExternal = false,
  cropMarks = false,
  locale: explicitLocale,
  labels,
  onImageError,
  onClose,
}: LightboxDialogProps) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const common = getCommonMessages(locale).markdown;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const closingFromCleanupRef = useRef(false);

  const total = items.length;
  const [activeIndex, setActiveIndex] = useState(() =>
    total > 0 ? Math.min(Math.max(initialIndex, 0), total - 1) : 0,
  );
  const [zoomed, setZoomed] = useState(false);
  const [naturalWidth, setNaturalWidth] = useState<number | null>(null);
  const [failedSrcByKey, setFailedSrcByKey] = useState<Record<string, string>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const stepIndex = (delta: -1 | 1) => {
    if (total <= 1) return;
    setZoomed(false);
    setNaturalWidth(null);
    setActiveIndex((prev) => (prev + delta + total) % total);
  };

  useEffect(() => {
    if (total === 0) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    closingFromCleanupRef.current = false;
    if (!dialog.open) {
      dialog.showModal();
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
      if (dialog.open) {
        closingFromCleanupRef.current = true;
        dialog.close();
      }
    };
  }, [total]);

  useEffect(() => {
    if (total <= 1) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        event.stopPropagation();
        setZoomed(false);
        setNaturalWidth(null);
        setActiveIndex((prev) => (prev - 1 + total) % total);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        event.stopPropagation();
        setZoomed(false);
        setNaturalWidth(null);
        setActiveIndex((prev) => (prev + 1) % total);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [total]);

  if (total === 0) return null;

  const safeIndex = Math.min(Math.max(activeIndex, 0), total - 1);
  const current = items[safeIndex];
  if (!current) return null;
  const itemKey = current.id ?? `${safeIndex}:${current.src ?? ""}`;
  const isFailed = Boolean(current.src) && failedSrcByKey[itemKey] === current.src;
  const canDisplayImage = Boolean(current.src) && !isFailed;

  const fallbackCaption = labels?.fallbackCaption ?? common.previewFallback;
  const captionText = current.caption ?? (current.alt || fallbackCaption);
  const dialogAria = labels?.dialogAria
    ? labels.dialogAria(current, safeIndex, total)
    : common.previewAria(captionText);
  const prevLabel = labels?.prev ?? (locale === "zh" ? "上一张图片" : "Previous image");
  const nextLabel = labels?.next ?? (locale === "zh" ? "下一张图片" : "Next image");
  const zoomInLabel = labels?.zoomIn ?? common.zoomInAria;
  const fitWindowLabel = labels?.fitWindow ?? common.fitWindowAria;
  const openExternalLabel =
    labels?.openExternal ?? (locale === "zh" ? "在新标签页打开原图" : "Open image in new tab");
  const closeLabel = labels?.close ?? common.closePreviewAria;
  const loadErrorLabel =
    labels?.loadError ?? (locale === "zh" ? "图片加载失败" : "Unable to load image.");

  const isCopied = copiedKey === itemKey;
  const copyLabel = current.copyLabel ?? (locale === "zh" ? "复制 SVG" : "Copy SVG");
  const copiedLabel = current.copiedLabel ?? (locale === "zh" ? "已复制 SVG" : "Copied SVG");

  const handleCopyText = () => {
    if (!current.copyText || typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard
      .writeText(current.copyText)
      .then(() => {
        setCopiedKey(itemKey);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => {
          setCopiedKey((prev) => (prev === itemKey ? null : prev));
        }, 2000);
      })
      .catch(() => {});
  };

  const openExternalHref = canDisplayImage
    ? resolveExternalHref(current.externalHref ?? (showOpenExternal ? current.src : undefined))
    : undefined;

  const requestClose = () => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    } else {
      onClose();
    }
  };

  const handleDialogClose = () => {
    if (closingFromCleanupRef.current || dialogRef.current?.open) {
      closingFromCleanupRef.current = false;
      return;
    }
    onClose();
  };

  const handleBackdropClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) {
      requestClose();
    }
  };

  const toggleZoom = () => {
    if (!zoomable || !canDisplayImage) return;
    if (!naturalWidth && imgRef.current?.naturalWidth) {
      setNaturalWidth(imgRef.current.naturalWidth);
    }
    setZoomed((prev) => !prev);
  };

  const zoomedWidth = naturalWidth ? Math.round(naturalWidth * 1.4) : 1440;

  return (
    <dialog
      ref={dialogRef}
      aria-label={dialogAria}
      onClick={handleBackdropClick}
      onClose={handleDialogClose}
      className="fixed inset-0 m-0 h-dvh max-h-dvh w-screen max-w-screen overflow-hidden border-0 bg-scrim p-inset-nested-sm text-ink backdrop:bg-transparent open:flex open:items-center open:justify-center sm:p-inset-plate"
    >
      <div className="relative flex max-h-full w-fit max-w-full flex-col border border-rule-strong bg-paper sm:max-w-[min(94vw,90rem)]">
        {cropMarks && <CropMarks />}

        <div className="flex min-h-11 shrink-0 items-center justify-between gap-rel-cluster border-b border-rule px-inset-nested-sm py-inset-row-compact-y sm:px-inset-nested">
          <div className="flex min-w-0 items-baseline gap-rel-group">
            {total > 1 && (
              <span className="shrink-0 font-mono text-xs text-ink-3 tabular-nums">
                {safeIndex + 1} / {total}
              </span>
            )}
            <span
              className="truncate font-mono text-xs leading-5 tracking-[0.04em] text-ink"
              title={captionText}
            >
              {captionText}
            </span>
            {current.meta && (
              <span className="hidden shrink-0 font-mono text-xs text-ink-3 tabular-nums sm:inline">
                {current.meta}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-rel-tight">
            {total > 1 && (
              <>
                <IconButton
                  size="sm"
                  variant="outline"
                  label={prevLabel}
                  onClick={() => stepIndex(-1)}
                >
                  <ChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" />
                </IconButton>
                <IconButton
                  size="sm"
                  variant="outline"
                  label={nextLabel}
                  onClick={() => stepIndex(1)}
                >
                  <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />
                </IconButton>
              </>
            )}

            {zoomable && canDisplayImage && (
              <IconButton
                size="sm"
                variant="outline"
                label={zoomed ? fitWindowLabel : zoomInLabel}
                aria-pressed={zoomed}
                onClick={toggleZoom}
              >
                {zoomed ? (
                  <ZoomOut size={15} strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <ZoomIn size={15} strokeWidth={1.5} aria-hidden="true" />
                )}
              </IconButton>
            )}

            {current.copyText && (
              <IconButton
                size="sm"
                variant="outline"
                data-copy-svg="true"
                label={isCopied ? copiedLabel : copyLabel}
                onClick={handleCopyText}
              >
                {isCopied ? (
                  <Check size={15} strokeWidth={1.5} aria-hidden="true" className="text-seal" />
                ) : (
                  <Copy size={15} strokeWidth={1.5} aria-hidden="true" />
                )}
              </IconButton>
            )}

            {openExternalHref && (
              <IconButtonAnchor
                size="sm"
                variant="outline"
                href={openExternalHref}
                label={openExternalLabel}
                locale={locale}
              >
                <ExternalLink size={15} strokeWidth={1.5} aria-hidden="true" />
              </IconButtonAnchor>
            )}

            <IconButton size="sm" variant="outline" label={closeLabel} onClick={requestClose}>
              <X size={16} strokeWidth={1.5} aria-hidden="true" />
            </IconButton>
          </div>
        </div>

        <ScrollArea
          axis="both"
          surface={canvas ? "canvas" : "paper"}
          overscrollContain
          fill
          className={cn("min-h-0 flex-1", canvas ? "bg-canvas" : "bg-surface-subtle")}
          viewportClassName={cn(
            "flex min-h-48 min-w-64 flex-1 p-inset-nested-sm sm:p-inset-nested",
            zoomed ? "items-start justify-start" : "items-center justify-center",
          )}
        >
          {canDisplayImage ? (
            <img
              ref={imgRef}
              key={itemKey}
              src={current.src}
              alt={current.alt}
              title={current.title}
              onClick={zoomable ? toggleZoom : undefined}
              onLoad={(event) => setNaturalWidth(event.currentTarget.naturalWidth || null)}
              onError={() => {
                const failedSrc = current.src;
                if (failedSrc) {
                  setFailedSrcByKey((prev) => ({ ...prev, [itemKey]: failedSrc }));
                }
                onImageError?.(current, safeIndex);
              }}
              style={zoomable && zoomed ? { width: `${zoomedWidth}px` } : undefined}
              className={
                zoomable && zoomed
                  ? "block max-h-none max-w-none shrink-0 cursor-zoom-out"
                  : cn(
                      "block h-auto w-auto max-h-[calc(100dvh-10rem)] max-w-full object-contain",
                      zoomable && "cursor-zoom-in",
                      canvas && "w-[min(100%,44rem)]",
                    )
              }
            />
          ) : (
            <div className="flex flex-col items-center gap-rel-tight p-inset-plate text-center text-ink-3">
              <ImageOff size={20} strokeWidth={1.5} aria-hidden="true" />
              <p className="font-mono text-xs">{loadErrorLabel}</p>
            </div>
          )}
        </ScrollArea>

        {current.links && current.links.length > 0 && (
          <div className="flex shrink-0 flex-wrap items-center gap-x-rel-cluster gap-y-rel-atomic border-t border-rule px-inset-nested-sm py-inset-row-compact-y sm:px-inset-nested">
            {current.links.map((link) => {
              const safeHref = resolveExternalHref(link.href);
              if (!safeHref) return null;
              return (
                <a
                  key={`${link.label}-${safeHref}`}
                  href={safeHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={link.title ?? link.label}
                  className="inline-flex items-center gap-rel-atomic font-mono text-xs text-ink-2 no-underline transition-colors hover:text-seal hover:underline"
                >
                  <span>{link.label}</span>
                  <ExternalLink size={12} strokeWidth={1.5} aria-hidden="true" />
                  <span className="sr-only">{common.opensInNewTab}</span>
                </a>
              );
            })}
          </div>
        )}
      </div>
    </dialog>
  );
}

"use client";

import { Maximize2, X, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent } from "react";

import "./article-image.css";
import { CropMarks } from "@/components/ui/crop-marks";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";

interface ArticleImageProps {
  src: string;
  alt: string;
  title?: string;
  locale?: Locale;
}

export function ImageLightbox({
  src,
  alt,
  title,
  canvas = false,
  onClose,
  locale: explicitLocale,
}: ArticleImageProps & { canvas?: boolean; onClose: () => void }) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getCommonMessages(locale).markdown;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const closingFromCleanupRef = useRef(false);
  const [zoomed, setZoomed] = useState(false);
  const [naturalWidth, setNaturalWidth] = useState<number | null>(null);

  useEffect(() => {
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
  }, []);

  const toggleZoom = () => {
    if (!naturalWidth && imgRef.current?.naturalWidth) {
      setNaturalWidth(imgRef.current.naturalWidth);
    }
    setZoomed((prev) => !prev);
  };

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

  const zoomedWidth = naturalWidth ? Math.round(naturalWidth * 1.4) : 1440;

  return (
    <dialog
      ref={dialogRef}
      className="article-lightbox"
      aria-label={t.previewAria(alt)}
      onClick={handleBackdropClick}
      onClose={handleDialogClose}
    >
      <div className="article-lightbox__plate">
        <CropMarks />

        <div className="article-lightbox__bar">
          <span className="article-lightbox__caption">{alt || t.previewFallback}</span>
          <div className="article-lightbox__actions">
            <button
              type="button"
              className="article-lightbox__btn"
              onClick={toggleZoom}
              aria-pressed={zoomed}
              aria-label={zoomed ? t.fitWindowAria : t.zoomInAria}
            >
              {zoomed ? (
                <ZoomOut size={13} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <ZoomIn size={13} strokeWidth={1.5} aria-hidden="true" />
              )}
              <span className="article-lightbox__btn-text--hide-sm">{zoomed ? t.fitWindow : t.zoomIn}</span>
            </button>

            <button
              type="button"
              className="article-lightbox__btn"
              onClick={requestClose}
              aria-label={t.closePreviewAria}
            >
              <X size={14} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.close}</span>
            </button>
          </div>
        </div>

        <ScrollArea
          axis="both"
          surface={canvas ? "canvas" : "paper"}
          overscrollContain
          fill
          className={
            canvas
              ? "article-lightbox__stage-shell article-lightbox__stage--canvas"
              : "article-lightbox__stage-shell"
          }
          viewportClassName={[
            "article-lightbox__stage",
            zoomed && "article-lightbox__stage--zoomed",
            canvas && "article-lightbox__stage--canvas",
          ]
            .filter(Boolean)
            .join(" ")}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            ref={imgRef}
            src={src}
            alt={alt}
            title={title}
            onClick={toggleZoom}
            onLoad={(event) => setNaturalWidth(event.currentTarget.naturalWidth || null)}
            style={zoomed ? { width: `${zoomedWidth}px` } : undefined}
            className={zoomed ? "article-lightbox__img article-lightbox__img--zoomed" : "article-lightbox__img"}
          />
        </ScrollArea>
      </div>
    </dialog>
  );
}

export function ArticleFigure({ src, alt, title, locale: explicitLocale }: ArticleImageProps) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getCommonMessages(locale).markdown;
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const handleClose = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <figure className="article-figure">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        className="article-figure__frame article-figure__trigger"
        aria-haspopup="dialog"
        aria-label={t.zoomFigureAria(alt)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} title={title} loading="lazy" className="article-figure__img" />
        <span className="article-figure__zoom-hint" aria-hidden="true">
          <Maximize2 size={12} strokeWidth={1.5} />
          <span>{t.clickToZoom}</span>
        </span>
      </button>
      {alt && <figcaption className="article-figure__caption">{alt}</figcaption>}
      {open && <ImageLightbox src={src} alt={alt} title={title} locale={locale} onClose={handleClose} />}
    </figure>
  );
}

export function ZoomableImage({ src, alt, title, locale: explicitLocale }: ArticleImageProps) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getCommonMessages(locale).markdown;
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const handleClose = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        className="article-inline-trigger"
        aria-haspopup="dialog"
        aria-label={t.zoomFigureAria(alt)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} title={title} loading="lazy" className="article-figure__img" />
      </button>
      {open && <ImageLightbox src={src} alt={alt} title={title} locale={locale} onClose={handleClose} />}
    </>
  );
}

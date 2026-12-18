"use client";

import { Maximize2 } from "lucide-react";
import { useRef, useState } from "react";

import "./article-image.css";
import { LightboxDialog } from "@/components/ui/lightbox-dialog";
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

  return (
    <LightboxDialog
      items={[{ src, alt, title }]}
      canvas={canvas}
      zoomable
      showOpenExternal
      cropMarks
      locale={locale}
      onClose={onClose}
    />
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

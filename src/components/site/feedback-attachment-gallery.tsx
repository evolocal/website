"use client";

import { ImageOff } from "lucide-react";
import { useRef, useState } from "react";

import { LightboxDialog, type LightboxImageItem } from "@/components/ui/lightbox-dialog";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommunityFeedbackMessages } from "@/lib/i18n/messages/community-feedback";
import type { FeedbackAttachment } from "@/modules/community/feedback-contracts";

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatAttachmentMeta(item: FeedbackAttachment): string {
  const dims = item.width && item.height ? `${item.width}×${item.height}` : "";
  const size = formatSize(item.size_bytes);
  return dims ? `${dims} · ${size}` : size;
}

interface FeedbackAttachmentGalleryStateProps {
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

interface FeedbackAttachmentGalleryProps extends FeedbackAttachmentGalleryStateProps {
  attachments: FeedbackAttachment[];
  urls: Record<string, string>;
  locale?: Locale;
}

export function FeedbackAttachmentGallery({
  attachments,
  urls,
  loading = false,
  error = null,
  locale = DEFAULT_LOCALE,
  onRetry,
}: FeedbackAttachmentGalleryProps) {
  const t = getCommunityFeedbackMessages(locale).attachments;
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [brokenUrlByPath, setBrokenUrlByPath] = useState<Record<string, string>>({});
  const triggerRefs = useRef<Array<HTMLButtonElement | null>>([]);

  if (attachments.length === 0) return null;

  const lightboxItems: LightboxImageItem[] = attachments.map((item) => ({
    id: item.path,
    src: urls[item.path],
    alt: item.filename,
    caption: item.filename,
    meta: formatAttachmentMeta(item),
  }));

  return (
    <div className="space-y-2">
      <p className="font-mono text-[11px] tracking-[0.08em] text-ink-3 uppercase">
        {t.sectionTitle(attachments.length)}
      </p>

      {error && (
        <p role="alert" className="border border-red bg-red-tint px-3 py-2 text-xs text-red">
          {error}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {attachments.map((item, idx) => {
          const url = urls[item.path];
          const isBroken = Boolean(url) && brokenUrlByPath[item.path] === url;
          const canPreview = Boolean(url) && !isBroken;
          const canRetry = Boolean(onRetry) && !loading && (isBroken || !url);
          const clickable = canPreview || canRetry;

          return (
            <button
              key={item.path}
              ref={(el) => {
                triggerRefs.current[idx] = el;
              }}
              type="button"
              disabled={!clickable}
              onClick={() => {
                if (canPreview) {
                  setOpenIndex(idx);
                } else if (canRetry) {
                  setBrokenUrlByPath((prev) => {
                    const next = { ...prev };
                    delete next[item.path];
                    return next;
                  });
                  onRetry?.();
                }
              }}
              aria-haspopup={canPreview ? "dialog" : undefined}
              aria-label={
                canPreview
                  ? t.openPreviewAria(item.filename)
                  : canRetry
                    ? `${t.loadError} · ${t.retryLoad}: ${item.filename}`
                    : item.filename
              }
              className="group flex flex-col border border-rule bg-paper text-start transition-colors hover:border-ink disabled:cursor-default disabled:hover:border-rule"
            >
              <div className="flex h-24 w-full items-center justify-center overflow-hidden border-b border-rule bg-surface-subtle">
                {loading && !url ? (
                  <span className="font-mono text-[11px] text-ink-3">{t.loading}</span>
                ) : canPreview ? (
                  <img
                    src={url}
                    alt={item.filename}
                    loading="lazy"
                    onError={() => {
                      if (url) setBrokenUrlByPath((prev) => ({ ...prev, [item.path]: url }));
                    }}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 font-mono text-[11px] text-ink-3">
                    <ImageOff size={14} strokeWidth={1.5} aria-hidden="true" />
                    <span>{canRetry ? `${t.loadError} · ${t.retryLoad}` : t.loadError}</span>
                  </span>
                )}
              </div>

              <div className="w-full px-2 py-2">
                <p className="truncate text-xs text-ink" title={item.filename}>
                  {item.filename}
                </p>
                <p className="mt-1 font-mono text-[11px] text-ink-3 tabular-nums">
                  {formatAttachmentMeta(item)}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {openIndex !== null && (
        <LightboxDialog
          items={lightboxItems}
          initialIndex={openIndex}
          showOpenExternal
          locale={locale}
          labels={{
            dialogAria: (item) => item.caption ?? item.alt,
            prev: t.prevAria,
            next: t.nextAria,
            close: t.closeAria,
            loadError: t.loadError,
          }}
          onClose={() => {
            const idxToFocus = openIndex;
            setOpenIndex(null);
            triggerRefs.current[idxToFocus]?.focus();
          }}
        />
      )}
    </div>
  );
}

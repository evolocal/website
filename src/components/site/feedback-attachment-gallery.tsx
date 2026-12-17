"use client";

import { ChevronLeft, ChevronRight, ImageOff, X } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent } from "react";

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

function AttachmentLightbox({
  attachments,
  urls,
  initialIndex,
  locale,
  onClose,
}: {
  attachments: FeedbackAttachment[];
  urls: Record<string, string>;
  initialIndex: number;
  locale: Locale;
  onClose: () => void;
}) {
  const t = getCommunityFeedbackMessages(locale).attachments;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closingFromCleanupRef = useRef(false);
  const [activeIndex, setActiveIndex] = useState(initialIndex);
  const [failedUrlByPath, setFailedUrlByPath] = useState<Record<string, string>>({});

  const total = attachments.length;
  const safeIndex = Math.min(Math.max(activeIndex, 0), total - 1);
  const current = attachments[safeIndex]!;
  const currentUrl = urls[current.path];
  const currentFailed = Boolean(currentUrl) && failedUrlByPath[current.path] === currentUrl;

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

  useEffect(() => {
    if (total <= 1) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        event.stopPropagation();
        setActiveIndex((prev) => (prev - 1 + total) % total);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        event.stopPropagation();
        setActiveIndex((prev) => (prev + 1) % total);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [total]);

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

  return (
    <dialog
      ref={dialogRef}
      aria-label={current.filename}
      onClick={handleBackdropClick}
      onClose={handleDialogClose}
      className="fixed inset-0 m-auto max-h-[92dvh] w-[min(94vw,64rem)] border border-ink bg-paper p-0 text-ink backdrop:bg-ink/70"
    >
      <div className="flex max-h-[92dvh] flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-4 py-3">
          <div className="flex min-w-0 items-baseline gap-3">
            {total > 1 && (
              <span className="shrink-0 font-mono text-xs text-ink-3 tabular-nums">
                {safeIndex + 1} / {total}
              </span>
            )}
            <span className="truncate text-sm font-medium text-ink" title={current.filename}>
              {current.filename}
            </span>
            <span className="hidden shrink-0 font-mono text-xs text-ink-3 tabular-nums sm:inline">
              {formatAttachmentMeta(current)}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {total > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveIndex((prev) => (prev - 1 + total) % total)}
                  aria-label={t.prevAria}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center border border-rule text-ink-2 transition-colors hover:border-ink hover:text-ink"
                >
                  <ChevronLeft size={16} strokeWidth={1.5} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveIndex((prev) => (prev + 1) % total)}
                  aria-label={t.nextAria}
                  className="inline-flex h-8 w-8 cursor-pointer items-center justify-center border border-rule text-ink-2 transition-colors hover:border-ink hover:text-ink"
                >
                  <ChevronRight size={16} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={requestClose}
              aria-label={t.closeAria}
              className="inline-flex h-8 cursor-pointer items-center gap-1 border border-rule px-3 font-mono text-xs text-ink transition-colors hover:border-ink hover:bg-ink hover:text-paper"
            >
              <X size={14} strokeWidth={1.5} aria-hidden="true" />
              <span>{t.closeLabel}</span>
            </button>
          </div>
        </div>

        <div className="flex min-h-64 flex-1 items-center justify-center overflow-auto bg-ink/[0.03] p-4">
          {currentUrl && !currentFailed ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={currentUrl}
              alt={current.filename}
              onError={() => setFailedUrlByPath((prev) => ({ ...prev, [current.path]: currentUrl }))}
              className="max-h-[74dvh] max-w-full border border-rule object-contain"
            />
          ) : (
            <div className="flex flex-col items-center gap-2 p-8 text-center text-ink-3">
              <ImageOff size={20} strokeWidth={1.5} aria-hidden="true" />
              <p className="font-mono text-xs">{t.loadError}</p>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}

export function FeedbackAttachmentGallery({
  attachments,
  urls,
  loading = false,
  error = null,
  locale = DEFAULT_LOCALE,
  onRetry,
}: {
  attachments: FeedbackAttachment[];
  urls: Record<string, string>;
  loading?: boolean;
  error?: string | null;
  locale?: Locale;
  onRetry?: () => void;
}) {
  const t = getCommunityFeedbackMessages(locale).attachments;
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [brokenUrlByPath, setBrokenUrlByPath] = useState<Record<string, string>>({});
  const triggerRefs = useRef<Array<HTMLButtonElement | null>>([]);

  if (attachments.length === 0) return null;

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
              className="group flex flex-col border border-rule bg-paper text-left transition-colors hover:border-ink disabled:cursor-default disabled:hover:border-rule"
            >
              <div className="flex h-24 w-full items-center justify-center overflow-hidden border-b border-rule bg-ink/[0.03]">
                {loading && !url ? (
                  <span className="font-mono text-[11px] text-ink-3">{t.loading}</span>
                ) : canPreview ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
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
        <AttachmentLightbox
          attachments={attachments}
          urls={urls}
          initialIndex={openIndex}
          locale={locale}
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

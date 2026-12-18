"use client";

import { ImagePlus, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommunityFeedbackMessages } from "@/lib/i18n/messages/community-feedback";
import {
  FEEDBACK_ATTACHMENT_CONTENT_TYPES,
  MAX_FEEDBACK_ATTACHMENTS,
  MAX_FEEDBACK_ATTACHMENT_BYTES,
} from "@/modules/community/feedback-contracts";

const ALLOWED_MIME_SET = new Set<string>(FEEDBACK_ATTACHMENT_CONTENT_TYPES);
const ALLOWED_EXT_RE = /\.(?:png|jpe?g|webp)$/i;
const MAX_MIB = Math.round(MAX_FEEDBACK_ATTACHMENT_BYTES / (1024 * 1024));

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isSupportedImageFile(file: File): boolean {
  if (file.type) {
    return ALLOWED_MIME_SET.has(file.type.toLowerCase());
  }
  return ALLOWED_EXT_RE.test(file.name);
}

function normalizeClipboardFile(file: File, index: number): File {
  if (file.name && file.name.trim().length > 0 && file.name !== "image.png") {
    return file;
  }
  const ext =
    file.type === "image/jpeg" ? "jpg" : file.type === "image/webp" ? "webp" : "png";
  return new File([file], `pasted-screenshot-${index + 1}.${ext}`, {
    type: file.type || "image/png",
    lastModified: file.lastModified || Date.now(),
  });
}

function ScreenshotPreviewCard({
  file,
  disabled,
  removeAria,
  onRemove,
}: {
  file: File;
  disabled: boolean;
  removeAria: string;
  onRemove: () => void;
}) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const img = imgRef.current;
    if (img) {
      img.src = url;
    }
    return () => {
      if (img) {
        img.removeAttribute("src");
      }
      URL.revokeObjectURL(url);
    };
  }, [file]);

  return (
    <div className="relative border border-rule bg-paper">
      <div className="relative flex h-28 w-full items-center justify-center overflow-hidden border-b border-rule bg-surface-subtle">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          ref={imgRef}
          alt={file.name}
          onLoad={(e) => {
            const w = e.currentTarget.naturalWidth;
            const h = e.currentTarget.naturalHeight;
            if (w > 0 && h > 0) setDims({ w, h });
          }}
          className="h-full w-full object-cover"
        />
        <button
          type="button"
          disabled={disabled}
          onClick={onRemove}
          aria-label={removeAria}
          className="absolute top-1 right-1 inline-flex h-7 w-7 cursor-pointer items-center justify-center border border-ink bg-paper text-ink transition-colors hover:bg-ink hover:text-paper disabled:pointer-events-none disabled:opacity-50"
        >
          <X size={14} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </div>
      <div className="px-2 py-2">
        <p className="truncate text-xs text-ink" title={file.name}>
          {file.name}
        </p>
        <p className="mt-1 font-mono text-[11px] text-ink-3 tabular-nums">
          {dims ? `${dims.w}×${dims.h} · ` : ""}
          {formatBytes(file.size)}
        </p>
      </div>
    </div>
  );
}

export function FeedbackScreenshotPicker({
  files,
  onChange,
  error,
  onError,
  disabled = false,
  locale = DEFAULT_LOCALE,
}: {
  files: File[];
  onChange: (next: File[]) => void;
  error: string | null;
  onError: (msg: string | null) => void;
  disabled?: boolean;
  locale?: Locale;
}) {
  const messages = getCommunityFeedbackMessages(locale);
  const t = messages.form;
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const appendFiles = useCallback(
    (incoming: readonly File[]) => {
      if (disabled || incoming.length === 0) return;
      const api = getCommunityFeedbackMessages(locale).api;

      const remaining = MAX_FEEDBACK_ATTACHMENTS - files.length;
      if (remaining <= 0) {
        onError(api.tooManyScreenshots(MAX_FEEDBACK_ATTACHMENTS));
        return;
      }

      const accepted: File[] = [];
      let firstError: string | null = null;

      for (const file of incoming) {
        if (file.size === 0) {
          firstError ??= api.emptyScreenshot;
          continue;
        }
        if (file.size > MAX_FEEDBACK_ATTACHMENT_BYTES) {
          firstError ??= api.screenshotTooLarge(MAX_MIB);
          continue;
        }
        if (!isSupportedImageFile(file)) {
          firstError ??= api.invalidScreenshotType;
          continue;
        }
        if (accepted.length >= remaining) {
          firstError ??= api.tooManyScreenshots(MAX_FEEDBACK_ATTACHMENTS);
          break;
        }
        accepted.push(file);
      }

      if (accepted.length > 0) {
        onChange([...files, ...accepted]);
      }
      onError(firstError);
    },
    [disabled, files, locale, onChange, onError],
  );

  useEffect(() => {
    if (disabled) return;
    const handleWindowPaste = (event: ClipboardEvent) => {
      const clipboard = event.clipboardData;
      if (!clipboard) return;

      const pastedImages: File[] = [];
      for (const item of Array.from(clipboard.items)) {
        if (item.kind === "file" && item.type.toLowerCase().startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            pastedImages.push(normalizeClipboardFile(file, files.length + pastedImages.length));
          }
        }
      }
      if (pastedImages.length === 0) return;

      event.preventDefault();
      appendFiles(pastedImages);
    };

    window.addEventListener("paste", handleWindowPaste);
    return () => window.removeEventListener("paste", handleWindowPaste);
  }, [appendFiles, disabled, files.length]);

  const remainingSlots = MAX_FEEDBACK_ATTACHMENTS - files.length;

  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="block text-sm leading-6 font-medium text-ink">{t.screenshotsLabel}</span>
        <span className="font-mono text-xs text-ink-3 tabular-nums">
          {files.length} / {MAX_FEEDBACK_ATTACHMENTS}
        </span>
      </div>

      <div
        onDragOver={(e) => {
          if (disabled || remainingSlots <= 0) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          setDragging(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (disabled) return;
          appendFiles(Array.from(e.dataTransfer.files));
        }}
        className={`flex flex-col items-start justify-between gap-3 border border-dashed p-4 transition-colors sm:flex-row sm:items-center ${
          dragging
            ? "border-seal bg-seal-tint"
            : "border-rule-strong bg-transparent hover:border-ink"
        }`}
      >
        <div className="flex items-start gap-3">
          <ImagePlus size={18} strokeWidth={1.5} aria-hidden="true" className="mt-1 shrink-0 text-ink-3" />
          <div>
            <p className="text-sm text-ink">{t.screenshotsDropPrompt}</p>
            <p className="mt-1 font-mono text-xs text-ink-3">
              {t.screenshotsHint(MAX_FEEDBACK_ATTACHMENTS, MAX_MIB)}
            </p>
          </div>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept={FEEDBACK_ATTACHMENT_CONTENT_TYPES.join(",")}
          multiple
          disabled={disabled || remainingSlots <= 0}
          onChange={(e) => {
            const selected = Array.from(e.target.files ?? []);
            e.target.value = "";
            appendFiles(selected);
          }}
          className="sr-only"
          aria-label={t.screenshotsAddButton}
        />

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || remainingSlots <= 0}
          onClick={() => inputRef.current?.click()}
        >
          {t.screenshotsAddButton}
        </Button>
      </div>

      {error && (
        <p role="alert" className="border border-red bg-red-tint px-3 py-2 text-xs text-red">
          {error}
        </p>
      )}

      {files.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {files.map((file, idx) => (
            <ScreenshotPreviewCard
              key={`${file.name}-${file.size}-${file.lastModified}-${idx}`}
              file={file}
              disabled={disabled}
              removeAria={t.screenshotRemoveAria(file.name)}
              onRemove={() => {
                onError(null);
                onChange(files.filter((_, i) => i !== idx));
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

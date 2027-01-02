"use client";

import { useState } from "react";
import { Check, Copy, Download, Terminal, X } from "lucide-react";

import { InferYardDownloadLink } from "@/components/site/inferyard-download";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";

export function LaunchParamChip({ text, changed = false }: { text: string; changed?: boolean }) {
  if (!changed) {
    return (
      <span className="inline-flex h-6 items-center border border-rule bg-surface-subtle px-2 py-0 font-mono text-[11px] leading-4 text-ink-2">
        <span className="optical-trim">{text}</span>
      </span>
    );
  }
  return (
    <span
      data-tuning-changed="true"
      className="inline-flex h-6 items-center gap-rel-atomic border border-seal bg-seal-tint px-2 py-0 font-mono text-[11px] leading-4 text-ink"
    >
      <span aria-hidden="true" className="optical-trim font-semibold text-seal">
        Δ
      </span>
      <span className="optical-trim">{text}</span>
    </span>
  );
}

export function BenchmarkLaunchCommandPreview({
  cmdText,
  locale = DEFAULT_LOCALE,
}: {
  cmdText: string;
  locale?: Locale;
}) {
  const t = getBenchmarksMessages(locale).rowDetail;

  return (
    <div className="space-y-1">
      <pre className="whitespace-pre-wrap break-words border border-rule bg-surface-subtle px-3 py-2 font-mono text-xs leading-relaxed text-ink">
        <code>{cmdText}</code>
      </pre>
      {cmdText.includes("<model>") && (
        <p className="font-mono text-[11px] text-ink-3">{t.modelPlaceholderHint}</p>
      )}
      {cmdText.includes("<config>") && (
        <p className="font-mono text-[11px] text-ink-3">{t.configPlaceholderHint}</p>
      )}
      {cmdText.includes("<mmproj>") && (
        <p className="font-mono text-[11px] text-ink-3">{t.mmprojPlaceholderHint}</p>
      )}
    </div>
  );
}

export function BenchmarkLaunchFallbackBanner({
  locale = DEFAULT_LOCALE,
  cmdText,
  copied,
  onCopy,
  onDismiss,
}: {
  locale?: Locale;
  cmdText: string | null;
  copied: boolean;
  onCopy: () => void;
  onDismiss: () => void;
}) {
  const t = getBenchmarksMessages(locale).rowDetail;

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 border border-rule bg-surface px-3 py-2 text-xs text-ink-2"
    >
      <span>{t.launchFallbackNotice}</span>
      <div className="flex flex-wrap items-center gap-2">
        <InferYardDownloadLink
          locale={locale}
          className="inline-flex h-7 items-center gap-1 bg-ink px-2 font-mono text-xs text-paper no-underline hover:opacity-90"
        >
          <Download className="size-3.5" aria-hidden />
          <span>{t.launchFallbackDownload}</span>
        </InferYardDownloadLink>
        {cmdText && (
          <button
            type="button"
            onClick={onCopy}
            className="inline-flex h-7 cursor-pointer items-center gap-1 border border-rule bg-surface px-2 font-mono text-xs text-ink hover:border-ink"
          >
            <Copy className="size-3.5" aria-hidden />
            <span>{copied ? t.copiedCommand : t.copyCommand}</span>
          </button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t.launchFallbackDismiss}
          className="inline-flex size-7 cursor-pointer items-center justify-center text-ink-3 hover:text-ink"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      </div>
    </div>
  );
}

export function BenchmarkReproduceCliBlock({
  command,
  locale = DEFAULT_LOCALE,
}: {
  command: string;
  locale?: Locale;
}) {
  const [copied, setCopied] = useState(false);
  const t = getBenchmarksMessages(locale).rowDetail;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
    }
  };

  return (
    <div className="space-y-1 border-t border-rule pt-rel-group">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-ink-3">
          <Terminal className="size-3 shrink-0" aria-hidden />
          <span>{t.reproduceCliLabel}</span>
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex h-7 cursor-pointer items-center gap-1 border border-rule bg-surface px-2 font-mono text-xs leading-4 text-ink transition-colors hover:border-ink"
        >
          {copied ? (
            <Check className="size-3 shrink-0" aria-hidden />
          ) : (
            <Copy className="size-3 shrink-0" aria-hidden />
          )}
          <span className="optical-trim">
            {copied ? t.copiedCommand : t.copyReproduceCommand}
          </span>
        </button>
      </div>
      <div className="overflow-x-auto whitespace-pre-wrap break-words border border-rule bg-surface-subtle px-3 py-2 font-mono text-xs leading-relaxed text-ink">
        <code data-reproduce-command="true">{command}</code>
      </div>
    </div>
  );
}

"use client";

import { useState } from "react";
import { Check, Copy, Download, Play, X } from "lucide-react";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { INFERYARD_DOWNLOAD_URL } from "@/lib/site";
import type { BenchmarkRow, BenchmarkTab } from "@/modules/community/benchmark-rows";
import {
  buildInferYardDeepLink,
  formatLaunchCommand,
} from "@/modules/community/launch-config";
import { useInferYardLaunch } from "@/modules/community/use-inferyard-launch";

export function BenchmarkLaunchBar({
  row,
  kind,
  locale = DEFAULT_LOCALE,
}: {
  row: BenchmarkRow;
  kind: BenchmarkTab;
  locale?: Locale;
}) {
  const [copied, setCopied] = useState(false);
  const { fallbackOpen, triggerLaunch, dismissFallback } = useInferYardLaunch();
  const t = getBenchmarksMessages(locale).rowDetail;
  const cfg = row.launchConfig;
  const cmdText = formatLaunchCommand(cfg, {
    engine: row.engine,
    contextSize: row.contextSize,
  });
  const deepLink = buildInferYardDeepLink({
    artifactId: row.artifactId,
    modelTitle: row.meta?.title ?? null,
    engine: row.engine,
    contextSize: row.contextSize,
    launchConfig: cfg,
  });

  if (!cmdText && !deepLink) return null;

  const chips: string[] = [];
  const effectiveCtx = cfg?.context_size ?? row.contextSize;
  if (effectiveCtx && effectiveCtx > 0) {
    chips.push(
      effectiveCtx >= 1024 && effectiveCtx % 1024 === 0
        ? `ctx ${effectiveCtx / 1024}K`
        : `ctx ${effectiveCtx}`,
    );
  }
  if (cfg?.gpu_layers !== undefined && cfg.gpu_layers !== null) {
    chips.push(`ngl ${cfg.gpu_layers}`);
  }
  if (cfg?.threads !== undefined && cfg.threads !== null) {
    chips.push(`threads ${cfg.threads}`);
  }
  if (cfg?.formal) {
    chips.push("formal");
  }

  const handleCopy = async () => {
    if (!cmdText) return;
    try {
      await navigator.clipboard.writeText(cmdText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  const heading =
    kind === "aggregates" && cfg
      ? t.recommendedLaunchHeading
      : t.launchConfigHeading;

  return (
    <div className="border-t border-rule pt-rel-cluster space-y-rel-tight">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <p className="token-label text-ink-3">{heading}</p>
          {chips.map((chip) => (
            <span
              key={chip}
              className="rounded border border-rule bg-surface-subtle px-2 py-1 font-mono text-[11px] text-ink-2"
            >
              {chip}
            </span>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {cmdText && (
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex h-8 cursor-pointer items-center gap-2 rounded border border-rule bg-surface px-3 font-mono text-xs text-ink transition-colors hover:border-ink"
            >
              {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
              <span>{copied ? t.copiedCommand : t.copyCommand}</span>
            </button>
          )}
          {deepLink && (
            <a
              href={deepLink}
              onClick={(event) => {
                event.preventDefault();
                triggerLaunch(deepLink);
              }}
              className="inline-flex h-8 items-center gap-2 rounded bg-ink px-3 font-mono text-xs text-paper no-underline transition-colors hover:bg-transparent hover:text-ink hover:outline hover:outline-ink"
              title={t.launchInInferYardHint}
            >
              <Play className="size-3.5" aria-hidden />
              <span>{t.launchInInferYard}</span>
            </a>
          )}
        </div>
      </div>

      {fallbackOpen && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded border border-rule bg-surface px-3 py-2 text-xs text-ink-2"
        >
          <span>{t.launchFallbackNotice}</span>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={INFERYARD_DOWNLOAD_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-7 items-center gap-1 rounded bg-ink px-2 font-mono text-xs text-paper no-underline hover:opacity-90"
            >
              <Download className="size-3.5" aria-hidden />
              <span>{t.launchFallbackDownload}</span>
            </a>
            {cmdText && (
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-rule bg-surface px-2 font-mono text-xs text-ink hover:border-ink"
              >
                <Copy className="size-3.5" aria-hidden />
                <span>{copied ? t.copiedCommand : t.copyCommand}</span>
              </button>
            )}
            <button
              type="button"
              onClick={dismissFallback}
              aria-label={t.launchFallbackDismiss}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded text-ink-3 hover:text-ink"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </div>
        </div>
      )}

      {cmdText && (
        <div className="space-y-1">
          <pre className="overflow-x-auto rounded border border-rule bg-surface-subtle px-3 py-2 font-mono text-xs leading-relaxed text-ink">
            <code>{cmdText}</code>
          </pre>
          {cmdText.includes("<model>") && (
            <p className="font-mono text-[11px] text-ink-3">{t.modelPlaceholderHint}</p>
          )}
        </div>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import { Check, Copy, Download, Play, ShieldAlert, X } from "lucide-react";

import {
  BenchmarksLaunchHardwareHint,
  buildQuickLaunchTitle,
} from "@/components/site/benchmarks-launch-hardware-hint";
import { BenchmarkTuningPanel } from "@/components/site/benchmarks-tuning-panel";
import { ModelSecurityBanner } from "@/components/site/model-security-banner";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { INFERYARD_DOWNLOAD_URL } from "@/lib/site";
import { modelLabel, type BenchmarkRow, type BenchmarkTab } from "@/modules/community/benchmark-rows";
import {
  buildInferYardDeepLink,
  formatLaunchCommand,
  formatStartupArgChipsWithDiff,
  isCoreParamChanged,
} from "@/modules/community/launch-config";
import {
  matchBlockedRowAdvisory,
  type ModelSecurityPolicy,
} from "@/modules/community/model-security";
import { useInferYardLaunch } from "@/modules/community/use-inferyard-launch";

function ParamChip({ text, changed = false }: { text: string; changed?: boolean }) {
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

function sortEntriesChangedFirst<T>(
  record: Record<string, T> | undefined,
  changedKeys: readonly string[] | undefined,
): Array<{ key: string; value: T; changed: boolean }> {
  if (!record) return [];
  const changedSet = new Set(changedKeys ?? []);
  return Object.entries(record)
    .map(([key, value]) => ({ key, value, changed: changedSet.has(key) }))
    .sort((a, b) => {
      if (a.changed !== b.changed) return a.changed ? -1 : 1;
      return a.key.localeCompare(b.key);
    });
}

interface QuickLaunchContextProps {
  row: BenchmarkRow;
  kind?: BenchmarkTab;
  locale?: Locale;
}

interface QuickLaunchActionProps {
  onFallbackOpen?: () => void;
  securityPolicy?: ModelSecurityPolicy | null;
}

type BenchmarkQuickLaunchActionsProps = QuickLaunchContextProps & QuickLaunchActionProps;

export function BenchmarkQuickLaunchActions({
  row,
  kind,
  locale = DEFAULT_LOCALE,
  onFallbackOpen,
  securityPolicy,
}: BenchmarkQuickLaunchActionsProps) {
  const [copied, setCopied] = useState(false);
  const { fallbackOpen, triggerLaunch, dismissFallback } = useInferYardLaunch();
  const t = getBenchmarksMessages(locale).rowDetail;
  const blockedAdvisory = matchBlockedRowAdvisory(row, securityPolicy);
  if (blockedAdvisory) return null;
  const effectiveKind: BenchmarkTab = kind ?? (row.sampleCount !== null ? "aggregates" : "submissions");
  const launchTitle = buildQuickLaunchTitle(row, locale, t.launchInInferYard, effectiveKind);

  const cmdText = formatLaunchCommand(row.launchConfig, {
    engine: row.engine,
    contextSize: row.contextSize,
  });
  const deepLink = buildInferYardDeepLink({
    artifactId: row.artifactId,
    modelTitle: row.meta?.title,
    engine: row.engine,
    contextSize: row.contextSize,
    launchConfig: row.launchConfig,
    modelPublisher: row.meta?.model_publisher,
    artifactPublisher: row.meta?.artifact_publisher,
    sources: row.meta?.sources,
    securityAdvisory: blockedAdvisory,
    securityPolicy,
  });

  if (!cmdText && !deepLink) return null;

  const handleCopy = async (event: React.MouseEvent) => {
    event.stopPropagation();
    if (!cmdText) return;
    try {
      await navigator.clipboard.writeText(cmdText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
    }
  };

  return (
    <span className="inline-flex items-center gap-1">
      {cmdText && (
        <button
          type="button"
          onClick={handleCopy}
          title={copied ? t.copiedCommand : t.copyCommand}
          aria-label={`${t.copyCommand}: ${modelLabel(row)}`}
          className="inline-flex size-8 cursor-pointer items-center justify-center text-ink-3 transition-colors hover:bg-seal-tint hover:text-seal"
        >
          {copied ? (
            <Check aria-hidden="true" size={14} strokeWidth={1.75} />
          ) : (
            <Copy aria-hidden="true" size={14} strokeWidth={1.75} />
          )}
        </button>
      )}
      {deepLink && (
        <a
          href={deepLink}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            triggerLaunch(deepLink);
            onFallbackOpen?.();
          }}
          title={launchTitle}
          aria-label={`${t.launchInInferYard}: ${modelLabel(row)}`}
          className="inline-flex size-8 items-center justify-center text-ink-3 no-underline transition-colors hover:bg-seal-tint hover:text-seal"
        >
          <Play aria-hidden="true" size={14} strokeWidth={1.75} />
        </a>
      )}
      {fallbackOpen && (
        <span
          role="status"
          onClick={(event) => event.stopPropagation()}
          className="inline-flex items-center gap-2 border border-rule bg-surface px-2 py-1 font-mono text-[11px] text-ink-2"
        >
          <a
            href={INFERYARD_DOWNLOAD_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="text-seal underline"
          >
            {t.launchFallbackDownload}
          </a>
          <button
            type="button"
            onClick={dismissFallback}
            aria-label={t.launchFallbackDismiss}
            className="inline-flex size-4 cursor-pointer items-center justify-center text-ink-3 hover:text-ink"
          >
            <X className="size-3" aria-hidden />
          </button>
        </span>
      )}
    </span>
  );
}

export function BenchmarkLaunchBar({
  row,
  kind,
  locale = DEFAULT_LOCALE,
  securityPolicy,
  showSecurityBanner = true,
}: {
  row: BenchmarkRow;
  kind: BenchmarkTab;
  locale?: Locale;
  securityPolicy?: ModelSecurityPolicy | null;
  showSecurityBanner?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [argsExpanded, setArgsExpanded] = useState(false);
  const { fallbackOpen, triggerLaunch, dismissFallback } = useInferYardLaunch();
  const messages = getBenchmarksMessages(locale);
  const t = messages.rowDetail;
  const securityText = messages.security;
  const cfg = row.launchConfig;
  const tuning = cfg?.tuning;
  const blockedAdvisory = matchBlockedRowAdvisory(row, securityPolicy);
  const cmdText = formatLaunchCommand(cfg, {
    engine: row.engine,
    contextSize: row.contextSize,
  });
  const deepLink = buildInferYardDeepLink({
    artifactId: row.artifactId,
    modelTitle: row.meta?.title,
    engine: row.engine,
    contextSize: row.contextSize,
    launchConfig: cfg,
    modelPublisher: row.meta?.model_publisher,
    artifactPublisher: row.meta?.artifact_publisher,
    sources: row.meta?.sources,
    securityAdvisory: blockedAdvisory,
    securityPolicy,
  });

  if (!blockedAdvisory && !cmdText && !deepLink && !tuning) return null;

  const rawCoreChips: Array<{ text: string; changed: boolean }> = [];
  const effectiveCtx = cfg?.context_size ?? row.contextSize;
  if (effectiveCtx && effectiveCtx > 0) {
    rawCoreChips.push({
      text:
        effectiveCtx >= 1024 && effectiveCtx % 1024 === 0
          ? `ctx ${effectiveCtx / 1024}K`
          : `ctx ${effectiveCtx}`,
      changed: false,
    });
  }
  if (cfg?.gpu_layers !== undefined && cfg.gpu_layers !== null) {
    rawCoreChips.push({
      text: `ngl ${cfg.gpu_layers}`,
      changed: isCoreParamChanged("gpu_layers", tuning?.changed_args),
    });
  }
  if (cfg?.threads !== undefined && cfg.threads !== null) {
    rawCoreChips.push({
      text: `threads ${cfg.threads}`,
      changed: isCoreParamChanged("threads", tuning?.changed_args),
    });
  }
  if (cfg?.formal) {
    rawCoreChips.push({ text: "formal", changed: false });
  }
  const coreChips = [
    ...rawCoreChips.filter((chip) => chip.changed),
    ...rawCoreChips.filter((chip) => !chip.changed),
  ];

  const argChips = formatStartupArgChipsWithDiff(
    cfg?.startup_args,
    tuning?.changed_args,
    argsExpanded ? Number.MAX_SAFE_INTEGER : undefined,
  );
  const collapsedArgChips = argsExpanded
    ? formatStartupArgChipsWithDiff(cfg?.startup_args, tuning?.changed_args)
    : argChips;
  const envEntries = sortEntriesChangedFirst(cfg?.env, tuning?.changed_env);
  const reqParamEntries = sortEntriesChangedFirst(
    cfg?.request_params,
    tuning?.changed_request_params,
  );
  const hasExtraParams =
    argChips.visible.length > 0 || envEntries.length > 0 || reqParamEntries.length > 0;
  const hasHighlightedDiff =
    coreChips.some((chip) => chip.changed) ||
    argChips.changedCount > 0 ||
    envEntries.some((entry) => entry.changed) ||
    reqParamEntries.some((entry) => entry.changed);

  const handleCopy = async () => {
    if (!cmdText) return;
    try {
      await navigator.clipboard.writeText(cmdText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
    }
  };

  const heading =
    kind === "aggregates" && cfg ? t.recommendedLaunchHeading : t.launchConfigHeading;

  const launchRecipe = (
    <div className="min-w-0 space-y-rel-group">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="token-label text-ink-3">{heading}</p>
          {hasHighlightedDiff && (
            <span
              data-tuning-diff-legend="true"
              className="optical-trim font-mono text-[11px] leading-4 text-seal"
            >
              {t.tuningDiffLegend}
            </span>
          )}
          {coreChips.map((chip) => (
            <ParamChip key={chip.text} text={chip.text} changed={chip.changed} />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!blockedAdvisory && cmdText && (
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex h-8 cursor-pointer items-center gap-2 border border-rule bg-surface px-3 font-mono text-xs leading-4 text-ink transition-colors hover:border-ink"
            >
              {copied ? (
                <Check className="size-3.5 shrink-0" aria-hidden />
              ) : (
                <Copy className="size-3.5 shrink-0" aria-hidden />
              )}
              <span className="optical-trim">{copied ? t.copiedCommand : t.copyCommand}</span>
            </button>
          )}
          {blockedAdvisory ? (
            <button
              type="button"
              disabled
              aria-disabled="true"
              title={securityText.launchDisabledLabel}
              className="inline-flex h-8 cursor-not-allowed items-center gap-2 border border-red bg-red-tint px-3 font-mono text-xs leading-4 text-red opacity-75"
            >
              <ShieldAlert className="size-3.5 shrink-0" aria-hidden />
              <span className="optical-trim">{t.launchInInferYard}</span>
            </button>
          ) : (
            deepLink && (
              <a
                href={deepLink}
                onClick={(event) => {
                  event.preventDefault();
                  triggerLaunch(deepLink);
                }}
                className="inline-flex h-8 items-center gap-2 bg-ink px-3 font-mono text-xs leading-4 text-paper no-underline transition-colors hover:bg-transparent hover:text-ink hover:outline hover:outline-ink"
                title={buildQuickLaunchTitle(row, locale, t.launchInInferYardHint, kind)}
              >
                <Play className="size-3.5 shrink-0" aria-hidden />
                <span className="optical-trim">{t.launchInInferYard}</span>
              </a>
            )
          )}
        </div>
      </div>

      {!blockedAdvisory && (
        <BenchmarksLaunchHardwareHint
          row={row}
          kind={kind}
          locale={locale}
          showMemoryOverride={false}
        />
      )}

      {blockedAdvisory && showSecurityBanner && (
        <ModelSecurityBanner advisory={blockedAdvisory} locale={locale} />
      )}

      {fallbackOpen && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 border border-rule bg-surface px-3 py-2 text-xs text-ink-2"
        >
          <span>{t.launchFallbackNotice}</span>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={INFERYARD_DOWNLOAD_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-7 items-center gap-1 bg-ink px-2 font-mono text-xs text-paper no-underline hover:opacity-90"
            >
              <Download className="size-3.5" aria-hidden />
              <span>{t.launchFallbackDownload}</span>
            </a>
            {cmdText && (
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex h-7 cursor-pointer items-center gap-1 border border-rule bg-surface px-2 font-mono text-xs text-ink hover:border-ink"
              >
                <Copy className="size-3.5" aria-hidden />
                <span>{copied ? t.copiedCommand : t.copyCommand}</span>
              </button>
            )}
            <button
              type="button"
              onClick={dismissFallback}
              aria-label={t.launchFallbackDismiss}
              className="inline-flex size-7 cursor-pointer items-center justify-center text-ink-3 hover:text-ink"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </div>
        </div>
      )}

      {hasExtraParams && (
        <div className="flex flex-wrap items-center gap-x-rel-group gap-y-rel-tight">
          {argChips.visible.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="font-mono text-[11px] text-ink-3">{t.launchArgsLabel}</span>
              {argChips.visible.map((chip, idx) => (
                <ParamChip key={`${chip.text}-${idx}`} text={chip.text} changed={chip.changed} />
              ))}
              {!argsExpanded && argChips.hiddenCount > 0 && (
                <button
                  type="button"
                  onClick={() => setArgsExpanded(true)}
                  title={argChips.hiddenSummary}
                  aria-expanded={false}
                  className="inline-flex h-6 cursor-pointer items-center border border-rule bg-surface px-2 py-0 font-mono text-[11px] leading-4 text-ink-2 transition-colors hover:border-ink hover:text-ink"
                >
                  <span className="optical-trim">+{argChips.hiddenCount}</span>
                </button>
              )}
              {argsExpanded && collapsedArgChips.hiddenCount > 0 && (
                <button
                  type="button"
                  onClick={() => setArgsExpanded(false)}
                  aria-expanded={true}
                  className="inline-flex h-6 cursor-pointer items-center border border-rule bg-surface px-2 py-0 font-mono text-[11px] leading-4 text-ink-3 transition-colors hover:border-ink hover:text-ink"
                >
                  <span className="optical-trim">−{collapsedArgChips.hiddenCount}</span>
                </button>
              )}
            </div>
          )}
          {envEntries.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="font-mono text-[11px] text-ink-3">{t.launchEnvLabel}</span>
              {envEntries.map(({ key, value, changed }) => (
                <ParamChip key={key} text={`${key}=${value}`} changed={changed} />
              ))}
            </div>
          )}
          {reqParamEntries.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="font-mono text-[11px] text-ink-3">
                {t.launchRequestParamsLabel}
              </span>
              {reqParamEntries.map(({ key, value, changed }) => (
                <ParamChip key={key} text={`${key}=${String(value)}`} changed={changed} />
              ))}
            </div>
          )}
        </div>
      )}

      {!blockedAdvisory && cmdText && (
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
        </div>
      )}
    </div>
  );

  if (tuning) {
    return (
      <div className="grid grid-cols-1 gap-rel-block border-t border-rule pt-rel-cluster @min-[52rem]:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
        <BenchmarkTuningPanel row={row} kind={kind} locale={locale} />
        {launchRecipe}
      </div>
    );
  }

  return <div className="border-t border-rule pt-rel-cluster">{launchRecipe}</div>;
}

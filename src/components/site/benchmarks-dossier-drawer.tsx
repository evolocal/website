"use client";

import { ArrowRight, X } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";

import { BenchmarkRowDetail } from "@/components/site/benchmarks-row-detail";
import { CropMarks } from "@/components/ui/crop-marks";
import { ScrollArea } from "@/components/ui/scroll-area";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { modelLabel } from "@/modules/community/benchmark-rows";
import type { UnifiedBenchmarkRow } from "@/modules/community/benchmark-unified";
import type { ModelSecurityPolicy } from "@/modules/community/model-security";

interface BenchmarksDossierTargetProps {
  row: UnifiedBenchmarkRow | null;
  otherConfigs?: readonly UnifiedBenchmarkRow[];
  onSelectOther?: (row: UnifiedBenchmarkRow) => void;
}

interface BenchmarksDossierActionProps {
  onClose: () => void;
  isCompared: boolean;
  onToggleCompare: (key: string) => void;
  securityPolicy?: ModelSecurityPolicy | null;
  locale?: Locale;
}

type BenchmarksDossierDrawerProps = BenchmarksDossierTargetProps & BenchmarksDossierActionProps;

export function BenchmarksDossierDrawer({
  row,
  otherConfigs = [],
  onSelectOther,
  onClose,
  isCompared,
  onToggleCompare,
  securityPolicy,
  locale = DEFAULT_LOCALE,
}: BenchmarksDossierDrawerProps) {
  const hub = getBenchmarksHubMessages(locale);
  const t = hub.dossier;

  useEffect(() => {
    if (!row) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [row, onClose]);

  if (!row) return null;

  const title = modelLabel(row);
  const kind = row.provenance === "official" ? "official" : "aggregates";
  const modelHref = `${localizePath("/benchmarks/models", locale)}?id=${encodeURIComponent(row.artifactId)}`;
  const hardwareHref = `${localizePath("/benchmarks/hardware", locale)}?hw=${encodeURIComponent(row.hardwareKey)}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-run-dossier-drawer="true"
      className="fixed inset-0 z-[400] flex items-center justify-center bg-scrim p-inset-nested-sm sm:p-inset-plate"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-full w-full max-w-[min(94vw,68rem)] flex-col border border-ink bg-paper"
        onClick={(event) => event.stopPropagation()}
      >
        <CropMarks />

        <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-rule-strong px-inset-surface py-inset-nested">
          <div className="min-w-0">
            <p className="token-label text-seal">
              {row.provenance === "official" ? t.kickerOfficial : t.kickerCommunity}
            </p>
            <h2 className="mt-1 flex flex-wrap items-center gap-2 text-xl font-normal tracking-[-0.02em] text-ink">
              <span className="truncate">{title}</span>
              {row.meta?.quantization && (
                <span className="inline-flex h-5 shrink-0 items-center border border-rule bg-surface-subtle px-inset-micro-x py-0 font-mono text-xs leading-4 text-ink-2">
                  <span className="optical-trim">{row.meta.quantization}</span>
                </span>
              )}
            </h2>
            <p className="mt-1 font-mono text-xs text-ink-3">
              {formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale)} ·{" "}
              <span className="text-seal">{row.engine}</span> · {row.backend}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleCompare(row.key)}
              className={cn(
                "inline-flex h-8 cursor-pointer items-center justify-center border px-3 font-mono text-xs leading-4 transition-colors",
                isCompared
                  ? "border-seal bg-surface-selected text-seal"
                  : "border-rule-strong text-ink hover:border-ink",
              )}
            >
              <span className="optical-trim">
                {isCompared ? t.comparedButton : t.compareButton}
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={hub.shell.closeDrawer}
              className="inline-flex h-8 cursor-pointer items-center gap-1 border border-rule-strong px-2 font-mono text-xs leading-4 text-ink-2 hover:border-ink hover:text-ink"
            >
              <X size={14} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
              <span className="optical-trim">{hub.shell.closeDrawer}</span>
            </button>
          </div>
        </div>

        <ScrollArea
          axis="y"
          overscrollContain
          fill
          className="min-h-0 flex-1"
          viewportClassName="space-y-6 px-inset-surface py-inset-surface"
        >
          {row.companionCommunity && (
            <div className="border border-rule-strong bg-surface-subtle px-4 py-3">
              <p className="token-label text-ink-3">{t.companionHeading}</p>
              <p className="mt-1 font-mono text-xs text-ink">
                {t.companionSummary(
                  row.companionCommunity.sampleCount ?? 0,
                  row.companionCommunity.contributorCount ?? 0,
                  row.companionCommunity.speed !== null
                    ? `${row.companionCommunity.speed.toFixed(1)} tok/s`
                    : "—",
                  row.companionCommunity.passRate !== null
                    ? `${(row.companionCommunity.passRate * 100).toFixed(1)}%`
                    : "—",
                )}
              </p>
            </div>
          )}

          <BenchmarkRowDetail
            row={row}
            kind={kind}
            mode="full"
            locale={locale}
            securityPolicy={securityPolicy}
          />

          {otherConfigs.length > 0 && (
            <div className="border-t border-rule pt-4">
              <p className="token-label text-ink-3">{t.otherConfigsHeading}</p>
              <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {otherConfigs.map((alt) => (
                  <li key={alt.key}>
                    <button
                      type="button"
                      onClick={() => onSelectOther?.(alt)}
                      className="flex w-full cursor-pointer items-center justify-between gap-2 border border-rule px-3 py-2 text-start font-mono text-xs transition-colors hover:border-ink hover:bg-surface-hover"
                    >
                      <span className="truncate text-ink">
                        {formatHardwareDisplay(alt.hardwareKey, alt.hardwareLabel, locale)} ·{" "}
                        <span className="text-seal">{alt.engine}</span>
                      </span>
                      <span className="shrink-0 tabular-nums text-ink-2">
                        {alt.passRate !== null ? `${(alt.passRate * 100).toFixed(1)}%` : "—"} ·{" "}
                        {alt.speed !== null ? `${alt.speed.toFixed(1)} tok/s` : "—"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </ScrollArea>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-rule-strong bg-surface-subtle px-inset-surface py-3 font-mono text-xs">
          <Link
            href={asRoute(modelHref)}
            className="inline-flex items-center gap-1 leading-4 text-seal no-underline hover:underline"
          >
            <span className="optical-trim">{t.openModelProfile}</span>
            <ArrowRight size={13} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
          </Link>
          {!row.hardwareProfile.unknown && (
            <Link
              href={asRoute(hardwareHref)}
              className="inline-flex items-center gap-1 leading-4 text-ink-2 no-underline hover:text-seal hover:underline"
            >
              <span className="optical-trim">{t.openHardwarePage}</span>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

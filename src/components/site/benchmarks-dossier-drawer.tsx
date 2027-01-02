"use client";

import { ArrowRight, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { EngineInline } from "@/components/site/benchmarks-engine-logo";
import { MemoryOverrideBadge } from "@/components/site/benchmarks-memory-override-badge";
import { BenchmarksModalPlate } from "@/components/site/benchmarks-modal-plate";
import { BenchmarkRowDetail } from "@/components/site/benchmarks-row-detail";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ShowMoreFooter } from "@/components/ui/show-more-footer";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { modelLabel } from "@/modules/community/benchmark-rows";
import type { UnifiedBenchmarkRow } from "@/modules/community/benchmark-unified";
import type { ModelSecurityPolicy } from "@/modules/community/model-security";

const OTHER_CONFIGS_BATCH = 8;

interface BenchmarksDossierTargetProps {
  row: UnifiedBenchmarkRow | null;
  otherConfigs?: readonly UnifiedBenchmarkRow[];
  onSelectOther?: (row: UnifiedBenchmarkRow) => void;
}

interface BenchmarksDossierActionProps {
  onClose: () => void;
  isCompared?: boolean;
  onToggleCompare?: (key: string) => void;
  onBeforeNavigate?: () => void;
}

interface BenchmarksDossierPresentationProps {
  securityPolicy?: ModelSecurityPolicy | null;
  locale?: Locale;
}

type BenchmarksDossierDrawerProps = BenchmarksDossierTargetProps &
  BenchmarksDossierActionProps &
  BenchmarksDossierPresentationProps;

export function BenchmarksDossierDrawer({
  row,
  otherConfigs = [],
  onSelectOther,
  onClose,
  isCompared = false,
  onToggleCompare,
  onBeforeNavigate,
  securityPolicy,
  locale = DEFAULT_LOCALE,
}: BenchmarksDossierDrawerProps) {
  const hub = getBenchmarksHubMessages(locale);
  const t = hub.dossier;
  const bodyRef = useRef<HTMLDivElement>(null);
  const configBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pendingFocusIdxRef = useRef<number | null>(null);
  const [configState, setConfigState] = useState<{
    artifactId: string | null;
    shown: number;
    announcement: string;
  }>({
    artifactId: null,
    shown: OTHER_CONFIGS_BATCH,
    announcement: "",
  });
  const rowKey = row?.key ?? null;
  const rowArtifactId = row?.artifactId ?? null;
  const shownConfigs =
    configState.artifactId === rowArtifactId ? configState.shown : OTHER_CONFIGS_BATCH;
  const announcement = configState.artifactId === rowArtifactId ? configState.announcement : "";

  useEffect(() => {
    if (bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }
  }, [rowKey]);

  useEffect(() => {
    const idx = pendingFocusIdxRef.current;
    if (idx === null) return;
    pendingFocusIdxRef.current = null;
    const target = configBtnRefs.current[idx];
    if (target) {
      target.focus();
    }
  }, [shownConfigs]);

  if (!row) return null;

  const title = modelLabel(row);
  const kind =
    row.provenance === "official"
      ? "official"
      : row.key.startsWith("submission:")
        ? "submissions"
        : "aggregates";
  const canCompare = kind !== "submissions" && Boolean(onToggleCompare);
  const modelHref = `${localizePath("/benchmarks/models", locale)}?id=${encodeURIComponent(row.artifactId)}`;
  const hardwareHref = `${localizePath("/benchmarks/hardware", locale)}?hw=${encodeURIComponent(row.hardwareKey)}`;
  const visibleOthers = otherConfigs.slice(0, shownConfigs);
  const remainingOthers = Math.max(0, otherConfigs.length - visibleOthers.length);
  const nextBatchCount = Math.min(OTHER_CONFIGS_BATCH, remainingOthers);

  const handleLoadMoreOthers = () => {
    if (remainingOthers <= 0) return;
    const prevLen = visibleOthers.length;
    const added = Math.min(OTHER_CONFIGS_BATCH, remainingOthers);
    pendingFocusIdxRef.current = prevLen;
    setConfigState({
      artifactId: rowArtifactId,
      shown: shownConfigs + OTHER_CONFIGS_BATCH,
      announcement: t.otherConfigsLoaded(added),
    });
  };

  return (
    <BenchmarksModalPlate
      open
      ariaLabel={title}
      dataAttr="dossier"
      panelClassName="max-w-[min(94vw,68rem)]"
      onClose={onClose}
    >
      <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-rule-strong px-inset-surface py-inset-nested">
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-center gap-2 text-xl font-normal tracking-[-0.02em] text-ink">
            <span className="truncate">{title}</span>
            {row.meta?.quantization && (
              <span className="inline-flex h-5 shrink-0 items-center border border-rule bg-surface-subtle px-inset-micro-x py-0 font-mono text-xs leading-4 text-ink-2">
                <span className="optical-trim">{row.meta.quantization}</span>
              </span>
            )}
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-1 font-mono text-xs text-ink-3">
            <span className="text-seal">
              {row.provenance === "official" ? t.kickerOfficial : t.kickerCommunity}
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatHardwareDisplay(row.hardwareKey, row.hardwareLabel, locale)}</span>
            <span aria-hidden="true">·</span>
            <EngineInline engine={row.engine} />
            <span aria-hidden="true">·</span>
            <span>{row.backend}</span>
            <MemoryOverrideBadge launchConfig={row.launchConfig} compact locale={locale} />
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {canCompare && onToggleCompare && (
            <button
              type="button"
              onClick={() => onToggleCompare(row.key)}
              className={cn(
                "inline-flex h-8 max-sm:min-h-11 cursor-pointer items-center justify-center border px-3 font-mono text-xs leading-4 transition-colors",
                isCompared
                  ? "border-seal bg-surface-selected text-seal"
                  : "border-rule-strong text-ink hover:border-ink",
              )}
            >
              <span className="optical-trim">
                {isCompared ? t.comparedButton : t.compareButton}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={hub.shell.closeDrawer}
            className="inline-flex h-8 max-sm:min-h-11 cursor-pointer items-center gap-1 border border-rule-strong px-2 font-mono text-xs leading-4 text-ink-2 hover:border-ink hover:text-ink"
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
        viewportRef={bodyRef}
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
              {visibleOthers.map((alt, idx) => (
                <li key={alt.key}>
                  <button
                    ref={(el) => {
                      configBtnRefs.current[idx] = el;
                    }}
                    type="button"
                    onClick={() => onSelectOther?.(alt)}
                    className="flex min-h-9 max-sm:min-h-11 w-full cursor-pointer items-center justify-between gap-2 border border-rule px-3 py-2 text-start font-mono text-xs transition-colors hover:border-ink hover:bg-surface-hover"
                  >
                    <span className="flex min-w-0 items-center gap-1 text-ink">
                      <span className="truncate">
                        {formatHardwareDisplay(alt.hardwareKey, alt.hardwareLabel, locale)}
                      </span>
                      <span className="shrink-0">·</span>
                      <EngineInline engine={alt.engine} className="shrink-0" />
                    </span>
                    <span className="shrink-0 tabular-nums text-ink-2">
                      {alt.passRate !== null ? `${(alt.passRate * 100).toFixed(1)}%` : "—"} ·{" "}
                      {alt.speed !== null ? `${alt.speed.toFixed(1)} tok/s` : "—"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {otherConfigs.length > OTHER_CONFIGS_BATCH && (
              <ShowMoreFooter
                shownCount={visibleOthers.length}
                totalCount={otherConfigs.length}
                nextBatchCount={nextBatchCount}
                done={remainingOthers <= 0}
                onLoadMore={handleLoadMoreOthers}
                announcement={announcement}
                locale={locale}
                className="mt-3 border-t-0 pt-2"
              />
            )}
          </div>
        )}
      </ScrollArea>

      <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-rule-strong bg-surface-subtle px-inset-surface py-3 font-mono text-xs">
        <Link
          href={asRoute(modelHref)}
          onClick={onBeforeNavigate}
          className="inline-flex max-sm:min-h-11 items-center gap-1 leading-4 text-seal no-underline hover:underline"
        >
          <span className="optical-trim">{t.openModelProfile}</span>
          <ArrowRight size={13} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
        </Link>
        {!row.hardwareProfile.unknown && (
          <Link
            href={asRoute(hardwareHref)}
            onClick={onBeforeNavigate}
            className="inline-flex max-sm:min-h-11 items-center gap-1 leading-4 text-ink-2 no-underline hover:text-seal hover:underline"
          >
            <span className="optical-trim">{t.openHardwarePage}</span>
          </Link>
        )}
      </div>
    </BenchmarksModalPlate>
  );
}

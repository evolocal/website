"use client";

import Link from "next/link";
import type { CSSProperties } from "react";

import "./benchmarks-frontier-nodes.css";
import { EngineInline } from "@/components/site/benchmarks-engine-logo";
import type {
  FrontierDotItem,
  FrontierMarkerItem,
  FrontierNodeBase,
  ResolvedNodeBrand,
} from "@/components/site/benchmarks-frontier-layout";
import {
  BaseModelOriginInline,
  ModelOrgLogo,
} from "@/components/site/benchmarks-model-cells";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { formatHardwareDisplay } from "@/lib/i18n/messages/benchmarks";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import type { UnifiedBenchmarkRow } from "@/modules/community/benchmark-unified";
import { formatBytes } from "@/modules/community/metric-format";
import { formatOrgMonogram } from "@/modules/community/model-org-logos";

export {
  resolveNodeBrand,
  selectFrontierNodes,
  type FrontierDotItem,
  type FrontierMarkerItem,
  type FrontierNodeBase,
  type ResolvedNodeBrand,
} from "@/components/site/benchmarks-frontier-layout";

function staggerDelay(index: number, stepMs: number): CSSProperties {
  return { animationDelay: `${index * stepMs}ms` };
}

export function FrontierCrosshair({
  leftPct,
  topPct,
  passPct,
  speedTps,
}: {
  leftPct: number;
  topPct: number;
  passPct: number;
  speedTps: number;
}) {
  return (
    <div
      aria-hidden="true"
      data-frontier-crosshair="true"
      className="pointer-events-none absolute inset-0 z-[2]"
    >
      <div className="frontier-crosshair-v" style={{ left: `${leftPct}%` }} />
      <div className="frontier-crosshair-h" style={{ top: `${topPct}%` }} />
      <span
        style={{ left: `${leftPct}%` }}
        className="frontier-axis-pill bottom-0 inline-flex h-4 -translate-x-1/2 items-center whitespace-nowrap bg-seal px-1 py-0 font-mono text-[10px] leading-4 tabular-nums text-paper"
      >
        <span className="optical-trim">{speedTps.toFixed(0)} tok/s</span>
      </span>
      <span
        style={{ top: `${topPct}%` }}
        className="frontier-axis-pill end-full me-1 inline-flex h-4 -translate-y-1/2 items-center whitespace-nowrap bg-seal px-1 py-0 font-mono text-[10px] leading-4 tabular-nums text-paper"
      >
        <span className="optical-trim">{passPct.toFixed(1)}%</span>
      </span>
    </div>
  );
}

function FrontierCoinContent({ brand }: { brand: ResolvedNodeBrand }) {
  const primaryAsset = brand.baseAsset ?? brand.orgAsset;
  const monogram = formatOrgMonogram(brand.baseOrigin.modelName || brand.org);

  return (
    <>
      {primaryAsset ? (
        <img
          src={primaryAsset.src}
          alt=""
          aria-hidden="true"
          width={22}
          height={22}
          decoding="async"
          data-mono={primaryAsset.monochrome ? "true" : "false"}
          data-deep-color={primaryAsset.deepColor ? "true" : "false"}
          data-avatar={primaryAsset.avatar ? "true" : "false"}
          className="frontier-coin__base-img"
        />
      ) : (
        <span className="frontier-coin__monogram">{monogram}</span>
      )}

      {brand.showDistinctOrgPip && brand.orgAsset && (
        <span
          className="frontier-coin__org-pip"
          data-avatar={brand.orgAsset.avatar ? "true" : "false"}
        >
          <img
            src={brand.orgAsset.src}
            alt=""
            aria-hidden="true"
            width={12}
            height={12}
            decoding="async"
            data-mono={brand.orgAsset.monochrome ? "true" : "false"}
            data-deep-color={brand.orgAsset.deepColor ? "true" : "false"}
            className="frontier-coin__org-img"
          />
        </span>
      )}
    </>
  );
}

function FrontierHoverCard({
  item,
  locale,
}: {
  item: FrontierNodeBase;
  locale: Locale;
}) {
  const alignRight = item.leftPct > 55;
  const placeBelow = item.topPct < 48;
  const mem = item.row.peakGpuMemBytes ?? item.row.peakMemBytes;
  const hw = formatHardwareDisplay(item.row.hardwareKey, item.row.hardwareLabel, locale);

  return (
    <div
      role="tooltip"
      data-frontier-hover-card="true"
      className={cn(
        "pointer-events-none absolute z-50 min-w-[232px] max-w-[304px] border border-ink bg-paper px-3 py-2 font-mono text-[11px] leading-snug text-ink",
        placeBelow
          ? "frontier-card-enter--below top-full mt-4"
          : "frontier-card-enter--above bottom-full mb-4",
        alignRight ? "end-0 border-e-2 border-e-seal" : "start-0 border-s-2 border-s-seal",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-xs text-ink">{item.label}</span>
        {item.row.meta?.quantization && (
          <span className="inline-flex h-4 shrink-0 items-center border border-rule bg-surface-subtle px-1 text-[10px] leading-4 text-ink-2">
            <span className="optical-trim">{item.row.meta.quantization}</span>
          </span>
        )}
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 tabular-nums">
        <span className="text-sm text-seal">{item.y.toFixed(1)}%</span>
        <span className="text-xs text-ink">{item.x.toFixed(1)} tok/s</span>
        {mem !== null && <span className="text-[10px] text-ink-3">{formatBytes(mem)}</span>}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 border-t border-rule pt-2 text-[10px] text-ink-2">
        <span className="min-w-0 truncate">
          <BaseModelOriginInline origin={item.brand.baseOrigin} locale={locale} compact />
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
          <ModelOrgLogo org={item.brand.org} size="xs" />
          <span>{item.brand.org}</span>
        </span>
      </div>
      <div className="mt-1 flex items-center gap-2 text-[10px] text-ink-3">
        <EngineInline engine={item.row.engine} className="shrink-0" />
        <span>·</span>
        <span className="truncate">{hw}</span>
      </div>
    </div>
  );
}

interface DualLogoNodePinProps {
  item: FrontierMarkerItem;
  isHovered: boolean;
  dimCallout: boolean;
  staggerIndex?: number;
  locale: Locale;
  onActivate: (id: string) => void;
  onDeactivate: (id: string) => void;
}

export function DualLogoNodePin({
  item,
  isHovered,
  dimCallout,
  staggerIndex = 0,
  locale,
  onActivate,
  onDeactivate,
}: DualLogoNodePinProps) {
  const alignRight = item.leftPct > 55;
  const href = `${localizePath(`/benchmarks/${item.row.track}`, locale)}?run=${encodeURIComponent(item.row.key)}`;
  const ariaLabel = `${item.label} · ${item.brand.org} · ${item.y.toFixed(1)}% · ${item.x.toFixed(1)} tok/s`;

  const sizeClass = item.isCallout
    ? "frontier-coin--lg"
    : item.isFrontier
      ? "frontier-coin--md"
      : "frontier-coin--sm";

  return (
    <div
      style={{ left: `${item.leftPct}%`, top: `${item.topPct}%` }}
      className={cn(
        "pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2",
        isHovered ? "z-40" : item.isCallout ? "z-[25]" : item.isFrontier ? "z-20" : "z-10",
      )}
    >
      <div className="frontier-pin-enter" style={staggerDelay(staggerIndex, 28)}>
        <Link
          href={asRoute(href)}
          aria-label={ariaLabel}
          data-frontier-node={item.id}
          data-frontier-optimal={item.isFrontier ? "true" : "false"}
          onMouseEnter={() => onActivate(item.id)}
          onFocus={() => onActivate(item.id)}
          onMouseLeave={() => onDeactivate(item.id)}
          onBlur={() => onDeactivate(item.id)}
          className={cn(
            "frontier-coin no-underline",
            sizeClass,
            isHovered && "frontier-coin--hovered",
          )}
        >
          <FrontierCoinContent brand={item.brand} />
        </Link>
      </div>

      {item.isCallout && !isHovered && (
        <span
          className={cn(
            "pointer-events-none absolute hidden whitespace-nowrap border-seal bg-paper/95 px-2 py-1 font-mono text-[10px] leading-tight text-ink transition-opacity sm:block",
            item.calloutPlacement === "above" ? "bottom-full mb-2" : "top-full mt-2",
            alignRight ? "end-0 border-e-2 text-end" : "start-0 border-s-2 text-start",
            dimCallout && "opacity-35",
          )}
        >
          <span className="block text-ink">{item.label}</span>
          <span className="block text-seal tabular-nums">
            {item.y.toFixed(1)}% · {Math.round(item.x)} tok/s
          </span>
        </span>
      )}

      {isHovered && <FrontierHoverCard item={item} locale={locale} />}
    </div>
  );
}

interface FrontierDotPinProps {
  item: FrontierDotItem;
  isHovered: boolean;
  dimmed: boolean;
  staggerIndex?: number;
  locale: Locale;
  onActivate: (id: string) => void;
  onDeactivate: (id: string) => void;
}

export function FrontierDotPin({
  item,
  isHovered,
  dimmed,
  staggerIndex = 0,
  locale,
  onActivate,
  onDeactivate,
}: FrontierDotPinProps) {
  const href = `${localizePath(`/benchmarks/${item.row.track}`, locale)}?run=${encodeURIComponent(item.row.key)}`;
  const ariaLabel = `${item.label} · ${item.brand.org} · ${item.y.toFixed(1)}% · ${item.x.toFixed(1)} tok/s`;

  return (
    <div
      style={{ left: `${item.leftPct}%`, top: `${item.topPct}%` }}
      className={cn(
        "pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2",
        isHovered ? "z-40" : "z-[5]",
      )}
    >
      <div className="frontier-dot-enter" style={staggerDelay(staggerIndex, 8)}>
        <Link
          href={asRoute(href)}
          aria-label={ariaLabel}
          data-frontier-dot={item.id}
          onMouseEnter={() => onActivate(item.id)}
          onFocus={() => onActivate(item.id)}
          onMouseLeave={() => onDeactivate(item.id)}
          onBlur={() => onDeactivate(item.id)}
          className={cn(
            "no-underline",
            isHovered
              ? "frontier-coin frontier-coin--sm frontier-coin--hovered frontier-coin--pop"
              : "frontier-dot-hit",
          )}
        >
          {isHovered ? (
            <FrontierCoinContent brand={item.brand} />
          ) : (
            <span
              className={cn("frontier-dot-core", dimmed && "frontier-dot-core--dimmed")}
            />
          )}
        </Link>
      </div>

      {isHovered && <FrontierHoverCard item={item} locale={locale} />}
    </div>
  );
}

export function FrontierInspectorBar({
  row,
  brand,
  passPct,
  speedTps,
  locale = DEFAULT_LOCALE,
}: {
  row: UnifiedBenchmarkRow;
  brand: ResolvedNodeBrand;
  passPct: number;
  speedTps: number;
  locale?: Locale;
}) {
  return (
    <div className="mt-3 border border-rule-strong bg-surface-subtle px-3 py-2 font-mono text-xs text-ink">
      <div
        key={row.key}
        className="frontier-inspector-swap flex flex-wrap items-center justify-between gap-2"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <BaseModelOriginInline origin={brand.baseOrigin} locale={locale} compact />
          <span className="text-ink-3">·</span>
          <span className="inline-flex items-center gap-1">
            <ModelOrgLogo org={brand.org} size="xs" />
            <span className="text-ink-2">{brand.org}</span>
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-3 tabular-nums">
          <EngineInline engine={row.engine} />
          <span className="text-ink">{passPct.toFixed(1)}%</span>
          <span className="text-ink-2">{speedTps.toFixed(1)} tok/s</span>
        </div>
      </div>
    </div>
  );
}

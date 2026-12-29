"use client";

import Link from "next/link";

import "./benchmarks-frontier-nodes.css";
import {
  BaseModelOriginInline,
  ModelOrgLogo,
} from "@/components/site/benchmarks-model-cells";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { modelLabel } from "@/modules/community/benchmark-rows";
import type { UnifiedBenchmarkRow } from "@/modules/community/benchmark-unified";
import {
  formatOrgMonogram,
  resolveBaseModelLogo,
  resolveModelPublishingIdentity,
  resolveOrgLogo,
  type ModelBaseOrigin,
  type ModelOrgLogoAsset,
} from "@/modules/community/model-org-logos";

export interface ResolvedNodeBrand {
  org: string;
  orgAsset: ModelOrgLogoAsset | null;
  baseOrigin: ModelBaseOrigin;
  baseAsset: ModelOrgLogoAsset | null;
  showDistinctOrgPip: boolean;
}

export function resolveNodeBrand(row: UnifiedBenchmarkRow): ResolvedNodeBrand {
  const title = modelLabel(row);
  const identity = resolveModelPublishingIdentity({
    title,
    modelPublisher: row.meta?.model_publisher,
    artifactPublisher: row.meta?.artifact_publisher,
    baseModel: row.meta?.base_model,
    sources: row.meta?.sources ?? [],
  });
  const baseOrigin: ModelBaseOrigin = identity.derived ?? {
    modelName: title,
    publisher: row.meta?.model_publisher ?? "",
  };
  const orgAsset = resolveOrgLogo(identity.org);
  const baseAsset = resolveBaseModelLogo(baseOrigin);
  const showDistinctOrgPip = Boolean(
    baseAsset && orgAsset && baseAsset.src !== orgAsset.src,
  );
  return {
    org: identity.org,
    orgAsset,
    baseOrigin,
    baseAsset,
    showDistinctOrgPip,
  };
}

export interface FrontierMarkerItem {
  id: string;
  label: string;
  x: number;
  y: number;
  leftPct: number;
  topPct: number;
  row: UnifiedBenchmarkRow;
  brand: ResolvedNodeBrand;
  isCallout: boolean;
  calloutPlacement: "above" | "below";
}

interface DualLogoNodePinProps {
  item: FrontierMarkerItem;
  isActive: boolean;
  locale: Locale;
  onActivate: (id: string) => void;
  onDeactivate: (id: string) => void;
}

export function DualLogoNodePin({
  item,
  isActive,
  locale,
  onActivate,
  onDeactivate,
}: DualLogoNodePinProps) {
  const alignRight = item.leftPct > 55;
  const href = `${localizePath(`/benchmarks/${item.row.track}`, locale)}?run=${encodeURIComponent(item.row.key)}`;
  const primaryAsset = item.brand.baseAsset ?? item.brand.orgAsset;
  const monogram = formatOrgMonogram(item.brand.baseOrigin.modelName || item.brand.org);

  return (
    <div
      style={{ left: `${item.leftPct}%`, top: `${item.topPct}%` }}
      className={cn(
        "pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2",
        isActive ? "z-30" : item.isCallout ? "z-20" : "z-10 hidden sm:block",
      )}
    >
      <Link
        href={asRoute(href)}
        onMouseEnter={() => onActivate(item.id)}
        onFocus={() => onActivate(item.id)}
        onMouseLeave={() => onDeactivate(item.id)}
        title={`${item.label} · ${item.brand.org} · ${item.y.toFixed(1)}% · ${item.x.toFixed(1)} tok/s`}
        className={cn(
          "frontier-coin no-underline",
          item.isCallout ? "frontier-coin--lg" : "frontier-coin--sm",
          isActive && "frontier-coin--active",
        )}
      >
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

        {item.brand.showDistinctOrgPip && item.brand.orgAsset && (
          <span
            className="frontier-coin__org-pip"
            data-avatar={item.brand.orgAsset.avatar ? "true" : "false"}
          >
            <img
              src={item.brand.orgAsset.src}
              alt=""
              aria-hidden="true"
              width={12}
              height={12}
              decoding="async"
              data-mono={item.brand.orgAsset.monochrome ? "true" : "false"}
              data-deep-color={item.brand.orgAsset.deepColor ? "true" : "false"}
              className="frontier-coin__org-img"
            />
          </span>
        )}

        {item.isCallout && (
          <span
            className={cn(
              "pointer-events-none absolute hidden whitespace-nowrap border-seal bg-paper/95 px-2 py-1 font-mono text-[10px] leading-tight text-ink sm:block",
              item.calloutPlacement === "above" ? "bottom-full mb-2" : "top-full mt-2",
              alignRight ? "end-0 border-e-2 text-end" : "start-0 border-s-2 text-start",
            )}
          >
            <span className="block text-ink">{item.label}</span>
            <span className="block text-seal tabular-nums">
              {item.y.toFixed(1)}% · {Math.round(item.x)} tok/s
            </span>
          </span>
        )}
      </Link>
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
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border border-rule-strong bg-surface-subtle px-3 py-2 font-mono text-xs text-ink">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <BaseModelOriginInline origin={brand.baseOrigin} locale={locale} compact />
        <span className="text-ink-3">·</span>
        <span className="inline-flex items-center gap-1">
          <ModelOrgLogo org={brand.org} size="xs" />
          <span className="text-ink-2">{brand.org}</span>
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-3 tabular-nums">
        <span className="text-seal">{row.engine}</span>
        <span className="text-ink">{passPct.toFixed(1)}%</span>
        <span className="text-ink-2">{speedTps.toFixed(1)} tok/s</span>
      </div>
    </div>
  );
}

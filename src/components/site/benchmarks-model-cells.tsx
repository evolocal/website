import { ArrowUpRight, Cpu } from "lucide-react";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import {
  formatOrgMonogram,
  resolveBaseModelLogo,
  resolveModelPublishingIdentity,
  resolveOrgLogo,
  type ModelBaseOrigin,
} from "@/modules/community/model-org-logos";
import {
  type ModelHostLink,
  type ModelHostPlatform,
} from "@/modules/community/official-catalog";

import "./model-org-logo.css";

export const PLATFORM_LOGO_SRC: Record<ModelHostPlatform, string> = {
  huggingface: "/images/tools/hugging-face.svg",
  modelscope: "/images/platforms/modelscope.svg",
};

export type ModelOrgLogoSize = "xs" | "sm" | "md";

const ORG_LOGO_SIZES: Record<
  ModelOrgLogoSize,
  { box: string; avatarBox: string; imgSize: number; text: string }
> = {
  xs: { box: "h-4 w-4 p-0", avatarBox: "h-4 w-4 p-0", imgSize: 14, text: "text-[9px]" },
  sm: { box: "h-6 w-6 p-1", avatarBox: "h-6 w-6 p-0", imgSize: 16, text: "text-[10px]" },
  md: { box: "h-7 w-7 p-1", avatarBox: "h-7 w-7 p-0", imgSize: 20, text: "text-[11px]" },
};

function getPlatformLabels(platform: ModelHostPlatform): { short: string; full: string } {
  switch (platform) {
    case "huggingface":
      return { short: "HF", full: "Hugging Face" };
    case "modelscope":
      return { short: "MS", full: "ModelScope" };
    default: {
      const exhaustive: never = platform;
      return exhaustive;
    }
  }
}

export function PlatformLogo({
  platform,
  className = "h-4 w-4",
}: {
  platform: ModelHostPlatform;
  className?: string;
}) {
  return (
    <img
      src={PLATFORM_LOGO_SRC[platform]}
      alt=""
      aria-hidden="true"
      width={16}
      height={16}
      decoding="async"
      className={`${className} shrink-0 object-contain select-none`}
    />
  );
}

export function ModelOrgLogo({
  org,
  size = "md",
  className = "",
}: {
  org: string;
  size?: ModelOrgLogoSize;
  className?: string;
}) {
  const asset = resolveOrgLogo(org);
  const { box, avatarBox, imgSize, text } = ORG_LOGO_SIZES[size];
  const inline = size === "xs";

  if (asset) {
    return (
      <span
        className={`model-org-logo ${asset.avatar ? avatarBox : box} ${className}`.trim()}
        data-mono={asset.monochrome ? "true" : "false"}
        data-deep-color={asset.deepColor ? "true" : "false"}
        data-avatar={asset.avatar ? "true" : "false"}
        data-inline={inline ? "true" : "false"}
        title={org || undefined}
        aria-hidden="true"
      >
        <img
          src={asset.src}
          alt=""
          width={imgSize}
          height={imgSize}
          decoding="async"
          className="model-org-logo__img"
        />
      </span>
    );
  }

  const monogram = formatOrgMonogram(org);
  if (monogram) {
    return (
      <span
        className={`model-org-logo ${box} ${className}`.trim()}
        data-fallback="true"
        title={org}
        aria-hidden="true"
      >
        <span className={`model-org-logo__monogram ${text}`}>{monogram}</span>
      </span>
    );
  }

  return (
    <span
      className={`model-org-logo ${box} text-ink-3 ${className}`.trim()}
      data-fallback="true"
      data-inline={inline ? "true" : "false"}
      aria-hidden="true"
    >
      <Cpu size={imgSize} strokeWidth={1.5} />
    </span>
  );
}

export function BaseModelOriginInline({
  origin,
  locale = DEFAULT_LOCALE,
  valueOnly = false,
  compact = false,
}: {
  origin: ModelBaseOrigin;
  locale?: Locale;
  valueOnly?: boolean;
  compact?: boolean;
}) {
  const t = getBenchmarksMessages(locale).modelCells;
  const asset = resolveBaseModelLogo(origin);
  const fallbackMonogram = !asset ? formatOrgMonogram(origin.publisher || origin.modelName) : "";
  const label = valueOnly ? origin.modelName : t.derivedFrom(origin.modelName);

  return (
    <span
      className={`inline-flex max-w-full items-center gap-rel-atomic ${compact ? "text-ink-3" : "text-ink-2"}`}
      title={t.derivedFrom(origin.modelName)}
    >
      {asset ? (
        <img
          src={asset.src}
          alt=""
          aria-hidden="true"
          width={12}
          height={12}
          decoding="async"
          data-mono={asset.monochrome ? "true" : "false"}
          data-deep-color={asset.deepColor ? "true" : "false"}
          data-avatar={asset.avatar ? "true" : "false"}
          className={`model-base-icon ${asset.avatar ? "h-4 w-4 border border-rule" : "h-3 w-3"}`}
        />
      ) : fallbackMonogram ? (
        <span
          aria-hidden="true"
          className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center border border-rule bg-surface-subtle px-1 font-mono text-[9px] leading-none font-semibold text-ink-2"
        >
          {fallbackMonogram}
        </span>
      ) : (
        <Cpu aria-hidden="true" size={12} strokeWidth={1.5} className="shrink-0 text-ink-3" />
      )}
      <span className="min-w-0 truncate">{label}</span>
    </span>
  );
}

function PlatformLinks({
  sources,
  locale = DEFAULT_LOCALE,
}: {
  sources: readonly ModelHostLink[];
  locale?: Locale;
}) {
  if (sources.length === 0) return null;
  const t = getBenchmarksMessages(locale).modelCells;
  return (
    <span className="inline-flex flex-wrap items-center gap-rel-tight">
      {sources.map((src) => {
        const labels = getPlatformLabels(src.platform);
        return (
          <a
            key={`${src.platform}:${src.repo}`}
            href={src.url}
            target="_blank"
            rel="noopener noreferrer"
            title={t.platformTitle(labels.full, src.repo)}
            className="inline-flex items-center gap-rel-atomic font-mono text-[11px] leading-4 text-ink-3 no-underline transition-colors duration-150 hover:text-seal hover:underline"
          >
            <PlatformLogo platform={src.platform} className="h-3 w-3" />
            <span>{labels.short}</span>
            <ArrowUpRight aria-hidden="true" size={12} strokeWidth={1.5} className="shrink-0" />
            <span className="sr-only">{t.platformSr(labels.full, src.repo)}</span>
          </a>
        );
      })}
    </span>
  );
}

interface ModelIdentityTitlesProps {
  title?: string;
  quantization?: string;
}

interface ModelIdentityPublishersProps {
  modelPublisher?: string;
  artifactPublisher?: string;
  baseModel?: string;
}

interface ModelIdentityLinksProps {
  sources?: readonly ModelHostLink[];
  showLinks?: boolean;
}

interface ModelIdentityLayoutProps {
  compact?: boolean;
  locale?: Locale;
}

interface ModelIdentityProps
  extends ModelIdentityTitlesProps,
    ModelIdentityPublishersProps,
    ModelIdentityLinksProps,
    ModelIdentityLayoutProps {
  artifactId: string;
}

export function ModelIdentity({
  artifactId,
  title,
  quantization,
  modelPublisher,
  artifactPublisher,
  baseModel,
  sources = [],
  compact = false,
  showLinks = true,
  locale = DEFAULT_LOCALE,
}: ModelIdentityProps) {
  const displayTitle = title && title !== artifactId ? title : artifactId;
  const hasTitle = displayTitle !== artifactId;
  const identity = resolveModelPublishingIdentity({
    title: displayTitle,
    modelPublisher,
    artifactPublisher,
    baseModel,
    sources,
  });
  const visibleSources = showLinks ? sources : [];
  const showAuthorRow = Boolean(identity.org || hasTitle || visibleSources.length > 0);
  const titleClass = hasTitle
    ? compact
      ? "break-words text-sm leading-snug text-ink"
      : "break-words text-[15px] leading-snug text-ink"
    : compact
      ? "break-words font-mono text-[13px] leading-snug text-ink"
      : "break-words font-mono text-sm leading-snug text-ink";

  return (
    <div className="flex min-w-0 items-start gap-rel-tight">
      <ModelOrgLogo org={identity.org} size={compact ? "sm" : "md"} />
      <div className="min-w-0 flex-1">
        <div
          className={`flex flex-wrap items-center ${compact ? "gap-rel-atomic" : "gap-rel-tight"}`}
        >
          <span className={titleClass} title={artifactId}>
            {displayTitle}
          </span>
          {quantization ? (
            <span className="inline-flex h-5 shrink-0 items-center bg-surface-subtle px-inset-micro-x py-0 font-mono text-[11px] leading-4 text-ink-2">
              <span className="optical-trim">{quantization}</span>
            </span>
          ) : null}
        </div>
        {showAuthorRow ? (
          <div
            className="mt-rel-atomic flex flex-wrap items-center gap-x-rel-tight gap-y-rel-atomic font-mono text-[11px] text-ink-3"
            title={artifactId}
          >
            {identity.org ? (
              compact ? (
                <span className="break-all text-ink-2">{identity.org}</span>
              ) : (
                <strong className="text-[13px] break-all text-seal">{identity.org}</strong>
              )
            ) : hasTitle ? (
              <span className="break-all">{artifactId}</span>
            ) : null}
            {showLinks && <PlatformLinks sources={sources} locale={locale} />}
          </div>
        ) : null}
        {identity.derived ? (
          <div className="mt-rel-atomic flex min-w-0 items-center font-mono text-[11px]">
            <BaseModelOriginInline
              origin={identity.derived}
              locale={locale}
              compact={compact}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import {
  resolveArtifactAuthors,
  type ModelHostLink,
  type ModelHostPlatform,
} from "@/modules/community/official-catalog";

export const PLATFORM_LOGO_SRC: Record<ModelHostPlatform, string> = {
  huggingface: "/images/tools/hugging-face.svg",
  modelscope: "/images/platforms/modelscope.svg",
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
    /* eslint-disable-next-line @next/next/no-img-element */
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
            className="inline-flex items-center gap-rel-atomic text-xs leading-4 text-ink-3 no-underline transition-colors duration-150 hover:text-seal hover:underline"
          >
            <span>{labels.short}</span>
            <span className="sr-only">{t.platformSr(labels.full, src.repo)}</span>
          </a>
        );
      })}
    </span>
  );
}

export function ModelIdentity({
  artifactId,
  title,
  quantization,
  modelPublisher,
  artifactPublisher,
  sources = [],
  compact = false,
  showLinks = true,
  locale = DEFAULT_LOCALE,
}: {
  artifactId: string;
  title?: string;
  quantization?: string;
  modelPublisher?: string;
  artifactPublisher?: string;
  sources?: readonly ModelHostLink[];
  compact?: boolean;
  showLinks?: boolean;
  locale?: Locale;
}) {
  const t = getBenchmarksMessages(locale).modelCells;
  const displayTitle = title && title !== artifactId ? title : artifactId;
  const hasTitle = displayTitle !== artifactId;
  const authors = resolveArtifactAuthors(modelPublisher, artifactPublisher, sources);
  const visibleSources = showLinks ? sources : [];
  const showMetaRow = Boolean(authors.primary || hasTitle || visibleSources.length > 0);
  const titleClass = hasTitle
    ? compact
      ? "break-words text-sm leading-snug text-ink"
      : "break-words text-[15px] leading-snug font-medium text-ink"
    : compact
      ? "break-words font-mono text-[13px] leading-snug text-ink"
      : "break-words font-mono text-sm leading-snug text-ink";

  return (
    <div className="min-w-0">
      <div className={`flex flex-wrap items-baseline ${compact ? "gap-rel-atomic" : "gap-rel-tight"}`}>
        <span className={titleClass} title={artifactId}>
          {displayTitle}
        </span>
        {quantization ? (
          <span className="font-mono text-xs text-ink-3">
            {quantization}
          </span>
        ) : null}
      </div>
      {showMetaRow ? (
        <div
          className={`${compact ? "mt-rel-atomic" : "mt-rel-tight"} flex flex-wrap items-center gap-x-rel-tight gap-y-rel-atomic text-xs text-ink-3`}
          title={artifactId}
        >
          {authors.primary ? (
            <span>
              {compact ? (
                <span className="text-ink-2">{authors.primary}</span>
              ) : (
                <strong className="font-medium break-all text-ink-2">{authors.primary}</strong>
              )}
              {authors.secondary && (
                <span>
                  {t.quantByPrefix}
                  {compact ? authors.secondary : <strong className="font-medium break-all text-ink-2">{authors.secondary}</strong>}
                </span>
              )}
            </span>
          ) : hasTitle ? (
            <span className="break-all">{artifactId}</span>
          ) : null}
          {showLinks && <PlatformLinks sources={sources} locale={locale} />}
        </div>
      ) : null}
    </div>
  );
}

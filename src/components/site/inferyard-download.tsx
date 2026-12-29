"use client";

import { Fragment, type ReactNode, useEffect, useState } from "react";

import { ButtonAnchor, type ButtonAppearance } from "@/components/ui/button";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { useMounted } from "@/lib/mounted";
import { INFERYARD_DOWNLOAD_URL } from "@/lib/site";
import { cn } from "@/lib/utils";
import {
  detectStudioPlatform,
  fetchInferYardReleaseBrowser,
  getCachedInferYardRelease,
  STUDIO_PLATFORM_LABELS,
  STUDIO_PLATFORMS,
  type InferYardReleaseInfo,
  type StudioPlatform,
} from "@/modules/community/inferyard-release";

function readUserAgentPlatform(): string {
  if (!("userAgentData" in navigator)) return "";
  const data = navigator.userAgentData;
  if (!data || typeof data !== "object" || !("platform" in data)) return "";
  return typeof data.platform === "string" ? data.platform : "";
}

function detectClientStudioPlatform(): StudioPlatform | null {
  if (typeof navigator === "undefined") return null;
  const platformHint = readUserAgentPlatform() || navigator.platform || "";
  return detectStudioPlatform(navigator.userAgent || "", platformHint);
}

export function resolveInferYardDownloadTarget(
  release: InferYardReleaseInfo | null,
  platform: StudioPlatform | null,
  locale: Locale = DEFAULT_LOCALE,
): { href: string; title: string | undefined; srSuffix: string | null } {
  const asset = platform && release ? (release.assets[platform] ?? null) : null;
  if (!asset || !platform || !release) {
    return { href: INFERYARD_DOWNLOAD_URL, title: undefined, srSuffix: null };
  }
  const copy = getCommonMessages(locale).inferyardDownload;
  const platformLabel = STUDIO_PLATFORM_LABELS[platform];
  return {
    href: asset.url,
    title: copy.downloadForPlatformTitle(platformLabel, release.version),
    srSuffix: copy.downloadForPlatformSr(platformLabel, release.version),
  };
}

function useInferYardDownload() {
  const mounted = useMounted();
  const [fetchedRelease, setFetchedRelease] = useState<InferYardReleaseInfo | null>(null);

  useEffect(() => {
    let active = true;
    void fetchInferYardReleaseBrowser().then((info) => {
      if (active && info) {
        setFetchedRelease(info);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const platform = mounted ? detectClientStudioPlatform() : null;
  const release = mounted ? (fetchedRelease ?? getCachedInferYardRelease()) : null;

  return { platform, release };
}

export function InferYardDownloadLink({
  locale = DEFAULT_LOCALE,
  className,
  children,
}: {
  locale?: Locale;
  className?: string;
  children?: ReactNode;
}) {
  const { platform, release } = useInferYardDownload();
  const { href, title, srSuffix } = resolveInferYardDownloadTarget(release, platform, locale);

  return (
    <a href={href} title={title} className={className}>
      {children}
      {srSuffix ? <span className="sr-only">{srSuffix}</span> : null}
    </a>
  );
}

export function InferYardDownloadButton({
  locale = DEFAULT_LOCALE,
  variant = "solid",
  size = "sm",
  className,
  children,
}: ButtonAppearance & {
  locale?: Locale;
  className?: string;
  children?: ReactNode;
}) {
  const { platform, release } = useInferYardDownload();
  const { href, title, srSuffix } = resolveInferYardDownloadTarget(release, platform, locale);

  return (
    <ButtonAnchor
      href={href}
      title={title}
      variant={variant}
      size={size}
      locale={locale}
      className={className}
    >
      {children}
      {srSuffix ? <span className="sr-only">{srSuffix}</span> : null}
    </ButtonAnchor>
  );
}

interface InferYardPlatformLinksViewLayout {
  locale?: Locale;
  className?: string;
}

interface InferYardPlatformLinksViewProps extends InferYardPlatformLinksViewLayout {
  release: InferYardReleaseInfo | null;
  platform: StudioPlatform | null;
}

export function InferYardPlatformLinksView({
  release,
  platform,
  locale = DEFAULT_LOCALE,
  className,
}: InferYardPlatformLinksViewProps) {
  const common = getCommonMessages(locale);
  const copy = common.inferyardDownload;

  if (!release) {
    return <div className={className}>macOS · Windows · Linux</div>;
  }

  return (
    <div className={className} role="group" aria-label={copy.platformsAria}>
      <span className="text-ink-3">v{release.version}</span>
      {STUDIO_PLATFORMS.map((os) => {
        const label = STUDIO_PLATFORM_LABELS[os];
        const asset = release.assets[os];
        const isCurrent = platform === os;

        return (
          <Fragment key={os}>
            <span aria-hidden="true" className="text-ink-3">
              {" · "}
            </span>
            {asset ? (
              <a
                href={asset.url}
                title={copy.platformLinkTitle(label, release.version, asset.assetName)}
                className={cn(
                  "underline decoration-rule-strong underline-offset-4 transition-colors duration-150 hover:text-seal hover:decoration-seal",
                  isCurrent ? "text-ink" : "text-ink-2",
                )}
              >
                {label}
              </a>
            ) : (
              <span>{label}</span>
            )}
          </Fragment>
        );
      })}
      <span aria-hidden="true" className="text-ink-3">
        {" · "}
      </span>
      <a
        href={release.releaseUrl}
        target="_blank"
        rel="noopener noreferrer"
        title={copy.githubReleasesTitle}
        className="whitespace-nowrap text-ink-2 underline decoration-rule-strong underline-offset-4 transition-colors duration-150 hover:text-seal hover:decoration-seal"
      >
        {copy.githubReleases}
        <span className="sr-only">{common.markdown.opensInNewTab}</span>
      </a>
    </div>
  );
}

export function InferYardPlatformLinks({
  locale = DEFAULT_LOCALE,
  className,
}: {
  locale?: Locale;
  className?: string;
}) {
  const { platform, release } = useInferYardDownload();
  return (
    <InferYardPlatformLinksView
      release={release}
      platform={platform}
      locale={locale}
      className={className}
    />
  );
}

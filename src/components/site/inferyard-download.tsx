"use client";

import { Fragment, type MouseEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";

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
  isInferYardReleaseUnavailable,
  STUDIO_PLATFORM_LABELS,
  STUDIO_PLATFORMS,
  type InferYardReleaseInfo,
  type StudioPlatform,
} from "@/modules/community/inferyard-release";

const FALLBACK_PROBE_TIMEOUT_MS = 2500;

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

export async function resolveDownloadWithFallback(
  primaryUrl: string,
  fallbackUrl: string | undefined,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = FALLBACK_PROBE_TIMEOUT_MS,
  externalSignal?: AbortSignal,
): Promise<string> {
  if (!fallbackUrl || fallbackUrl === primaryUrl) return primaryUrl;
  if (externalSignal?.aborted) return primaryUrl;
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener("abort", onExternalAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(primaryUrl, {
      method: "HEAD",
      mode: "cors",
      credentials: "omit",
      signal: controller.signal,
    });
    return res.ok ? primaryUrl : fallbackUrl;
  } catch {
    return fallbackUrl;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

function useFallbackDownloadClick() {
  const inFlightRef = useRef(false);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
      controllerRef.current = null;
      inFlightRef.current = false;
    };
  }, []);

  return useCallback(
    (event: MouseEvent<HTMLAnchorElement>, primaryUrl: string, fallbackUrl: string | undefined) => {
      if (
        !fallbackUrl ||
        fallbackUrl === primaryUrl ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      event.preventDefault();
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      const controller = new AbortController();
      controllerRef.current = controller;
      void resolveDownloadWithFallback(
        primaryUrl,
        fallbackUrl,
        fetch,
        FALLBACK_PROBE_TIMEOUT_MS,
        controller.signal,
      )
        .then((resolvedUrl) => {
          if (controller.signal.aborted) return;
          window.location.assign(resolvedUrl);
        })
        .finally(() => {
          if (controllerRef.current === controller) {
            controllerRef.current = null;
            inFlightRef.current = false;
          }
        });
    },
    [],
  );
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
  const [fetchSettled, setFetchSettled] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchInferYardReleaseBrowser()
      .then((info) => {
        if (active && info) {
          setFetchedRelease(info);
        }
      })
      .finally(() => {
        if (active) {
          setFetchSettled(true);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const platform = mounted ? detectClientStudioPlatform() : null;
  const release = mounted ? (fetchedRelease ?? getCachedInferYardRelease()) : null;
  const unavailable = mounted && (fetchSettled || isInferYardReleaseUnavailable()) && !release;

  return { platform, release, unavailable };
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
  const handleDownloadClick = useFallbackDownloadClick();
  const { href, title, srSuffix } = resolveInferYardDownloadTarget(release, platform, locale);
  const fallbackUrl = platform && release ? release.assets[platform]?.fallbackUrl : undefined;

  return (
    <a
      href={href}
      data-fallback-url={fallbackUrl}
      title={title}
      className={className}
      onClick={(event) => handleDownloadClick(event, href, fallbackUrl)}
    >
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
  const handleDownloadClick = useFallbackDownloadClick();
  const { href, title, srSuffix } = resolveInferYardDownloadTarget(release, platform, locale);
  const fallbackUrl = platform && release ? release.assets[platform]?.fallbackUrl : undefined;

  return (
    <ButtonAnchor
      href={href}
      data-fallback-url={fallbackUrl}
      title={title}
      variant={variant}
      size={size}
      locale={locale}
      className={className}
      onClick={(event) => handleDownloadClick(event, href, fallbackUrl)}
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
  unavailable?: boolean;
}

export function InferYardPlatformLinksView({
  release,
  platform,
  unavailable = false,
  locale = DEFAULT_LOCALE,
  className,
}: InferYardPlatformLinksViewProps) {
  const handleDownloadClick = useFallbackDownloadClick();
  const common = getCommonMessages(locale);
  const copy = common.inferyardDownload;
  const plainPlatformSummary = STUDIO_PLATFORMS.map((os) => STUDIO_PLATFORM_LABELS[os]).join(" · ");

  if (!release) {
    if (!unavailable) {
      return <div className={className}>{plainPlatformSummary}</div>;
    }
    return (
      <div className={className} role="group" aria-label={copy.platformsAria}>
        <span>{plainPlatformSummary}</span>
        <span aria-hidden="true" className="text-ink-3">
          {" · "}
        </span>
        <a
          href={INFERYARD_DOWNLOAD_URL}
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
                data-fallback-url={asset.fallbackUrl}
                title={copy.platformLinkTitle(label, release.version, asset.assetName)}
                onClick={(event) => handleDownloadClick(event, asset.url, asset.fallbackUrl)}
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
  const { platform, release, unavailable } = useInferYardDownload();
  return (
    <InferYardPlatformLinksView
      release={release}
      platform={platform}
      unavailable={unavailable}
      locale={locale}
      className={className}
    />
  );
}

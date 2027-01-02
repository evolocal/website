import type { Metadata } from "next";

import { DEFAULT_LOCALE, ogLocale, type Locale } from "@/lib/i18n/config";
import { getAboutMessages } from "@/lib/i18n/messages/about";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { getCommunityMessages } from "@/lib/i18n/messages/community";
import { getCommunityFeedbackMessages } from "@/lib/i18n/messages/community-feedback";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { getLandingMessages } from "@/lib/i18n/messages/landing";
import { buildLocaleAlternates, localizePath } from "@/lib/i18n/routing";
import { getSiteMeta, shareCardImages, SITE_URL } from "@/lib/site";
import type { ScoredTrackSlug } from "@/modules/community/benchmark-tracks";

interface StandardPageMetadataInput {
  path: string;
  title: string;
  description: string;
  locale: Locale;
  absoluteAlternates?: boolean;
  rssPath?: string;
}

function buildStandardPageMetadata(input: StandardPageMetadataInput): Metadata {
  const site = getSiteMeta(input.locale);
  const localizedPath = localizePath(input.path, input.locale);
  const baseAlternates = buildLocaleAlternates(
    input.path,
    input.locale,
    input.absoluteAlternates ? SITE_URL : undefined,
  );
  const alternates = input.rssPath
    ? {
        ...baseAlternates,
        types: {
          "application/rss+xml": `${SITE_URL}${localizePath(input.rssPath, input.locale)}`,
        },
      }
    : baseAlternates;

  return {
    metadataBase: new URL(SITE_URL),
    title: input.title,
    description: input.description,
    alternates,
    openGraph: {
      images: shareCardImages(),
      type: "website",
      locale: ogLocale(input.locale),
      siteName: site.name,
      url: `${SITE_URL}${localizedPath}`,
      title: `${input.title} · ${site.name}`,
      description: input.description,
    },
  };
}

function buildTrackMeta(track: ScoredTrackSlug, locale: Locale): Metadata {
  const copy = getBenchmarksHubMessages(locale).tracks[track];
  return buildStandardPageMetadata({
    path: `/benchmarks/${track}`,
    title: copy.title,
    description: copy.tagline,
    locale,
    absoluteAlternates: true,
  });
}

const SITE_PAGE_METADATA_BUILDERS = {
  home: (locale: Locale): Metadata => {
    const site = getSiteMeta(locale);
    const t = getLandingMessages(locale);
    const pageTitle = `${site.name} · ${t.metaTitle}`;
    const localizedPath = localizePath("/", locale);
    return {
      metadataBase: new URL(SITE_URL),
      title: { absolute: pageTitle },
      description: site.description,
      alternates: buildLocaleAlternates("/", locale),
      openGraph: {
        images: shareCardImages(),
        type: "website",
        locale: ogLocale(locale),
        siteName: site.name,
        url: `${SITE_URL}${localizedPath}`,
        title: pageTitle,
        description: site.description,
      },
    };
  },
  about: (locale: Locale): Metadata => {
    const t = getAboutMessages(locale);
    return buildStandardPageMetadata({
      path: "/about",
      title: t.metaTitle,
      description: t.metaDescription,
      locale,
    });
  },
  benchmarks: (locale: Locale): Metadata => {
    const t = getBenchmarksMessages(locale).page;
    return buildStandardPageMetadata({
      path: "/benchmarks",
      title: t.metaTitle,
      description: t.metaDescription,
      locale,
      absoluteAlternates: true,
    });
  },
  "benchmarks-core": (locale: Locale): Metadata => buildTrackMeta("core", locale),
  "benchmarks-vision": (locale: Locale): Metadata => buildTrackMeta("vision", locale),
  "benchmarks-os-ops": (locale: Locale): Metadata => buildTrackMeta("os-ops", locale),
  "benchmarks-agent": (locale: Locale): Metadata => buildTrackMeta("agent", locale),
  "benchmarks-pelican": (locale: Locale): Metadata => {
    const t = getBenchmarksMessages(locale).pelicanPage;
    return buildStandardPageMetadata({
      path: "/benchmarks/pelican",
      title: t.metaTitle,
      description: t.metaDescription,
      locale,
      absoluteAlternates: true,
    });
  },
  "benchmarks-hardware": (locale: Locale): Metadata => {
    const t = getBenchmarksHubMessages(locale).hardwarePage;
    return buildStandardPageMetadata({
      path: "/benchmarks/hardware",
      title: t.metaTitle,
      description: t.metaDescription,
      locale,
      absoluteAlternates: true,
    });
  },
  "benchmarks-models": (locale: Locale): Metadata => {
    const t = getBenchmarksHubMessages(locale).modelPage;
    return buildStandardPageMetadata({
      path: "/benchmarks/models",
      title: t.metaTitle,
      description: t.metaDescription,
      locale,
      absoluteAlternates: true,
    });
  },
  "benchmarks-compare": (locale: Locale): Metadata => {
    const t = getBenchmarksHubMessages(locale).compare;
    return buildStandardPageMetadata({
      path: "/benchmarks/compare",
      title: t.metaTitle,
      description: t.metaDescription,
      locale,
      absoluteAlternates: true,
    });
  },
  "benchmarks-submissions": (locale: Locale): Metadata => {
    const t = getBenchmarksHubMessages(locale).submissionsPage;
    return buildStandardPageMetadata({
      path: "/benchmarks/submissions",
      title: t.metaTitle,
      description: t.metaDescription,
      locale,
      absoluteAlternates: true,
    });
  },
  blog: (locale: Locale): Metadata => {
    const site = getSiteMeta(locale);
    const t = getContentMessages(locale).blog;
    return buildStandardPageMetadata({
      path: "/blog",
      title: t.metaTitle,
      description: t.metaDescription(site.name),
      locale,
      rssPath: "/blog/feed.xml",
    });
  },
  directory: (locale: Locale): Metadata => {
    const t = getContentMessages(locale).directory;
    return buildStandardPageMetadata({
      path: "/directory",
      title: t.metaTitle,
      description: t.metaDescription,
      locale,
    });
  },
  feed: (locale: Locale): Metadata => {
    const site = getSiteMeta(locale);
    const t = getContentMessages(locale).feed;
    return buildStandardPageMetadata({
      path: "/feed",
      title: t.metaTitle,
      description: t.metaDescription(site.name),
      locale,
      rssPath: "/feed.xml",
    });
  },
  feedback: (locale: Locale): Metadata => {
    const t = getCommunityFeedbackMessages(locale).page;
    return buildStandardPageMetadata({
      path: "/feedback",
      title: t.metaTitle,
      description: t.metaDescription,
      locale,
    });
  },
  me: (locale: Locale): Metadata => {
    const t = getCommunityMessages(locale).mePage;
    return {
      title: t.metaTitle,
      description: t.metaDescription,
      robots: { index: false, follow: false },
    };
  },
  search: (locale: Locale): Metadata => ({
    metadataBase: new URL(SITE_URL),
    title: getContentMessages(locale).search.metaTitle,
    robots: { index: false, follow: true },
  }),
  u: (locale: Locale): Metadata => {
    const t = getCommunityMessages(locale).userSpacePage;
    return buildStandardPageMetadata({
      path: "/u",
      title: t.metaTitle,
      description: t.metaDescription,
      locale,
    });
  },
} satisfies Record<string, (locale: Locale) => Metadata>;

export function createSitePageMetadata(
  page: keyof typeof SITE_PAGE_METADATA_BUILDERS,
  locale: Locale = DEFAULT_LOCALE,
): Metadata {
  return SITE_PAGE_METADATA_BUILDERS[page](locale);
}

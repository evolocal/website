import type { Metadata } from "next";

import { DEFAULT_LOCALE, type Locale } from "./config";

const NON_LOCALIZED_PREFIXES = [
  "/admin",
  "/api",
  "/auth/callback",
  "/sitemap.xml",
  "/robots.txt",
  "/.well-known",
  "/llms.txt",
  "/llms-full.txt",
  "/openapi.json",
  "/mcp",
];

function splitHref(href: string): { pathname: string; search: string; hash: string } {
  const hashIndex = href.indexOf("#");
  const hash = hashIndex >= 0 ? href.slice(hashIndex) : "";
  const beforeHash = hashIndex >= 0 ? href.slice(0, hashIndex) : href;

  const queryIndex = beforeHash.indexOf("?");
  const search = queryIndex >= 0 ? beforeHash.slice(queryIndex) : "";
  const pathname = queryIndex >= 0 ? beforeHash.slice(0, queryIndex) : beforeHash;

  return { pathname, search, hash };
}

function isNonLocalizedPath(pathname: string): boolean {
  return NON_LOCALIZED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function localePrefix(locale: Locale): "" | "/zh" {
  return locale === "zh" ? "/zh" : "";
}

export function detectLocaleFromPathname(pathname: string | null | undefined): Locale {
  if (!pathname) return DEFAULT_LOCALE;
  if (pathname === "/zh" || pathname.startsWith("/zh/")) return "zh";
  return "en";
}

export function stripLocalePrefix(pathname: string): { locale: Locale; pathname: string } {
  if (pathname === "/zh") {
    return { locale: "zh", pathname: "/" };
  }
  if (pathname.startsWith("/zh/")) {
    return { locale: "zh", pathname: pathname.slice(3) || "/" };
  }
  return { locale: "en", pathname: pathname || "/" };
}

export function localizePath(href: string, locale: Locale): string {
  if (
    !href ||
    href.startsWith("#") ||
    href.startsWith("http://") ||
    href.startsWith("https://") ||
    href.startsWith("mailto:")
  ) {
    return href;
  }

  const { pathname, search, hash } = splitHref(href);
  if (!pathname.startsWith("/")) {
    return href;
  }

  const stripped = stripLocalePrefix(pathname).pathname;
  if (isNonLocalizedPath(stripped)) {
    return `${stripped}${search}${hash}`;
  }

  if (locale === "en") {
    return `${stripped}${search}${hash}`;
  }

  const zhPath = stripped === "/" ? "/zh" : `/zh${stripped}`;
  return `${zhPath}${search}${hash}`;
}

export function switchLocalePath(
  currentPathname: string,
  targetLocale: Locale,
  search = "",
  hash = "",
): string {
  const normalizedSearch = search && !search.startsWith("?") ? `?${search}` : search;
  const normalizedHash = hash && !hash.startsWith("#") ? `#${hash}` : hash;
  return localizePath(`${currentPathname}${normalizedSearch}${normalizedHash}`, targetLocale);
}

export function buildLocaleAlternates(
  pathname: string,
  locale: Locale,
  siteUrl?: string,
): NonNullable<Metadata["alternates"]> {
  const basePath = stripLocalePrefix(pathname).pathname;
  const enPath = localizePath(basePath, "en");
  const zhPath = localizePath(basePath, "zh");
  const prefix = siteUrl ? siteUrl.replace(/\/+$/, "") : "";

  const enUrl = `${prefix}${enPath}`;
  const zhUrl = `${prefix}${zhPath}`;

  return {
    canonical: locale === "zh" ? zhUrl : enUrl,
    languages: {
      en: enUrl,
      "zh-CN": zhUrl,
      "x-default": enUrl,
    },
  };
}

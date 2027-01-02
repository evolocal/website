import { isLocale, type Locale } from "./config";
import { isNonLocalizedPath, stripLocalePrefix } from "./routing";

export const LOCALE_PREFERENCE_KEY = "evolocal.locale";

const NON_HTML_ASSET_RE = /\.(?:xml|json|txt|md)$/i;

export function readLocalePreference(): Locale | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = window.localStorage.getItem(LOCALE_PREFERENCE_KEY);
    return stored && isLocale(stored) ? stored : null;
  } catch {
    return null;
  }
}

export function writeLocalePreference(locale: Locale): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCALE_PREFERENCE_KEY, locale);
  } catch {
  }
}

function parseExplicitLangOverride(normalizedSearch: string): {
  locale: Locale | null;
  cleanedSearch: string;
} {
  if (!normalizedSearch) return { locale: null, cleanedSearch: "" };
  const params = new URLSearchParams(normalizedSearch.slice(1));
  const raw = params.get("lang")?.trim().toLowerCase() ?? "";
  let locale: Locale | null = null;
  if (raw === "en") locale = "en";
  else if (raw === "zh" || raw === "zh-cn") locale = "zh";
  if (!locale) return { locale: null, cleanedSearch: normalizedSearch };
  params.delete("lang");
  const rest = params.toString();
  return { locale, cleanedSearch: rest ? `?${rest}` : "" };
}

function isRedirectablePublicPath(pathname: string): boolean {
  if (!pathname.startsWith("/") || pathname.startsWith("//") || pathname.startsWith("/\\")) {
    return false;
  }
  const stripped = stripLocalePrefix(pathname).pathname;
  if (isNonLocalizedPath(stripped) || NON_HTML_ASSET_RE.test(stripped)) {
    return false;
  }
  return true;
}

export function resolveRememberedLocaleRedirect(
  pathname: string,
  search: string,
  hash: string,
  preference: string | null,
): string | null {
  if (!isRedirectablePublicPath(pathname)) return null;
  const normalizedSearch = search && !search.startsWith("?") ? `?${search}` : search;
  const normalizedHash = hash && !hash.startsWith("#") ? `#${hash}` : hash;
  const { locale: currentLocale, pathname: basePath } = stripLocalePrefix(pathname);
  const { locale: explicitLang, cleanedSearch } = parseExplicitLangOverride(normalizedSearch);

  if (explicitLang === "en") {
    if (currentLocale === "zh") {
      return `${basePath}${cleanedSearch}${normalizedHash}`;
    }
    return null;
  }

  if (explicitLang === "zh") {
    if (currentLocale === "en") {
      const zhPath = basePath === "/" ? "/zh" : `/zh${basePath}`;
      return `${zhPath}${cleanedSearch}${normalizedHash}`;
    }
    return null;
  }

  if (preference !== "zh" || currentLocale === "zh") return null;
  const zhPath = basePath === "/" ? "/zh" : `/zh${basePath}`;
  return `${zhPath}${normalizedSearch}${normalizedHash}`;
}

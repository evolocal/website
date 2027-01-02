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

function parseExplicitLangOverride(normalizedSearch: string): Locale | null {
  if (!normalizedSearch) return null;
  const params = new URLSearchParams(normalizedSearch.slice(1));
  let raw = "";
  for (const [key, value] of params.entries()) {
    if (key.toLowerCase() === "lang") {
      raw = value.trim().toLowerCase();
      break;
    }
  }
  if (raw === "en") return "en";
  if (raw === "zh" || raw === "zh-cn") return "zh";
  return null;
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
  const explicitLang = parseExplicitLangOverride(normalizedSearch);

  if (explicitLang === "en") {
    if (currentLocale === "zh") {
      return `${basePath}${normalizedSearch}${normalizedHash}`;
    }
    return null;
  }

  if (explicitLang === "zh") {
    if (currentLocale === "en") {
      const zhPath = basePath === "/" ? "/zh" : `/zh${basePath}`;
      return `${zhPath}${normalizedSearch}${normalizedHash}`;
    }
    return null;
  }

  if (preference !== "zh" || currentLocale === "zh") return null;
  const zhPath = basePath === "/" ? "/zh" : `/zh${basePath}`;
  return `${zhPath}${normalizedSearch}${normalizedHash}`;
}

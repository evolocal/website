import { isLocale, type Locale } from "./config";

export const LOCALE_PREFERENCE_KEY = "evolocal.locale";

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

export function resolveRememberedLocaleRedirect(
  pathname: string,
  search: string,
  hash: string,
  preference: string | null,
): string | null {
  if (preference !== "zh" || pathname !== "/") return null;
  const normalizedSearch = search && !search.startsWith("?") ? "?" + search : search;
  const normalizedHash = hash && !hash.startsWith("#") ? "#" + hash : hash;
  return "/zh" + normalizedSearch + normalizedHash;
}

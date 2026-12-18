import { isLocale, type Locale } from "./config";

// 静态导出（Cloudflare Workers Static Assets）没有服务端中间件，语言记忆只能落在浏览器存储里。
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
    // 隐私模式或存储被禁用时静默降级为不记忆。
  }
}

/**
 * 只在站点入口 "/" 应用记忆：带语言前缀的 URL 与深链一律尊重链接本身的语言，
 * 避免把别人分享的英文链接强制改成中文，也让搜索引擎抓到的 "/" 始终是英文版。
 */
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

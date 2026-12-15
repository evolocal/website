export const LOCALES = ["en", "zh"] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

export function isLocale(value: string): value is Locale {
  return value === "en" || value === "zh";
}

export function htmlLang(locale: Locale): "en" | "zh-CN" {
  return locale === "zh" ? "zh-CN" : "en";
}

export function ogLocale(locale: Locale): "en_US" | "zh_CN" {
  return locale === "zh" ? "zh_CN" : "en_US";
}

export function rssLanguage(locale: Locale): "en-us" | "zh-cn" {
  return locale === "zh" ? "zh-cn" : "en-us";
}

export function intlLocale(locale: Locale): "en-US" | "zh-CN" {
  return locale === "zh" ? "zh-CN" : "en-US";
}

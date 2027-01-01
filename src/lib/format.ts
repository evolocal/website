import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";

const TZ_ZH = "Asia/Shanghai";
const TZ_EN = "UTC";

const shortDateByLocale: Record<Locale, Intl.DateTimeFormat> = {
  en: new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: TZ_EN }),
  zh: new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", timeZone: TZ_ZH }),
};

const fullDateByLocale: Record<Locale, Intl.DateTimeFormat> = {
  en: new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: TZ_EN }),
  zh: new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long", day: "numeric", timeZone: TZ_ZH }),
};

const fullDateTimeByLocale: Record<Locale, Intl.DateTimeFormat> = {
  en: new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: TZ_EN,
  }),
  zh: new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: TZ_ZH,
  }),
};

function isValidDate(date: Date): boolean {
  return date instanceof Date && !Number.isNaN(date.getTime());
}

export function formatShortDate(date: Date, locale: Locale = DEFAULT_LOCALE): string {
  if (!isValidDate(date)) return "";
  const formatted = shortDateByLocale[locale].format(date);
  return locale === "zh" ? formatted.replace("/", "-") : formatted;
}

export function formatFullDate(date: Date, locale: Locale = DEFAULT_LOCALE): string {
  if (!isValidDate(date)) return "";
  return fullDateByLocale[locale].format(date);
}

export function formatDateTime(date: Date, locale: Locale = DEFAULT_LOCALE): string {
  if (!isValidDate(date)) return "";
  return fullDateTimeByLocale[locale].format(date);
}

export function formatIsoDate(date: Date): string {
  if (!isValidDate(date)) return "";
  return date.toISOString().slice(0, 10);
}

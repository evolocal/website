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

export function formatRelativeTime(
  date: Date,
  now: Date = new Date(),
  locale: Locale = DEFAULT_LOCALE,
): string {
  if (!isValidDate(date)) return "";
  if (!isValidDate(now)) return formatFullDate(date, locale);
  const diffMs = now.getTime() - date.getTime();
  const minutes = Math.round(diffMs / 60_000);
  if (minutes < 1) return locale === "zh" ? "刚刚" : "just now";
  if (minutes < 60) return locale === "zh" ? `${minutes} 分钟前` : `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return locale === "zh" ? `${hours} 小时前` : `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return locale === "zh" ? `${days} 天前` : `${days}d ago`;
  return formatFullDate(date, locale);
}

export function formatIsoDate(date: Date): string {
  if (!isValidDate(date)) return "";
  return date.toISOString().slice(0, 10);
}

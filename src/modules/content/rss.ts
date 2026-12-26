import { DEFAULT_LOCALE, rssLanguage, type Locale } from "@/lib/i18n/config";
import { localizePath } from "@/lib/i18n/routing";
import { getSiteMeta } from "@/lib/site";
import { localizeSourceName } from "@/modules/content/contracts";

export const RSS_LIMIT = 40;

export interface RssFeedItem {
  url: string;
  title: string;
  titleZh: string | null;
  excerpt: string;
  summaryZh: string | null;
  publishedAt: Date | string | null;
  sourceName: string;
}

// XML 1.0 forbids C0 control characters except TAB/LF/CR and non-characters U+FFFE/U+FFFF.
const XML_ILLEGAL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

export function escapeXml(value: string): string {
  return value
    .replace(XML_ILLEGAL_CHARS_RE, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function toDate(value: Date | string | null): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function renderRssXml(
  items: readonly RssFeedItem[],
  siteUrl: string,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const site = getSiteMeta(locale);
  const recent = items.slice(0, RSS_LIMIT);
  const latest = recent.reduce<Date | null>((newest, item) => {
    const date = toDate(item.publishedAt);
    return date && (!newest || date > newest) ? date : newest;
  }, null);

  const rendered = recent.map((item) => {
    const title = locale === "zh" ? item.titleZh ?? item.title : item.title;
    const description = locale === "zh" ? item.summaryZh ?? item.excerpt : item.excerpt || item.summaryZh || "";
    const pubDate = toDate(item.publishedAt);
    const sourceName = localizeSourceName(item.sourceName, locale);
    return [
      "    <item>",
      `      <title>${escapeXml(title)}</title>`,
      `      <link>${escapeXml(item.url)}</link>`,
      `      <guid isPermaLink="false">${escapeXml(item.url)}</guid>`,
      ...(pubDate ? [`      <pubDate>${pubDate.toUTCString()}</pubDate>`] : []),
      `      <category>${escapeXml(sourceName)}</category>`,
      `      <description>${escapeXml(description)}</description>`,
      "    </item>",
    ].join("\n");
  });

  const baseUrl = siteUrl.replace(/\/+$/, "");
  const channelLink = locale === "zh" ? `${baseUrl}${localizePath("/", "zh")}` : baseUrl;
  const selfUrl = `${baseUrl}${localizePath("/feed.xml", locale)}`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${escapeXml(`${site.name} · ${site.title}`)}</title>
    <link>${escapeXml(channelLink)}</link>
    <description>${escapeXml(site.description)}</description>
    <language>${rssLanguage(locale)}</language>
    <lastBuildDate>${(latest ?? new Date()).toUTCString()}</lastBuildDate>
    <atom:link href="${escapeXml(selfUrl)}" rel="self" type="application/rss+xml"/>
${rendered.join("\n")}
  </channel>
</rss>
`;
}

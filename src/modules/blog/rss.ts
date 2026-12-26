import { DEFAULT_LOCALE, rssLanguage, type Locale } from "@/lib/i18n/config";
import { localizePath } from "@/lib/i18n/routing";
import { getSiteMeta } from "@/lib/site";
import { escapeXml } from "@/modules/content/rss";

export const BLOG_RSS_LIMIT = 40;

export interface BlogRssEntry {
  slug: string;
  title: string;
  summary: string;
  author: string;
  tags: readonly string[];
  publishedAt: Date | string;
}

function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function renderBlogRssXml(
  posts: readonly BlogRssEntry[],
  siteUrl: string,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const site = getSiteMeta(locale);
  const baseUrl = siteUrl.replace(/\/+$/, "");
  const recent = posts.slice(0, BLOG_RSS_LIMIT);
  const latest = recent.reduce<Date | null>((newest, post) => {
    const date = toDate(post.publishedAt);
    return date && (!newest || date > newest) ? date : newest;
  }, null);

  const items = recent.map((post) => {
    const url = `${baseUrl}${localizePath(`/blog/${post.slug}`, locale)}`;
    const pubDate = toDate(post.publishedAt);
    const categories = post.tags.map((tag) => `      <category>${escapeXml(tag)}</category>`);
    return [
      "    <item>",
      `      <title>${escapeXml(post.title)}</title>`,
      `      <link>${escapeXml(url)}</link>`,
      `      <guid isPermaLink="true">${escapeXml(url)}</guid>`,
      ...(pubDate ? [`      <pubDate>${pubDate.toUTCString()}</pubDate>`] : []),
      `      <dc:creator>${escapeXml(post.author)}</dc:creator>`,
      ...categories,
      `      <description>${escapeXml(post.summary)}</description>`,
      "    </item>",
    ].join("\n");
  });

  const channelTitle = locale === "zh" ? `${site.name} · 博客` : `${site.name} · Blog`;
  const channelDescription =
    locale === "zh"
      ? `${site.name} 独家原创博客：本地 AI 硬件、量化、推理引擎与实战拆解。`
      : `Original technical writing from ${site.name} on local AI hardware, quantization, inference engines, and runtime tuning.`;
  const blogUrl = `${baseUrl}${localizePath("/blog", locale)}`;
  const selfUrl = `${baseUrl}${localizePath("/blog/feed.xml", locale)}`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>${escapeXml(channelTitle)}</title>
    <link>${escapeXml(blogUrl)}</link>
    <description>${escapeXml(channelDescription)}</description>
    <language>${rssLanguage(locale)}</language>
    <lastBuildDate>${(latest ?? new Date()).toUTCString()}</lastBuildDate>
    <atom:link href="${escapeXml(selfUrl)}" rel="self" type="application/rss+xml"/>
${items.join("\n")}
  </channel>
</rss>
`;
}

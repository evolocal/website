import { fetchText } from "../http";
import { elementText, findChild, findChildren, parseXml, type XmlElement } from "../xml";

export interface ParsedFeedEntry {
  externalId: string;
  title: string;
  url: string;
  publishedAt: Date | null;
  content: string;
  author: string | null;
}

function childText(parent: XmlElement, localName: string): string {
  let fallback = "";
  for (const child of parent.children) {
    if (child.name !== localName) continue;
    const text = elementText(child);
    if (!text.trim()) continue;
    if (child.rawName === localName) return text;
    if (!fallback) fallback = text;
  }
  return fallback;
}

function pickAtomLink(links: readonly XmlElement[]): string {
  const ordered = [
    ...links.filter((link) => link.rawName === "link"),
    ...links.filter((link) => link.rawName !== "link"),
  ];
  for (const link of ordered) {
    const href = link.attrs.href ?? "";
    const rel = link.attrs.rel ?? "";
    if (href && (rel === "alternate" || rel === "")) return href;
    if (!href && !rel && link.text.trim()) return link.text.trim();
  }
  return "";
}

function extractAuthor(parent: XmlElement, localName: string): string | null {
  let fallback: string | null = null;
  for (const el of findChildren(parent, localName)) {
    const nameEl = findChild(el, "name");
    const value = (nameEl ? elementText(nameEl) : el.text).trim();
    if (!value) continue;
    if (el.rawName === localName) return value;
    if (!fallback) fallback = value;
  }
  return fallback;
}

function mapRssItems(items: readonly XmlElement[]): ParsedFeedEntry[] {
  return items.map((item): ParsedFeedEntry => {
    const content = childText(item, "encoded") || childText(item, "description") || childText(item, "summary");
    return {
      externalId: childText(item, "guid") || childText(item, "link") || childText(item, "title"),
      title: childText(item, "title").trim(),
      url: childText(item, "link").trim(),
      publishedAt: parseDate(childText(item, "pubDate")) ?? parseDate(childText(item, "date")),
      content,
      author: extractAuthor(item, "creator") ?? extractAuthor(item, "author"),
    };
  });
}

export function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value.trim());
  return Number.isNaN(date.getTime()) ? null : date;
}

export function parseFeed(xml: string): { title: string; entries: ParsedFeedEntry[] } | null {
  const root = parseXml(xml);
  if (!root) return null;

  if (root.name === "rss") {
    const channel = findChild(root, "channel");
    if (!channel) return null;
    return {
      title: childText(channel, "title").trim(),
      entries: mapRssItems(findChildren(channel, "item")),
    };
  }

  if (root.name === "feed") {
    const entries = findChildren(root, "entry").map((entry): ParsedFeedEntry => {
      const content = childText(entry, "content") || childText(entry, "summary");
      return {
        externalId: childText(entry, "id"),
        title: childText(entry, "title").trim(),
        url: pickAtomLink(findChildren(entry, "link")),
        publishedAt: parseDate(childText(entry, "published")) ?? parseDate(childText(entry, "updated")),
        content,
        author: extractAuthor(entry, "author"),
      };
    });
    return { title: childText(root, "title").trim(), entries };
  }

  if (root.name === "RDF") {
    const channel = findChild(root, "channel");
    if (!channel) return null;
    const items = findChildren(root, "item");
    return {
      title: childText(channel, "title").trim(),
      entries: mapRssItems(items.length > 0 ? items : findChildren(channel, "item")),
    };
  }

  return null;
}

export function discoverFeedUrl(html: string, pageUrl: string): string | null {
  const pattern = /<link\b[^>]*>/gi;
  for (const match of html.matchAll(pattern)) {
    const tag = match[0];
    if (!/type\s*=\s*["']application\/(?:rss|atom)\+xml["']/i.test(tag)) continue;
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (!href) continue;
    try {
      return new URL(href, pageUrl).toString();
    } catch {
      return null;
    }
  }
  return null;
}

export async function fetchFeed(
  url: string,
  options: { timeoutMs?: number; headers?: Record<string, string> } = {},
): Promise<{ title: string; entries: ParsedFeedEntry[] }> {
  const xml = await fetchText(url, options);
  const feed = parseFeed(xml);
  if (!feed) {
    const discovered = discoverFeedUrl(xml, url);
    if (!discovered || discovered === url) {
      throw new Error("地址返回的内容不是 RSS 或 Atom 订阅源");
    }
    const nested = parseFeed(await fetchText(discovered, options));
    if (!nested) throw new Error(`从页面里找到的订阅地址 ${discovered} 无法解析`);
    return nested;
  }
  return feed;
}

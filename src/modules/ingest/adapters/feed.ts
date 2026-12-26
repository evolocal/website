import { extractHtmlTagAttrs } from "../html";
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

const IANA_ALTERNATE_REL = "http://www.iana.org/assignments/relation/alternate";
const IANA_ALTERNATE_REL_HTTPS = "https://www.iana.org/assignments/relation/alternate";

function resolveBase(attrBase: string | undefined, parentBase: string | undefined): string | undefined {
  const trimmed = attrBase?.trim();
  if (!trimmed) return parentBase;
  if (!parentBase) return trimmed;
  try {
    return new URL(trimmed, parentBase).toString();
  } catch {
    return trimmed;
  }
}

function resolveUrl(href: string, base?: string): string {
  const trimmed = href.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed) || !base) return trimmed;
  try {
    return new URL(trimmed, base).toString();
  } catch {
    return trimmed;
  }
}

function atomNamespacePrefix(root: XmlElement): string | null {
  const colon = root.rawName.indexOf(":");
  return colon === -1 ? null : root.rawName.slice(0, colon);
}

function isAtomTag(el: XmlElement, localName: string, atomPrefix: string | null): boolean {
  if (el.name !== localName) return false;
  if (atomPrefix) {
    return el.rawName === `${atomPrefix}:${localName}` || el.rawName === localName;
  }
  return el.rawName === localName || el.rawName === `atom:${localName}`;
}

function atomChildText(parent: XmlElement, localName: string, atomPrefix: string | null): string {
  const preferredName = atomPrefix ? `${atomPrefix}:${localName}` : localName;
  let fallback = "";
  for (const child of parent.children) {
    if (!isAtomTag(child, localName, atomPrefix)) continue;
    const text = elementText(child);
    if (!text.trim()) continue;
    if (child.rawName === preferredName) return text;
    if (!fallback) fallback = text;
  }
  return fallback;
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

function pickAtomLink(
  children: readonly XmlElement[],
  entryBase: string | undefined,
  atomPrefix: string | null,
): string {
  const preferredName = atomPrefix ? `${atomPrefix}:link` : "link";
  const atomLinks = children.filter((child) => isAtomTag(child, "link", atomPrefix));
  const ordered = [
    ...atomLinks.filter((link) => link.rawName === preferredName),
    ...atomLinks.filter((link) => link.rawName !== preferredName),
  ];
  for (const link of ordered) {
    const href = (link.attrs.href ?? "").trim();
    const rel = (link.attrs.rel ?? "").trim().toLowerCase();
    const isAlternate =
      rel === "" || rel === "alternate" || rel === IANA_ALTERNATE_REL || rel === IANA_ALTERNATE_REL_HTTPS;
    const linkBase = resolveBase(link.attrs.base, entryBase);
    if (href && isAlternate) return resolveUrl(href, linkBase);
    if (!href && !rel && link.text.trim()) return resolveUrl(link.text.trim(), linkBase);
  }
  return "";
}

function extractAuthor(parent: XmlElement, localName: string, atomPrefix?: string | null): string | null {
  const candidates =
    atomPrefix !== undefined
      ? parent.children.filter((child) => isAtomTag(child, localName, atomPrefix))
      : findChildren(parent, localName);
  const preferredName = atomPrefix ? `${atomPrefix}:${localName}` : localName;
  let fallback: string | null = null;
  for (const el of candidates) {
    const nameEl = findChild(el, "name");
    const value = (nameEl ? elementText(nameEl) : el.text).trim();
    if (!value) continue;
    if (el.rawName === preferredName) return value;
    if (!fallback) fallback = value;
  }
  return fallback;
}

function mapRssItems(items: readonly XmlElement[], baseUrl?: string): ParsedFeedEntry[] {
  return items.map((item): ParsedFeedEntry => {
    const itemBase = resolveBase(item.attrs.base, baseUrl);
    const content = childText(item, "encoded") || childText(item, "description") || childText(item, "summary");
    const url = resolveUrl(childText(item, "link"), itemBase);
    return {
      externalId: childText(item, "guid") || url || childText(item, "title"),
      title: childText(item, "title").trim(),
      url,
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

export function parseFeed(xml: string, baseUrl?: string): { title: string; entries: ParsedFeedEntry[] } | null {
  const root = parseXml(xml);
  if (!root) return null;

  const rootBase = resolveBase(root.attrs.base, baseUrl);

  if (root.name === "rss") {
    const channel = findChild(root, "channel");
    if (!channel) return null;
    const channelBase = resolveBase(channel.attrs.base, rootBase);
    return {
      title: childText(channel, "title").trim(),
      entries: mapRssItems(findChildren(channel, "item"), channelBase),
    };
  }

  if (root.name === "feed") {
    const atomPrefix = atomNamespacePrefix(root);
    const entries = root.children
      .filter((child) => isAtomTag(child, "entry", atomPrefix))
      .map((entry): ParsedFeedEntry => {
        const entryBase = resolveBase(entry.attrs.base, rootBase);
        const content = atomChildText(entry, "content", atomPrefix) || atomChildText(entry, "summary", atomPrefix);
        return {
          externalId: atomChildText(entry, "id", atomPrefix),
          title: atomChildText(entry, "title", atomPrefix).trim(),
          url: pickAtomLink(entry.children, entryBase, atomPrefix),
          publishedAt:
            parseDate(atomChildText(entry, "published", atomPrefix)) ??
            parseDate(atomChildText(entry, "updated", atomPrefix)),
          content,
          author: extractAuthor(entry, "author", atomPrefix),
        };
      });
    return { title: atomChildText(root, "title", atomPrefix).trim(), entries };
  }

  if (root.name === "RDF") {
    const channel = findChild(root, "channel");
    if (!channel) return null;
    const channelBase = resolveBase(channel.attrs.base, rootBase);
    const items = findChildren(root, "item");
    return {
      title: childText(channel, "title").trim(),
      entries: mapRssItems(items.length > 0 ? items : findChildren(channel, "item"), channelBase),
    };
  }

  return null;
}

export function discoverFeedUrl(html: string, pageUrl: string): string | null {
  for (const attrs of extractHtmlTagAttrs(html, "link")) {
    const rawType = attrs.type ?? "";
    const mediaType = rawType.split(";")[0]?.trim().toLowerCase() ?? "";
    if (mediaType !== "application/rss+xml" && mediaType !== "application/atom+xml") continue;
    const href = attrs.href?.trim();
    if (!href) continue;
    try {
      const resolved = new URL(href, pageUrl);
      if (resolved.protocol !== "http:" && resolved.protocol !== "https:") continue;
      return resolved.toString();
    } catch {
      continue;
    }
  }
  return null;
}

export async function fetchFeed(
  url: string,
  options: { timeoutMs?: number; headers?: Record<string, string> } = {},
): Promise<{ title: string; entries: ParsedFeedEntry[] }> {
  const xml = await fetchText(url, options);
  const feed = parseFeed(xml, url);
  if (!feed) {
    const discovered = discoverFeedUrl(xml, url);
    if (!discovered || discovered === url) {
      throw new Error("地址返回的内容不是 RSS 或 Atom 订阅源");
    }
    const nested = parseFeed(await fetchText(discovered, options), discovered);
    if (!nested) throw new Error(`从页面里找到的订阅地址 ${discovered} 无法解析`);
    return nested;
  }
  return feed;
}

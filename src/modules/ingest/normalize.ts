import { createHash } from "node:crypto";

import { htmlToText } from "./html";

const TRACKING_PARAMS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "ref",
  "ref_src",
  "fref",
  "fef",
  "spm",
  "share_source",
  "share_medium",
  "si",
  "tfns",
  "subaction",
  "_hsenc",
  "_hsmi",
  "mkt_tok",
  "igshid",
]);

const ALWAYS_HTTPS = new Set([
  "github.com",
  "arxiv.org",
  "huggingface.co",
  "news.ycombinator.com",
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "medium.com",
  "reddit.com",
  "www.reddit.com",
  "openai.com",
  "simonwillison.net",
]);

const isTrackingParam = (name: string) => {
  const lower = name.toLowerCase();
  return lower.startsWith("utm_") || TRACKING_PARAMS.has(lower);
};

export function canonicalizeUrl(input: string): string {
  const trimmed = input.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return trimmed;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return trimmed;

  const host = url.hostname.toLowerCase();
  if (ALWAYS_HTTPS.has(host)) url.protocol = "https:";
  if ((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80")) {
    url.port = "";
  }
  url.username = "";
  url.password = "";
  url.hash = "";

  if (host === "youtu.be") {
    const id = url.pathname.slice(1).split("/")[0];
    if (id) return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
  }
  if (host === "youtube.com" || host === "www.youtube.com" || host === "m.youtube.com") {
    const id = url.searchParams.get("v");
    if (id) return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
  }

  if (host === "arxiv.org") {
    const match = url.pathname.match(/^\/(?:abs|pdf)\/((?:[a-z-]+\/)?\d+\.\d+)(?:v\d+)?/i);
    if (match) return `https://arxiv.org/abs/${match[1]}`;
  }

  const kept: Array<[string, string]> = [];
  url.searchParams.sort();
  for (const [name, value] of url.searchParams) {
    if (!isTrackingParam(name)) kept.push([name, value]);
  }
  url.search = kept.map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`).join("&");
  if (url.pathname.length > 1 && url.pathname.endsWith("/")) url.pathname = url.pathname.slice(0, -1);

  return url.toString().replace(/%7E/gi, "~");
}

export const sha1 = (value: string) => createHash("sha1").update(value).digest("hex");

export const dedupeKeyFor = (canonicalUrl: string) => sha1(canonicalUrl);

export function normalizeTitle(title: string): string {
  return title
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export const titleKeyFor = (title: string) => {
  const normalized = normalizeTitle(title);
  return normalized.length >= 12 ? sha1(normalized) : null;
};

export { htmlToText };

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = Math.max(0, max);
  if (end > 0) {
    const lastCode = text.charCodeAt(end - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
      end -= 1;
    }
  }
  const head = text.slice(0, end);
  const cut = Math.max(head.lastIndexOf("。"), head.lastIndexOf("！"), head.lastIndexOf("？"), head.lastIndexOf(". "));
  return `${cut >= max * 0.5 ? head.slice(0, cut + 1) : head.trimEnd()}…`;
}

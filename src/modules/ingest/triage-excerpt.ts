import { load } from "cheerio";

import { htmlToText, truncate } from "./normalize";

const SUPPLEMENT_LIMIT = 500;
const SNIPPET_TIMEOUT_MS = 8_000;
const CHALLENGE_TITLES = ["just a moment", "attention required", "access denied", "verify you are human"];

function githubHeaders(githubToken?: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    accept: "application/vnd.github+json",
    "user-agent": "EvoLocalLabBot/1.0 (+https://evolocal.ai)",
    "x-github-api-version": "2022-11-28",
  };
  if (githubToken) headers.authorization = `Bearer ${githubToken}`;
  return headers;
}

export async function fetchSupplementExcerpt(
  url: string,
  options: { githubToken?: string | null; fetchImpl?: typeof fetch } = {},
): Promise<string> {
  const fetchImpl = options.fetchImpl ?? fetch;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "";
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";

  try {
    const releaseMatch =
      parsed.hostname === "github.com"
        ? /^\/([^/]+)\/([^/]+)\/releases\/tag\/([^/]+)\/?$/.exec(parsed.pathname)
        : null;
    if (releaseMatch?.[1] && releaseMatch[2] && releaseMatch[3]) {
      const apiUrl = `https://api.github.com/repos/${releaseMatch[1]}/${releaseMatch[2]}/releases/tags/${encodeURIComponent(decodeURIComponent(releaseMatch[3]))}`;
      const res = await fetchImpl(apiUrl, {
        headers: githubHeaders(options.githubToken),
        signal: AbortSignal.timeout(SNIPPET_TIMEOUT_MS),
      });
      if (!res.ok) return "";
      const data = (await res.json()) as { body?: unknown };
      return typeof data.body === "string" ? truncate(htmlToText(data.body), SUPPLEMENT_LIMIT) : "";
    }

    const repoMatch = parsed.hostname === "github.com" ? /^\/([^/]+)\/([^/]+)\/?$/.exec(parsed.pathname) : null;
    if (repoMatch?.[1] && repoMatch[2]) {
      const apiUrl = `https://api.github.com/repos/${repoMatch[1]}/${repoMatch[2]}`;
      const res = await fetchImpl(apiUrl, {
        headers: githubHeaders(options.githubToken),
        signal: AbortSignal.timeout(SNIPPET_TIMEOUT_MS),
      });
      if (!res.ok) return "";
      const data = (await res.json()) as { description?: unknown; language?: unknown; stargazers_count?: unknown };
      const parts = [
        typeof data.description === "string" ? data.description.trim() : "",
        typeof data.language === "string" ? `Language: ${data.language}` : "",
        typeof data.stargazers_count === "number" ? `Stars: ${data.stargazers_count}` : "",
      ].filter(Boolean);
      return truncate(parts.join(" | "), SUPPLEMENT_LIMIT);
    }

    const res = await fetchImpl(url, {
      headers: {
        accept: "text/html,application/xhtml+xml;q=0.9",
        "user-agent": "EvoLocalLabBot/1.0 (+https://evolocal.ai)",
      },
      signal: AbortSignal.timeout(SNIPPET_TIMEOUT_MS),
    });
    if (!res.ok) return "";
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("text/html")) return "";

    const html = (await res.text()).slice(0, 200_000);
    const $ = load(html);
    const pageTitle = $("title").first().text().trim().toLowerCase();
    if (CHALLENGE_TITLES.some((marker) => pageTitle.includes(marker))) return "";

    const metaDesc =
      $('meta[name="description"]').attr("content")?.trim() ||
      $('meta[property="og:description"]').attr("content")?.trim() ||
      "";
    const paragraphs: string[] = [];
    $("article p, main p, p").each((_, el) => {
      if (paragraphs.length >= 2) return false;
      const text = $(el).text().replace(/\s+/g, " ").trim();
      if (text.length >= 50) paragraphs.push(text);
    });
    const combined = [metaDesc, ...paragraphs].filter(Boolean).join(" ");
    return truncate(combined, SUPPLEMENT_LIMIT);
  } catch {
    return "";
  }
}

import { createLogger, serializeError } from "@/lib/logger";

import { extractHtmlPageExcerpt } from "./html";
import { combineAbortSignal, decodeResponseText } from "./http";
import { htmlToText, truncate } from "./normalize";

const SUPPLEMENT_LIMIT = 500;
const SNIPPET_TIMEOUT_MS = 8_000;
const CHALLENGE_TITLES = ["just a moment", "attention required", "access denied", "verify you are human"];
const logger = createLogger("ingest:triage-excerpt");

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
  options: { githubToken?: string | null; fetchImpl?: typeof fetch; signal?: AbortSignal } = {},
): Promise<string> {
  if (options.signal?.aborted) return "";
  const fetchImpl = options.fetchImpl ?? fetch;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return "";
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";

  const startedAt = Date.now();
  try {
    const releaseMatch =
      parsed.hostname === "github.com"
        ? /^\/([^/]+)\/([^/]+)\/releases\/tag\/([^/]+)\/?$/.exec(parsed.pathname)
        : null;
    if (releaseMatch?.[1] && releaseMatch[2] && releaseMatch[3]) {
      const apiUrl = `https://api.github.com/repos/${releaseMatch[1]}/${releaseMatch[2]}/releases/tags/${encodeURIComponent(decodeURIComponent(releaseMatch[3]))}`;
      const res = await fetchImpl(apiUrl, {
        headers: githubHeaders(options.githubToken),
        signal: combineAbortSignal(SNIPPET_TIMEOUT_MS, options.signal),
      });
      if (options.signal?.aborted) return "";
      if (!res.ok) {
        logger.warn("triage_excerpt_fetch_failed", {
          url: apiUrl,
          source_url: url,
          status: res.status,
          elapsed_ms: Date.now() - startedAt,
        });
        return "";
      }
      const data: unknown = await res.json();
      return typeof data === "object" && data !== null && "body" in data && typeof data.body === "string"
        ? truncate(htmlToText(data.body), SUPPLEMENT_LIMIT)
        : "";
    }

    const repoMatch = parsed.hostname === "github.com" ? /^\/([^/]+)\/([^/]+)\/?$/.exec(parsed.pathname) : null;
    if (repoMatch?.[1] && repoMatch[2]) {
      const apiUrl = `https://api.github.com/repos/${repoMatch[1]}/${repoMatch[2]}`;
      const res = await fetchImpl(apiUrl, {
        headers: githubHeaders(options.githubToken),
        signal: combineAbortSignal(SNIPPET_TIMEOUT_MS, options.signal),
      });
      if (options.signal?.aborted) return "";
      if (!res.ok) {
        logger.warn("triage_excerpt_fetch_failed", {
          url: apiUrl,
          source_url: url,
          status: res.status,
          elapsed_ms: Date.now() - startedAt,
        });
        return "";
      }
      const data: unknown = await res.json();
      if (!data || typeof data !== "object") return "";
      const description = "description" in data ? data.description : undefined;
      const primaryLanguage = "language" in data ? data.language : undefined;
      const stargazersCount = "stargazers_count" in data ? data.stargazers_count : undefined;
      const parts = [
        typeof description === "string" ? description.trim() : "",
        typeof primaryLanguage === "string" ? `Language: ${primaryLanguage}` : "",
        typeof stargazersCount === "number" ? `Stars: ${stargazersCount}` : "",
      ].filter(Boolean);
      return truncate(parts.join(" | "), SUPPLEMENT_LIMIT);
    }

    const res = await fetchImpl(url, {
      headers: {
        accept: "text/html,application/xhtml+xml;q=0.9",
        "user-agent": "EvoLocalLabBot/1.0 (+https://evolocal.ai)",
      },
      signal: combineAbortSignal(SNIPPET_TIMEOUT_MS, options.signal),
    });
    if (options.signal?.aborted) return "";
    if (!res.ok) {
      logger.warn("triage_excerpt_fetch_failed", {
        url,
        status: res.status,
        elapsed_ms: Date.now() - startedAt,
      });
      return "";
    }
    const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) return "";

    const html = (await decodeResponseText(res)).slice(0, 200_000);
    const { title, metaDescription, paragraphs } = extractHtmlPageExcerpt(html, {
      maxParagraphs: 2,
      minParagraphLength: 50,
    });
    const pageTitle = title.toLowerCase();
    if (CHALLENGE_TITLES.some((marker) => pageTitle.includes(marker))) return "";

    const combined = [metaDescription, ...paragraphs].filter(Boolean).join(" ");
    return truncate(combined, SUPPLEMENT_LIMIT);
  } catch (error) {
    if (options.signal?.aborted) return "";
    logger.warn("triage_excerpt_fetch_failed", {
      url,
      elapsed_ms: Date.now() - startedAt,
      error: serializeError(error),
    });
    return "";
  }
}

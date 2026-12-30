import type { Locale } from "@/lib/i18n/config";
import type { BlogPostSummary } from "@/modules/blog/parse";
import type { SearchResults } from "@/modules/content/queries";
import { localizeToolListItem } from "@/modules/i18n/catalog";
import { normalizeQueryText, queryTokenGroups, scoreSearchRecord } from "@/modules/search/tokenize";
import { queryStaticTools, searchStaticSite } from "@/modules/static/client-query";
import {
  toBlogPostSummary,
  type StaticBlogRecord,
  type StaticFeedRecord,
  type StaticToolRecord,
} from "@/modules/static/types";

import {
  buildMarkdownResponseHeaders,
  CONTENT_SIGNAL_DIRECTIVE,
  normalizeSiteUrl,
  withSecurityHeaders,
} from "./constants";
import type { AgentBenchmarkRecord, AgentDataProvider } from "./types";

export interface AgentSearchQuery {
  q: string;
  locale: Locale;
  limit: number;
}

export function parseAgentSearchParams(searchParams: URLSearchParams): AgentSearchQuery {
  const q = (searchParams.get("q") ?? searchParams.get("query") ?? "").trim();
  const rawLang = (searchParams.get("lang") ?? searchParams.get("locale") ?? "en").trim().toLowerCase();
  const locale: Locale = rawLang === "zh" || rawLang === "zh-cn" ? "zh" : "en";
  const rawLimit = Number(searchParams.get("limit") ?? "8");
  const limit = Number.isInteger(rawLimit) && rawLimit >= 1 ? Math.min(rawLimit, 20) : 8;
  return { q, locale, limit };
}

function compareIsoDateDesc(a: string | null, b: string | null): number {
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return b.localeCompare(a);
}

export function searchAgentSite(
  data: {
    tools: readonly StaticToolRecord[];
    posts: readonly StaticBlogRecord[];
    feed: readonly StaticFeedRecord[];
  },
  query: string,
  limit: number,
): SearchResults {
  const groups = queryTokenGroups(query);
  if (groups.length === 0) {
    return { query, tools: [], posts: [], items: [], itemTotal: 0 };
  }

  const feedHits = searchStaticSite(
    { tools: [], posts: [], feed: data.feed },
    { q: query, page: 1 },
    limit,
  );
  const toolHits = queryStaticTools(data.tools, { q: query, sort: "recommended", page: 1 }, limit);
  const postHits: BlogPostSummary[] = data.posts
    .map((record) => ({ record, score: scoreSearchRecord(record, groups) }))
    .filter((entry) => entry.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        compareIsoDateDesc(a.record.publishedAt, b.record.publishedAt) ||
        a.record.slug.localeCompare(b.record.slug),
    )
    .slice(0, limit)
    .map(({ record }) => toBlogPostSummary(record));

  return {
    query,
    tools: toolHits.items,
    posts: postHits,
    items: feedHits.items,
    itemTotal: feedHits.itemTotal,
  };
}

export function matchBenchmarks(
  benchmarks: readonly AgentBenchmarkRecord[],
  query: string,
  limit: number,
): AgentBenchmarkRecord[] {
  const groups = queryTokenGroups(query);
  const raw = normalizeQueryText(query);
  if (groups.length === 0 && !raw) return [];

  const matched = benchmarks.filter((row) => {
    const haystack = normalizeQueryText(
      [
        row.modelTitle,
        row.artifactId,
        row.modelPublisher,
        row.quantization,
        row.hardwareLabel,
        row.engine,
        row.backend,
        row.suite,
        row.agentId ?? "",
        row.agentMetrics?.scenario_id ?? "",
      ].join(" "),
    );
    if (raw && haystack.includes(raw)) return true;
    return groups.length > 0 && groups.every((group) => group.some((token) => haystack.includes(token)));
  });

  return matched.slice(0, limit);
}

export async function runAgentSearch(
  provider: AgentDataProvider,
  params: AgentSearchQuery,
  siteUrl: string,
): Promise<{ status: number; markdown: string }> {
  const base = normalizeSiteUrl(siteUrl);
  const prefix = params.locale === "zh" ? "/zh" : "";

  if (!params.q) {
    return {
      status: 400,
      markdown: [
        "# Search results",
        "",
        "Missing required query parameter `q`.",
        "",
        `Usage: \`GET ${base}/.well-known/search?q=<keywords>&lang=en|zh&limit=8\``,
        "",
      ].join("\n"),
    };
  }

  const [tools, posts, feed, benchmarks] = await Promise.all([
    provider.getTools(),
    provider.getBlogPosts(params.locale),
    provider.getFeed(),
    provider.getBenchmarks(),
  ]);

  const siteResults = searchAgentSite({ tools, posts, feed }, params.q, params.limit);
  const matchedTools = siteResults.tools.map((tool) => localizeToolListItem(tool, params.locale));
  const matchedPosts = siteResults.posts;
  const matchedFeed = siteResults.items;
  const matchedBenchmarks = matchBenchmarks(benchmarks, params.q, params.limit);

  const totalMatches =
    matchedTools.length + matchedPosts.length + matchedFeed.length + matchedBenchmarks.length;

  const lines: string[] = [
    `# Search results for "${params.q}"`,
    "",
    `- Query: \`${params.q}\``,
    `- Language: \`${params.locale}\``,
    `- Matches: ${matchedTools.length} tools, ${matchedBenchmarks.length} benchmarks, ${matchedPosts.length} articles, ${siteResults.itemTotal} feed updates`,
    "",
  ];

  if (totalMatches === 0) {
    lines.push("No matching tools, benchmarks, articles, or updates were found.");
    lines.push("");
    lines.push(`Browse the full catalog at ${base}/llms.txt or ${base}${prefix}/directory.`);
    lines.push("");
    return { status: 200, markdown: lines.join("\n") };
  }

  if (matchedTools.length > 0) {
    lines.push("## Local AI Tools");
    for (const tool of matchedTools) {
      lines.push(
        `- **[${tool.name}](${base}${prefix}/tools/${tool.slug})** (\`${tool.category}\`, \`${tool.hardware}\`, ${tool.platforms.join(", ")}, ${tool.license}): ${tool.tagline}`,
      );
    }
    lines.push("");
  }

  if (matchedBenchmarks.length > 0) {
    lines.push("## InferYard Benchmarks");
    for (const row of matchedBenchmarks) {
      const rate = row.passRate !== null ? `${(row.passRate * 100).toFixed(1)}%` : "—";
      const speed = row.speedTps !== null ? `${row.speedTps.toFixed(1)} tok/s` : "—";
      lines.push(
        `- **${row.modelTitle}** (${row.quantization || "default"}) on ${row.hardwareLabel} via ${row.engine} [${row.suite}]: pass rate ${rate}, speed ${speed} — ${base}${prefix}/benchmarks`,
      );
    }
    lines.push("");
  }

  if (matchedPosts.length > 0) {
    lines.push("## Technical Blog");
    for (const post of matchedPosts) {
      lines.push(`- **[${post.title}](${base}${prefix}/blog/${post.slug})**: ${post.summary}`);
    }
    lines.push("");
  }

  if (matchedFeed.length > 0) {
    lines.push("## Curated Feed Updates");
    for (const item of matchedFeed) {
      const title = params.locale === "zh" && item.titleZh ? item.titleZh : item.title;
      const summary = params.locale === "zh" && item.summaryZh ? item.summaryZh : item.excerpt;
      lines.push(`- **[${title}](${item.url})** (${item.sourceName}, \`${item.itemType}\`): ${summary}`);
    }
    lines.push("");
  }

  return { status: 200, markdown: lines.join("\n") };
}

export async function handleAgentSearchRequest(
  request: Request,
  provider: AgentDataProvider,
  siteUrl: string,
): Promise<Response> {
  if (request.method === "OPTIONS") {
    return withSecurityHeaders(
      new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "Accept, Content-Type",
        },
      }),
    );
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    return withSecurityHeaders(
      new Response(
        "# Search results\n\nMethod not allowed. Use `GET /.well-known/search?q=<query>`.\n",
        {
          status: 405,
          headers: {
            Allow: "GET, HEAD, OPTIONS",
            "Content-Type": "text/markdown; charset=utf-8",
            "Content-Signal": CONTENT_SIGNAL_DIRECTIVE,
          },
        },
      ),
    );
  }

  const url = new URL(request.url);
  const params = parseAgentSearchParams(url.searchParams);
  const { status, markdown } = await runAgentSearch(provider, params, siteUrl);

  const headers = buildMarkdownResponseHeaders(markdown, {
    "Accept-Query": "q",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": status === 200 ? "public, max-age=120, must-revalidate" : "no-store",
  });

  return withSecurityHeaders(
    new Response(request.method === "HEAD" ? null : markdown, { status, headers }),
  );
}

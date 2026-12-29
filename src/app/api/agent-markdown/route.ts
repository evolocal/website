import { connection } from "next/server";

import {
  buildMarkdownResponseHeaders,
  parseMarkdownRoute,
} from "@/modules/agent-ready/constants";
import { loadAgentSiteSnapshot } from "@/modules/agent-ready/dynamic-provider";
import {
  renderAboutMarkdown,
  renderBenchmarksMarkdown,
  renderBlogListMarkdown,
  renderBlogPostMarkdown,
  renderDirectoryMarkdown,
  renderFeedMarkdown,
  renderHomeMarkdown,
  renderPelicanMarkdown,
  renderToolDetailMarkdown,
} from "@/modules/agent-ready/markdown";
import {
  renderBenchmarkTrackMarkdown,
  renderHardwareMatrixMarkdown,
} from "@/modules/agent-ready/markdown-tracks";
import { resolveRuntimeSiteUrl } from "@/modules/agent-ready/runtime-url";
import { isScoredTrackSlug } from "@/modules/community/benchmark-tracks";

export async function GET(request: Request) {
  await connection();
  const url = new URL(request.url);
  const rawPath = url.searchParams.get("path") ?? "/";
  const target = parseMarkdownRoute(rawPath);
  if (!target) {
    return new Response("# Not Found\n\nNo Markdown representation exists for this path.\n", {
      status: 404,
      headers: { "Content-Type": "text/markdown; charset=utf-8" },
    });
  }

  const siteUrl = resolveRuntimeSiteUrl(request);
  const snapshot = await loadAgentSiteSnapshot();

  let markdown: string | null = null;
  switch (target.kind) {
    case "home":
      markdown = renderHomeMarkdown(snapshot, siteUrl, target.locale);
      break;
    case "directory":
      markdown = renderDirectoryMarkdown(snapshot, siteUrl, target.locale);
      break;
    case "benchmarks":
      markdown = renderBenchmarksMarkdown(snapshot, siteUrl, target.locale);
      break;
    case "benchmarks-track": {
      const seg = target.canonicalPath.split("/").pop() ?? "";
      markdown = isScoredTrackSlug(seg)
        ? renderBenchmarkTrackMarkdown(snapshot, siteUrl, target.locale, seg)
        : null;
      break;
    }
    case "benchmarks-hardware":
      markdown = renderHardwareMatrixMarkdown(snapshot, siteUrl, target.locale);
      break;
    case "pelican":
      markdown = renderPelicanMarkdown(siteUrl, target.locale);
      break;
    case "blog-list":
      markdown = renderBlogListMarkdown(snapshot, siteUrl, target.locale);
      break;
    case "feed":
      markdown = renderFeedMarkdown(snapshot, siteUrl, target.locale);
      break;
    case "about":
      markdown = renderAboutMarkdown(siteUrl, target.locale);
      break;
    case "tool-detail": {
      const tool = snapshot.toolDetails.find((item) => item.slug === target.slug);
      markdown = tool ? renderToolDetailMarkdown(tool, siteUrl, target.locale) : null;
      break;
    }
    case "blog-detail": {
      const posts = target.locale === "zh" ? snapshot.blogZh : snapshot.blogEn;
      const post = posts.find((item) => item.slug === target.slug);
      markdown = post ? renderBlogPostMarkdown(post, siteUrl, target.locale) : null;
      break;
    }
  }

  if (!markdown) {
    return new Response("# Not Found\n", {
      status: 404,
      headers: { "Content-Type": "text/markdown; charset=utf-8" },
    });
  }

  return new Response(markdown, {
    status: 200,
    headers: buildMarkdownResponseHeaders(markdown),
  });
}

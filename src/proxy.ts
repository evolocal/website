import { NextResponse, type NextRequest } from "next/server";

import {
  acceptsMarkdown,
  DISCOVERY_LINK_HEADER,
  parseMarkdownRoute,
} from "@/modules/agent-ready/constants";

function appendVaryAccept(existing: string | null): string {
  if (!existing) return "Accept";
  const parts = existing.split(",").map((part) => part.trim().toLowerCase());
  return parts.includes("accept") ? existing : `${existing}, Accept`;
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    const response = NextResponse.next();
    response.headers.set("Cache-Control", "no-store, max-age=0");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  }

  if (request.method === "GET" || request.method === "HEAD") {
    const target = parseMarkdownRoute(pathname);
    if (target) {
      const wantsMarkdown = pathname.endsWith(".md") || acceptsMarkdown(request.headers.get("accept"));
      if (wantsMarkdown) {
        const rewriteUrl = request.nextUrl.clone();
        rewriteUrl.pathname = "/api/agent-markdown";
        rewriteUrl.search = `?path=${encodeURIComponent(pathname)}`;
        return NextResponse.rewrite(rewriteUrl);
      }

      const response = NextResponse.next();
      response.headers.set("Vary", appendVaryAccept(response.headers.get("Vary")));
      response.headers.set("Link", DISCOVERY_LINK_HEADER);
      return response;
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/admin",
    "/admin/:path*",
    "/",
    "/index.md",
    "/zh",
    "/zh/index.md",
    "/directory",
    "/directory.md",
    "/zh/directory",
    "/zh/directory.md",
    "/benchmarks",
    "/benchmarks.md",
    "/benchmarks/:path*",
    "/zh/benchmarks",
    "/zh/benchmarks.md",
    "/zh/benchmarks/:path*",
    "/blog",
    "/blog.md",
    "/blog/:path*",
    "/zh/blog",
    "/zh/blog.md",
    "/zh/blog/:path*",
    "/feed",
    "/feed.md",
    "/zh/feed",
    "/zh/feed.md",
    "/about",
    "/about.md",
    "/zh/about",
    "/zh/about.md",
    "/tools/:path*",
    "/zh/tools/:path*",
  ],
};

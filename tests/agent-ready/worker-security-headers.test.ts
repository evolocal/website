import { describe, expect, it } from "vitest";

import { SECURITY_HEADERS } from "@/lib/security-headers";
import worker, { handleWorkerFetch, type AssetsFetcher } from "../../worker/index";

const ORIGIN = "https://evolocal.ai";

function expectSecurityHeaders(res: Response, noindex: boolean) {
  for (const { key, value } of SECURITY_HEADERS) {
    expect(res.headers.get(key), `missing ${key}`).toBe(value);
  }
  if (noindex) {
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
  } else {
    expect(res.headers.get("X-Robots-Tag")).toBeNull();
  }
}

describe("Worker security headers and STATIC_NOINDEX enforcement", () => {
  const assets: AssetsFetcher = {
    async fetch(input: RequestInfo | URL): Promise<Response> {
      const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url);
      if (u.pathname === "/md/index.md") {
        return new Response("# Home\n", { status: 200, headers: { "Content-Type": "text/markdown; charset=utf-8" } });
      }
      if (u.pathname === "/data/tools.json") {
        return new Response(JSON.stringify({ tools: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (u.pathname === "/data/tools-full.json") {
        return new Response(JSON.stringify({ tools: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (u.pathname === "/data/blog.json" || u.pathname === "/data/blog.zh.json") {
        return new Response(JSON.stringify({ posts: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (u.pathname === "/data/feed.json") {
        return new Response(JSON.stringify({ items: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (u.pathname === "/data/benchmarks.json") {
        return new Response(JSON.stringify({ benchmarks: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response("Not Found", { status: 404 });
    },
  };

  it("applies SECURITY_HEADERS and optional STATIC_NOINDEX to every Worker-constructed response", async () => {
    const requests = [
      new Request(`${ORIGIN}/`, { headers: { Accept: "text/markdown" } }),
      new Request(`${ORIGIN}/mcp/server-card`),
      new Request(`${ORIGIN}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      }),
      new Request(`${ORIGIN}/.well-known/search?q=ollama`),
      new Request(`${ORIGIN}/tools/missing.md`),
    ];

    for (const noindex of [false, true]) {
      const env = { ASSETS: assets, ...(noindex ? { STATIC_NOINDEX: "1" } : {}) };
      for (const req of requests) {
        const res = await handleWorkerFetch(req.clone(), env);
        expectSecurityHeaders(res, noindex);
      }

      const fail503 = await handleWorkerFetch(
        new Request(`${ORIGIN}/.well-known/search?q=ollama`),
        {
          ASSETS: { async fetch() { return new Response("down", { status: 502 }); } },
          ...(noindex ? { STATIC_NOINDEX: "1" } : {}),
        },
      );
      expect(fail503.status).toBe(503);
      expectSecurityHeaders(fail503, noindex);

      const fail500 = await worker.fetch(
        new Request(`${ORIGIN}/`),
        {
          ASSETS: { async fetch() { throw new Error("boom"); } },
          ...(noindex ? { STATIC_NOINDEX: "1" } : {}),
        },
      );
      expect(fail500.status).toBe(500);
      expectSecurityHeaders(fail500, noindex);
    }
  });
});

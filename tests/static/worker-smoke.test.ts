import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { renderAllPageMarkdownMirrors } from "@/modules/agent-ready/markdown";
import type { AgentSiteSnapshot } from "@/modules/agent-ready/types";

import { buildCloudflareOutput } from "../../scripts/build-cf-worker";
import {
  createDiskAssetsFetcher,
  loadCompiledWorker,
  matchesPathPattern,
  matchesRunWorkerFirst,
  matchHeadersRules,
  parseCloudflareHeaders,
  resolveStaticAsset,
  runWorkerRuntimeSmoke,
  startWorkerSmokeServer,
  verifyWorkerRuntimeEndpoints,
} from "../../scripts/lib/worker-smoke";

const ROOT = process.cwd();
const ORIGIN = "https://evolocal.ai";

const FIXTURE_SNAPSHOT: AgentSiteSnapshot = {
  generatedAt: "2026-12-20T00:00:00.000Z",
  tools: [
    {
      slug: "ollama",
      name: "Ollama",
      tagline: "Run local LLMs with one command",
      category: "inference",
      platforms: ["macos", "linux", "windows"],
      license: "MIT",
      isOpenSource: true,
      pricing: "open",
      hardware: "cpu",
      stars: 120000,
      featured: true,
      verifiedAt: "2026-12-01T00:00:00.000Z",
      searchTitle: "ollama",
      searchBody: "local llm gguf",
    },
  ],
  toolDetails: [
    {
      slug: "ollama",
      name: "Ollama",
      tagline: "Run local LLMs with one command",
      summary: "Local model runtime.",
      bestFor: "Developers",
      highlights: ["CLI"],
      category: "inference",
      platforms: ["macos", "linux", "windows"],
      license: "MIT",
      isOpenSource: true,
      pricing: "open",
      hardware: "cpu",
      hardwareNote: null,
      websiteUrl: "https://ollama.com",
      repoUrl: "https://github.com/ollama/ollama",
      docsUrl: null,
      stars: 120000,
      featured: true,
      verifiedAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-10T00:00:00.000Z",
    },
  ],
  blogEn: [],
  blogZh: [],
  feed: [],
  benchmarks: [],
};

async function createMinimalStaticExport(outDir: string): Promise<void> {
  await mkdir(path.join(outDir, "data"), { recursive: true });
  await mkdir(path.join(outDir, "zh"), { recursive: true });
  await mkdir(path.join(outDir, "blog"), { recursive: true });
  await mkdir(path.join(outDir, ".well-known"), { recursive: true });
  await mkdir(path.join(outDir, "mcp"), { recursive: true });

  await Promise.all([
    writeFile(path.join(outDir, "index.html"), '<!doctype html><html lang="en"><body>Home</body></html>', "utf8"),
    writeFile(path.join(outDir, "zh.html"), '<!doctype html><html lang="zh-CN"><body>首页</body></html>', "utf8"),
    writeFile(path.join(outDir, "benchmarks.html"), '<!doctype html><html lang="en"><body>Benchmarks</body></html>', "utf8"),
    writeFile(path.join(outDir, "zh", "benchmarks.html"), '<!doctype html><html lang="zh-CN"><body>实测榜单</body></html>', "utf8"),
    writeFile(path.join(outDir, "404.html"), '<!doctype html><html lang="en"><body>Not Found</body></html>', "utf8"),
    writeFile(
      path.join(outDir, "data", "meta.json"),
      JSON.stringify({
        contentHash: "a".repeat(64),
        officialCatalogSha256: null,
        generatedAt: FIXTURE_SNAPSHOT.generatedAt,
        counts: { tools: 1, posts: 0, feedItems: 0 },
      }),
      "utf8",
    ),
    writeFile(path.join(outDir, "data", "tools.json"), JSON.stringify({ tools: FIXTURE_SNAPSHOT.tools }), "utf8"),
    writeFile(path.join(outDir, "data", "tools-full.json"), JSON.stringify({ tools: FIXTURE_SNAPSHOT.toolDetails }), "utf8"),
    writeFile(path.join(outDir, "data", "blog.json"), JSON.stringify({ posts: [] }), "utf8"),
    writeFile(path.join(outDir, "data", "blog.zh.json"), JSON.stringify({ posts: [] }), "utf8"),
    writeFile(path.join(outDir, "data", "feed.json"), JSON.stringify({ items: [] }), "utf8"),
    writeFile(
      path.join(outDir, "data", "benchmarks.json"),
      JSON.stringify({ benchmarks: [], sha256: null, generatedAt: FIXTURE_SNAPSHOT.generatedAt }),
      "utf8",
    ),
    writeFile(
      path.join(outDir, ".well-known", "api-catalog"),
      JSON.stringify({ linkset: [{ anchor: `${ORIGIN}/mcp` }] }),
      "utf8",
    ),
    writeFile(
      path.join(outDir, ".well-known", "ai-catalog.json"),
      JSON.stringify({ name: "EvoLocal Lab" }),
      "utf8",
    ),
    writeFile(
      path.join(outDir, "blog", "feed.xml"),
      '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Blog</title></channel></rss>',
      "utf8",
    ),
    writeFile(
      path.join(outDir, "_headers"),
      [
        "/*",
        "  X-Frame-Options: DENY",
        "",
        "/.well-known/api-catalog",
        '  Content-Type: application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"',
        "",
        "/md/*",
        "  Content-Type: text/markdown; charset=utf-8",
        "",
        "/blog/feed.xml",
        "  Content-Type: application/rss+xml; charset=utf-8",
        "",
      ].join("\n"),
      "utf8",
    ),
  ]);

  const mirrors = renderAllPageMarkdownMirrors(FIXTURE_SNAPSHOT, ORIGIN);
  for (const mirror of mirrors) {
    const dest = path.join(outDir, mirror.relativePath);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, mirror.content, "utf8");
  }
}

describe("worker-smoke routing, static asset resolution, and compiled bundle execution", () => {
  it("matches runWorkerFirst positive wildcards and negative overrides", () => {
    const rules = ["/", "/zh", "/benchmarks", "/blog/*", "/mcp", "!/blog/feed.xml"];
    expect(matchesPathPattern("/blog/post-1", "/blog/*")).toBe(true);
    expect(matchesRunWorkerFirst("/", rules)).toBe(true);
    expect(matchesRunWorkerFirst("/zh", rules)).toBe(true);
    expect(matchesRunWorkerFirst("/zh/", rules)).toBe(false);
    expect(matchesRunWorkerFirst("/blog/post-1", rules)).toBe(true);
    expect(matchesRunWorkerFirst("/blog/feed.xml", rules)).toBe(false);
    expect(matchesRunWorkerFirst("/data/meta.json", rules)).toBe(false);
    expect(matchesRunWorkerFirst("/any", true)).toBe(true);
    expect(matchesRunWorkerFirst("/any", false)).toBe(false);
  });

  it("parses and applies Cloudflare _headers rules", () => {
    const rules = parseCloudflareHeaders(
      [
        "# comment",
        "/*",
        "  X-Frame-Options: DENY",
        "",
        "/.well-known/api-catalog",
        "  Content-Type: application/linkset+json",
      ].join("\n"),
    );
    const catalogHeaders = matchHeadersRules("/.well-known/api-catalog", rules);
    expect(catalogHeaders.get("X-Frame-Options")).toBe("DENY");
    expect(catalogHeaders.get("Content-Type")).toBe("application/linkset+json");
  });

  it("resolves clean URLs, drop-trailing-slash redirects, path traversal rejection, and 404 pages", async () => {
    const work = await mkdtemp(path.join(tmpdir(), "evolocal-assets-resolve-"));
    try {
      await createMinimalStaticExport(work);
      await mkdir(path.join(work, "nested"), { recursive: true });
      await writeFile(path.join(work, "nested", "index.html"), '<html lang="en"></html>', "utf8");

      const rootHit = await resolveStaticAsset(work, "/");
      expect(rootHit.kind).toBe("file");
      if (rootHit.kind === "file") expect(path.basename(rootHit.filePath)).toBe("index.html");

      const zhHit = await resolveStaticAsset(work, "/zh");
      expect(zhHit.kind).toBe("file");
      if (zhHit.kind === "file") expect(path.basename(zhHit.filePath)).toBe("zh.html");

      const nestedHit = await resolveStaticAsset(work, "/nested");
      expect(nestedHit.kind).toBe("file");
      if (nestedHit.kind === "file") expect(nestedHit.filePath.endsWith(path.join("nested", "index.html"))).toBe(true);

      const zhSlash = await resolveStaticAsset(work, "/zh/", { search: "?ref=1" });
      expect(zhSlash).toEqual({ kind: "redirect", status: 307, location: "/zh?ref=1" });

      const htmlExt = await resolveStaticAsset(work, "/benchmarks.html");
      expect(htmlExt).toEqual({ kind: "redirect", status: 307, location: "/benchmarks" });

      const rootIndexHtml = await resolveStaticAsset(work, "/index.html");
      expect(rootIndexHtml).toEqual({ kind: "redirect", status: 307, location: "/" });

      const missing = await resolveStaticAsset(work, "/does-not-exist");
      expect(missing.kind).toBe("not-found");
      if (missing.kind === "not-found") expect(path.basename(missing.filePath ?? "")).toBe("404.html");

      const traversal = await resolveStaticAsset(work, "/../package.json");
      expect(traversal.kind).toBe("not-found");

      const reserved = await resolveStaticAsset(work, "/_headers");
      expect(reserved.kind).toBe("not-found");

      const fetcher = await createDiskAssetsFetcher(work);
      const catalogRes = await fetcher.fetch(new Request(`${ORIGIN}/.well-known/api-catalog`));
      expect(catalogRes.status).toBe(200);
      expect(catalogRes.headers.get("content-type")).toContain("application/linkset+json");
      expect(catalogRes.headers.get("x-frame-options")).toBe("DENY");

      const headRes = await fetcher.fetch(new Request(`${ORIGIN}/data/meta.json`, { method: "HEAD" }));
      expect(headRes.status).toBe(200);
      expect(await headRes.text()).toBe("");
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("loads and verifies the real esbuild-compiled Worker bundle over a local HTTP server", async () => {
    const work = await mkdtemp(path.join(tmpdir(), "evolocal-worker-smoke-e2e-"));
    const outDir = path.join(work, "out");
    try {
      await createMinimalStaticExport(outDir);
      await buildCloudflareOutput({
        root: ROOT,
        outputRoot: work,
        assetsDir: outDir,
        isPreview: false,
      });

      const summary = await runWorkerRuntimeSmoke({
        root: work,
        origin: ORIGIN,
        searchQuery: "ollama",
      });
      expect(summary.checksPassed).toBeGreaterThanOrEqual(15);
      expect(summary.toolsCount).toBe(1);
      expect(summary.mcpTools).toContain("list_local_ai_tools");
      expect(summary.bundlePath.endsWith(path.join("bundle", "index.js"))).toBe(true);

      const worker = await loadCompiledWorker(summary.bundlePath);
      const server = await startWorkerSmokeServer({
        worker,
        assetsDir: summary.assetsDir,
        origin: ORIGIN,
        assetsConfig: {
          htmlHandling: "drop-trailing-slash",
          notFoundHandling: "404-page",
          runWorkerFirst: ["/", "/benchmarks", "!/blog/feed.xml"],
        },
      });
      try {
        const directFeed = await fetch(`${server.baseUrl}/blog/feed.xml`);
        expect(directFeed.status).toBe(200);
        expect(directFeed.headers.get("content-type")).toContain("application/rss+xml");
        expect(directFeed.headers.get("x-request-id")).toBeNull();

        const workerHome = await fetch(`${server.baseUrl}/`);
        expect(workerHome.status).toBe(200);
        expect(workerHome.headers.get("x-request-id")).toBeTruthy();
      } finally {
        await server.close();
      }
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("rejects broken worker responses that violate smoke contracts", async () => {
    const work = await mkdtemp(path.join(tmpdir(), "evolocal-worker-smoke-fail-"));
    try {
      await createMinimalStaticExport(work);
      const brokenServer = await startWorkerSmokeServer({
        worker: {
          fetch: async () => new Response('<html lang="en"><body>Broken</body></html>', {
            status: 200,
            headers: { "Content-Type": "text/html; charset=utf-8" },
          }),
        },
        assetsDir: work,
        origin: ORIGIN,
        assetsConfig: { htmlHandling: "drop-trailing-slash", notFoundHandling: "404-page", runWorkerFirst: true },
      });
      try {
        await expect(verifyWorkerRuntimeEndpoints(brokenServer.baseUrl)).rejects.toThrow(/Vary: Accept/);
      } finally {
        await brokenServer.close();
      }
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("wires static export and Worker smoke test into PR CI workflow", async () => {
    const ciYml = await readFile(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf8");
    expect(ciYml).toContain("timeout-minutes: 20");
    expect(ciYml).toContain("STATIC_NEXT_CACHE_DIR:");
    expect(ciYml).toContain("npm run test:static-smoke -- --clean");
  });
});

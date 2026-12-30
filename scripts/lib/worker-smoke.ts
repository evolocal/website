import { readFile, stat } from "node:fs/promises";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { readBuildOutput } from "@cloudflare/build-output-utils";

export type HtmlHandlingMode = "auto-trailing-slash" | "drop-trailing-slash" | "force-trailing-slash" | "none";
export type NotFoundHandlingMode = "none" | "single-page-application" | "404-page";
export interface CloudflareAssetsConfig {
  htmlHandling?: HtmlHandlingMode;
  notFoundHandling?: NotFoundHandlingMode;
  runWorkerFirst?: string[] | boolean;
}
export interface AssetsFetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}
export interface WorkerRuntimeEnv {
  ASSETS: AssetsFetcher;
  SITE_URL?: string;
}
export interface CompiledWorkerModule {
  fetch(request: Request, env: WorkerRuntimeEnv, ctx?: unknown): Promise<Response> | Response;
}
export interface HeaderRule {
  pattern: string;
  headers: Array<{ name: string; value: string }>;
}
export type ResolvedAsset =
  | { kind: "file"; filePath: string; contentType: string; matchedPath: string }
  | { kind: "redirect"; status: 307; location: string }
  | { kind: "not-found"; filePath?: string; contentType: string };
export interface DiskAssetsFetcher extends AssetsFetcher {
  tryServeDirect(request: Request): Promise<Response | null>;
}
export interface WorkerSmokeServer {
  baseUrl: string;
  port: number;
  close(): Promise<void>;
}
export interface WorkerSmokeSummary {
  bundlePath: string;
  assetsDir: string;
  checksPassed: number;
  toolsCount: number;
  mcpTools: string[];
}

const SHA256_RE = /^[0-9a-f]{64}$/i;
const RESERVED_ASSET_PATHS = new Set(["/_headers", "/_redirects"]);
const EXPECTED_MCP_TOOLS = ["search_evolocal", "list_local_ai_tools", "get_tool_detail", "list_benchmarks", "list_latest_feed"] as const;
const REQUIRED_RUN_WORKER_FIRST = ["/", "/zh", "/benchmarks", "/zh/benchmarks", "/.well-known/search", "/mcp", "!/blog/feed.xml"] as const;
const MIME_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".map": "application/json; charset=utf-8",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readRecord(obj: Record<string, unknown> | undefined, key: string): Record<string, unknown> | undefined {
  const value = obj?.[key];
  return isRecord(value) ? value : undefined;
}

function isCompiledWorkerModule(value: unknown): value is CompiledWorkerModule {
  return isRecord(value) && typeof value.fetch === "function";
}

export function matchesPathPattern(pathname: string, pattern: string): boolean {
  if (!pattern.includes("*")) return pathname === pattern;
  const escaped = pattern.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
  return new RegExp(`^${escaped}$`).test(pathname);
}

export function matchesRunWorkerFirst(pathname: string, rules: string[] | boolean | undefined): boolean {
  if (rules === true) return true;
  if (!rules || rules.length === 0) return false;
  if (rules.some((rule) => rule.startsWith("!") && matchesPathPattern(pathname, rule.slice(1)))) return false;
  return rules.some((rule) => !rule.startsWith("!") && matchesPathPattern(pathname, rule));
}

export function parseCloudflareHeaders(source: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  let current: HeaderRule | null = null;
  for (const rawLine of source.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    if (rawLine.startsWith(" ") || rawLine.startsWith("\t")) {
      const sep = trimmed.indexOf(":");
      if (current && sep > 0) {
        const name = trimmed.slice(0, sep).trim();
        if (name) current.headers.push({ name, value: trimmed.slice(sep + 1).trim() });
      }
      continue;
    }
    current = { pattern: trimmed, headers: [] };
    rules.push(current);
  }
  return rules;
}

export function matchHeadersRules(pathname: string, rules: readonly HeaderRule[]): Headers {
  const headers = new Headers();
  for (const rule of rules) {
    if (!matchesPathPattern(pathname, rule.pattern)) continue;
    for (const entry of rule.headers) headers.set(entry.name, entry.value);
  }
  return headers;
}

function guessContentType(filePath: string): string {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] ?? "application/octet-stream";
}

async function statRegularFile(assetsRoot: string, relPath: string): Promise<string | null> {
  if (!relPath || relPath.includes("\0")) return null;
  const resolved = path.resolve(assetsRoot, relPath);
  const rel = path.relative(assetsRoot, resolved);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
  try {
    return (await stat(resolved)).isFile() ? resolved : null;
  } catch {
    return null;
  }
}

async function findNearest404Html(assetsRoot: string, pathname: string): Promise<string | null> {
  const segments = pathname.split("/").filter(Boolean);
  for (let i = segments.length; i >= 0; i -= 1) {
    const found = await statRegularFile(assetsRoot, [...segments.slice(0, i), "404.html"].join("/"));
    if (found) return found;
  }
  return null;
}

function decodePathname(rawPathname: string): string | null {
  try {
    const decoded = decodeURIComponent(rawPathname);
    if (!decoded.startsWith("/") || decoded.includes("\0") || decoded.includes("\\")) return null;
    return decoded.split("/").includes("..") ? null : decoded;
  } catch {
    return null;
  }
}

export async function resolveStaticAsset(
  assetsDir: string,
  rawPathname: string,
  options: { search?: string; htmlHandling?: HtmlHandlingMode; notFoundHandling?: NotFoundHandlingMode } = {},
): Promise<ResolvedAsset> {
  const assetsRoot = path.resolve(assetsDir);
  const htmlHandling = options.htmlHandling ?? "drop-trailing-slash";
  const notFoundHandling = options.notFoundHandling ?? "404-page";
  const search = options.search ?? "";
  const pathname = decodePathname(rawPathname);

  const notFound = async (): Promise<ResolvedAsset> => {
    if (notFoundHandling === "single-page-application") {
      const spa = await statRegularFile(assetsRoot, "index.html");
      if (spa) return { kind: "file", filePath: spa, contentType: "text/html; charset=utf-8", matchedPath: "/" };
    }
    if (notFoundHandling === "404-page") {
      const page404 = await findNearest404Html(assetsRoot, pathname ?? "/");
      if (page404) return { kind: "not-found", filePath: page404, contentType: "text/html; charset=utf-8" };
    }
    return { kind: "not-found", contentType: "text/plain; charset=utf-8" };
  };

  if (!pathname || RESERVED_ASSET_PATHS.has(pathname)) return notFound();
  if (htmlHandling === "none") {
    const exact = await statRegularFile(assetsRoot, pathname.slice(1));
    return exact ? { kind: "file", filePath: exact, contentType: guessContentType(exact), matchedPath: pathname } : notFound();
  }
  if (pathname === "/") {
    const rootIndex = await statRegularFile(assetsRoot, "index.html");
    return rootIndex ? { kind: "file", filePath: rootIndex, contentType: "text/html; charset=utf-8", matchedPath: "/" } : notFound();
  }

  if (htmlHandling === "drop-trailing-slash") {
    if ((pathname === "/index.html" || pathname.endsWith("/index.html")) && (await statRegularFile(assetsRoot, pathname.slice(1)))) {
      const canonical = pathname === "/index.html" ? "/" : pathname.slice(0, -"/index.html".length);
      return { kind: "redirect", status: 307, location: `${canonical}${search}` };
    }
    if (pathname.endsWith(".html") && (await statRegularFile(assetsRoot, pathname.slice(1)))) {
      return { kind: "redirect", status: 307, location: `${pathname.slice(0, -".html".length) || "/"}${search}` };
    }
    if (pathname.endsWith("/")) {
      const stripped = pathname.slice(0, -1);
      const rel = stripped.slice(1);
      const htmlFile = (await statRegularFile(assetsRoot, `${rel}/index.html`)) ?? (await statRegularFile(assetsRoot, `${rel}.html`));
      return htmlFile ? { kind: "redirect", status: 307, location: `${stripped}${search}` } : notFound();
    }
  }

  const exactFile = await statRegularFile(assetsRoot, pathname.slice(1));
  if (exactFile) return { kind: "file", filePath: exactFile, contentType: guessContentType(exactFile), matchedPath: pathname };
  const cleanRel = pathname.replace(/^\/+|\/+$/g, "");
  const cleanHtml = (await statRegularFile(assetsRoot, `${cleanRel}.html`)) ?? (await statRegularFile(assetsRoot, `${cleanRel}/index.html`));
  if (cleanHtml) return { kind: "file", filePath: cleanHtml, contentType: "text/html; charset=utf-8", matchedPath: pathname };
  return notFound();
}

async function loadHeaderRules(assetsDir: string): Promise<HeaderRule[]> {
  try {
    return parseCloudflareHeaders(await readFile(path.join(assetsDir, "_headers"), "utf8"));
  } catch {
    return [];
  }
}

export async function createDiskAssetsFetcher(
  assetsDir: string,
  config: CloudflareAssetsConfig = {},
): Promise<DiskAssetsFetcher> {
  const headerRules = await loadHeaderRules(assetsDir);

  const buildFileResponse = async (
    filePath: string,
    contentType: string,
    matchedPath: string,
    method: string,
    status: number,
  ): Promise<Response> => {
    const body = method === "HEAD" ? null : await readFile(filePath);
    const headers = matchHeadersRules(matchedPath, headerRules);
    if (!headers.has("Content-Type")) headers.set("Content-Type", contentType);
    return new Response(body, { status, headers });
  };

  const resolveRequest = async (request: Request, directOnly: boolean): Promise<Response | null> => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return directOnly ? null : new Response("Method Not Allowed", { status: 405 });
    }
    const url = new URL(request.url);
    const resolved = await resolveStaticAsset(assetsDir, url.pathname, {
      search: url.search,
      htmlHandling: config.htmlHandling,
      notFoundHandling: config.notFoundHandling,
    });
    if (resolved.kind === "redirect") return new Response(null, { status: resolved.status, headers: { Location: resolved.location } });
    if (resolved.kind === "file") return buildFileResponse(resolved.filePath, resolved.contentType, resolved.matchedPath, request.method, 200);
    if (directOnly) return null;
    if (resolved.filePath) return buildFileResponse(resolved.filePath, resolved.contentType, url.pathname, request.method, 404);
    return new Response(request.method === "HEAD" ? null : "Not Found", { status: 404, headers: { "Content-Type": resolved.contentType } });
  };

  return {
    tryServeDirect: (request) => resolveRequest(request, true),
    fetch: async (input, init) => (await resolveRequest(input instanceof Request ? input : new Request(input, init), false)) ?? new Response("Not Found", { status: 404 }),
  };
}

export async function loadCompiledWorker(bundlePath: string): Promise<CompiledWorkerModule> {
  const absPath = path.resolve(bundlePath);
  const info = await stat(absPath);
  if (!info.isFile() || info.size === 0) throw new Error(`Worker bundle 不存在或为空：${absPath}`);
  const mod: unknown = await import(pathToFileURL(absPath).href);
  const candidate = isRecord(mod) ? mod.default : undefined;
  if (!isCompiledWorkerModule(candidate)) {
    throw new Error(`Worker bundle 缺少 default.fetch 导出：${absPath}`);
  }
  return candidate;
}

function readNodeRequestBody(req: IncomingMessage): Promise<Buffer | undefined> {
  if (req.method === "GET" || req.method === "HEAD") return Promise.resolve(undefined);
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer | string) => chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk));
    req.on("end", () => resolve(chunks.length > 0 ? Buffer.concat(chunks) : undefined));
    req.on("error", reject);
  });
}

function toWebHeaders(rawHeaders: IncomingMessage["headers"]): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (value === undefined || key.toLowerCase() === "host") continue;
    if (Array.isArray(value)) for (const item of value) headers.append(key, item);
    else headers.set(key, value);
  }
  return headers;
}

async function writeWebResponse(res: ServerResponse, response: Response, method: string): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((value, key) => res.appendHeader(key, value));
  if (method === "HEAD" || response.status === 204 || response.status === 304) {
    res.end();
    return;
  }
  res.end(Buffer.from(await response.arrayBuffer()));
}

export async function startWorkerSmokeServer(options: {
  worker: CompiledWorkerModule;
  assetsDir: string;
  origin: string;
  assetsConfig?: CloudflareAssetsConfig;
}): Promise<WorkerSmokeServer> {
  const assetsConfig = options.assetsConfig ?? { htmlHandling: "drop-trailing-slash", notFoundHandling: "404-page", runWorkerFirst: true };
  const assets = await createDiskAssetsFetcher(options.assetsDir, assetsConfig);
  const env: WorkerRuntimeEnv = { ASSETS: assets, SITE_URL: options.origin };
  const ctx = {
    waitUntil(promise: Promise<unknown>) {
      void Promise.resolve(promise).catch(() => {});
    },
    passThroughOnException() {},
  };

  const server = http.createServer(async (req, res) => {
    try {
      const method = req.method ?? "GET";
      const targetUrl = new URL(req.url ?? "/", options.origin);
      const body = await readNodeRequestBody(req);
      const webRequest = new Request(targetUrl, {
        method,
        headers: toWebHeaders(req.headers),
        body: body ? new Uint8Array(body) : undefined,
      });
      const direct = matchesRunWorkerFirst(targetUrl.pathname, assetsConfig.runWorkerFirst) ? null : await assets.tryServeDirect(webRequest);
      const response = direct ?? (await options.worker.fetch(webRequest, env, ctx));
      await writeWebResponse(res, response, method);
    } catch (error) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end(error instanceof Error ? error.message : String(error));
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") {
    server.close();
    throw new Error("无法获取 Worker smoke HTTP server 监听端口");
  }
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    port: addr.port,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections?.();
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

function assertCheck(condition: unknown, message: string): void {
  if (!condition) throw new Error(message);
}

async function fetchHtmlCheck(baseUrl: string, routePath: string, expectedLang: string): Promise<Response> {
  const res = await fetch(`${baseUrl}${routePath}`, { headers: { Accept: "text/html,application/xhtml+xml" } });
  const body = await res.text();
  assertCheck(res.status === 200, `GET ${routePath} 期望 200，实际 ${res.status}`);
  assertCheck((res.headers.get("content-type") ?? "").includes("text/html"), `GET ${routePath} 期望 text/html`);
  assertCheck(new RegExp(`<html\\s[^>]*lang="${expectedLang}"`, "i").test(body), `GET ${routePath} 缺少 lang="${expectedLang}"`);
  return res;
}

async function fetchJsonCheck(baseUrl: string, routePath: string): Promise<Record<string, unknown>> {
  const res = await fetch(`${baseUrl}${routePath}`);
  assertCheck(res.status === 200, `GET ${routePath} 期望 200，实际 ${res.status}`);
  const parsed: unknown = JSON.parse(await res.text());
  if (!isRecord(parsed)) throw new Error(`GET ${routePath} 期望 JSON 对象`);
  return parsed;
}

async function postMcpRpc(baseUrl: string, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payload),
  });
  assertCheck(res.status === 200, `POST /mcp 期望 200，实际 ${res.status}`);
  const parsed: unknown = await res.json();
  if (!isRecord(parsed)) throw new Error("POST /mcp 返回非法 JSON-RPC");
  return parsed;
}

export async function verifyWorkerRuntimeEndpoints(
  baseUrl: string,
  options: { searchQuery?: string } = {},
): Promise<{ checksPassed: number; toolsCount: number; mcpTools: string[] }> {
  const searchQuery = options.searchQuery ?? "ollama";
  const homeRes = await fetchHtmlCheck(baseUrl, "/", "en");
  assertCheck((homeRes.headers.get("vary") ?? "").toLowerCase().includes("accept"), "GET / 缺少 Vary: Accept");
  assertCheck((homeRes.headers.get("link") ?? "").includes("api-catalog"), "GET / 缺少 Link discovery 头");

  await fetchHtmlCheck(baseUrl, "/zh", "zh-CN");
  const zhRedirectRes = await fetch(`${baseUrl}/zh/`, { redirect: "manual" });
  assertCheck(zhRedirectRes.status === 307 && zhRedirectRes.headers.get("location") === "/zh", "GET /zh/ 未返回 307 -> /zh");
  await fetchHtmlCheck(baseUrl, "/zh/", "zh-CN");
  await fetchHtmlCheck(baseUrl, "/benchmarks", "en");
  await fetchHtmlCheck(baseUrl, "/zh/benchmarks", "zh-CN");

  const meta = await fetchJsonCheck(baseUrl, "/data/meta.json");
  const metaToolsCount = Number(readRecord(meta, "counts")?.tools ?? 0);
  assertCheck(typeof meta.contentHash === "string" && SHA256_RE.test(meta.contentHash), "meta.json contentHash 无效");
  assertCheck(metaToolsCount > 0, "meta.json counts.tools 异常");
  const toolsPayload = await fetchJsonCheck(baseUrl, "/data/tools.json");
  assertCheck(Array.isArray(toolsPayload.tools) && toolsPayload.tools.length === metaToolsCount, "tools.json 异常");

  const mdRes = await fetch(`${baseUrl}/benchmarks`, { headers: { Accept: "text/markdown" } });
  const mdBody = await mdRes.text();
  assertCheck(mdRes.status === 200 && (mdRes.headers.get("content-type") ?? "").includes("text/markdown"), "markdown 协商失败");
  assertCheck((mdRes.headers.get("vary") ?? "").toLowerCase().includes("accept"), "markdown 缺少 Vary: Accept");
  assertCheck(Number(mdRes.headers.get("x-markdown-tokens")) > 0 && mdBody.trim().length > 0, "markdown tokens 或正文异常");

  const searchRes = await fetch(`${baseUrl}/.well-known/search?q=${encodeURIComponent(searchQuery)}`, { headers: { Accept: "text/markdown" } });
  const searchBody = await searchRes.text();
  assertCheck(searchRes.status === 200 && (searchRes.headers.get("content-type") ?? "").includes("text/markdown"), "search 端点异常");
  assertCheck(searchRes.headers.get("accept-query") === "q" && searchBody.includes(`# Search results for "${searchQuery}"`), "search 契约异常");
  assertCheck((await fetch(`${baseUrl}/.well-known/search`)).status === 400, "search 缺参未返回 400");

  const apiCatalog = await fetchJsonCheck(baseUrl, "/.well-known/api-catalog");
  assertCheck(Array.isArray(apiCatalog.linkset) && apiCatalog.linkset.length > 0, "api-catalog linkset 为空");
  await fetchJsonCheck(baseUrl, "/.well-known/ai-catalog.json");
  const serverCard = await fetchJsonCheck(baseUrl, "/mcp/server-card");
  assertCheck(serverCard.name === "ai.evolocal/hub", "/mcp/server-card name 异常");

  const initRpc = await postMcpRpc(baseUrl, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } });
  assertCheck(readRecord(readRecord(initRpc, "result"), "serverInfo")?.name === "ai.evolocal/hub", "MCP initialize 异常");
  const listRpc = await postMcpRpc(baseUrl, { jsonrpc: "2.0", id: 2, method: "tools/list" });
  const rawMcpTools = readRecord(listRpc, "result")?.tools;
  if (!Array.isArray(rawMcpTools)) throw new Error("MCP tools/list 缺少 tools");
  const mcpTools = rawMcpTools.map((e) => (isRecord(e) && typeof e.name === "string" ? e.name : "")).filter(Boolean);
  for (const requiredTool of EXPECTED_MCP_TOOLS) assertCheck(mcpTools.includes(requiredTool), `MCP tools/list 缺少工具 ${requiredTool}`);

  const callRpc = await postMcpRpc(baseUrl, {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: { name: "list_local_ai_tools", arguments: { limit: 3 } },
  });
  const structured = readRecord(readRecord(callRpc, "result"), "structuredContent");
  assertCheck(typeof structured?.total === "number" && structured.total > 0 && Array.isArray(structured.items) && structured.items.length > 0, "MCP list_local_ai_tools 返回空");

  const rssRes = await fetch(`${baseUrl}/blog/feed.xml`);
  assertCheck(rssRes.status === 200 && (await rssRes.text()).includes("<rss"), "GET /blog/feed.xml 异常");
  assertCheck((await fetch(`${baseUrl}/non-existent-route-smoke-check`)).status === 404, "未知路径未返回 404");

  return { checksPassed: 15, toolsCount: metaToolsCount, mcpTools };
}

export async function runWorkerRuntimeSmoke(options: {
  root: string;
  origin?: string;
  searchQuery?: string;
}): Promise<WorkerSmokeSummary> {
  const origin = (options.origin ?? "https://evolocal.ai").replace(/\/+$/, "");
  const cfOutput = await readBuildOutput(options.root);
  const primaryWorker = cfOutput.workers.default;
  if (!primaryWorker?.bundleDir) throw new Error("Cloudflare Worker 输出缺少 bundleDir");
  const assetsDir = primaryWorker.assetsDir ?? path.join(options.root, "out");
  const bundlePath = path.join(primaryWorker.bundleDir, "index.js");

  const assetsConfig = primaryWorker.config.assets;
  assertCheck(assetsConfig?.htmlHandling === "drop-trailing-slash", "Worker 缺少 htmlHandling=drop-trailing-slash");
  assertCheck(assetsConfig?.notFoundHandling === "404-page", "Worker 缺少 notFoundHandling=404-page");
  if (!Array.isArray(assetsConfig?.runWorkerFirst)) throw new Error("Worker 缺少 runWorkerFirst 数组");
  for (const rule of REQUIRED_RUN_WORKER_FIRST) assertCheck(assetsConfig.runWorkerFirst.includes(rule), `Worker runWorkerFirst 缺少规则 ${rule}`);

  const worker = await loadCompiledWorker(bundlePath);
  const server = await startWorkerSmokeServer({ worker, assetsDir, origin, assetsConfig });
  try {
    const result = await verifyWorkerRuntimeEndpoints(server.baseUrl, { searchQuery: options.searchQuery });
    return { bundlePath, assetsDir, ...result };
  } finally {
    await server.close();
  }
}

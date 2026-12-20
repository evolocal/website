import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { SECURITY_HEADERS } from "@/lib/security-headers";

import { CONTENT_SIGNAL_DIRECTIVE, DISCOVERY_LINK_HEADER } from "./constants";
import {
  buildAiCatalog,
  buildApiCatalog,
  buildMcpServerCard,
  buildOpenApiDocument,
} from "./discovery";
import {
  renderAllPageMarkdownMirrors,
  renderLlmsFullTxt,
  renderLlmsTxt,
} from "./markdown";
import { buildAgentSkillsBundle } from "./skills";
import type {
  AgentSiteSnapshot,
  StaticBenchmarksPayload,
  StaticToolsFullPayload,
} from "./types";

export function renderCloudflareHeadersFile(noindex = false): string {
  const securityLines = [
    ...SECURITY_HEADERS.map((header) => `  ${header.key}: ${header.value}`),
    ...(noindex ? ["  X-Robots-Tag: noindex, nofollow"] : []),
  ];
  return [
    "/*",
    ...securityLines,
    "",
    "/",
    `  Link: ${DISCOVERY_LINK_HEADER}`,
    "  Vary: Accept",
    "",
    "/zh",
    `  Link: ${DISCOVERY_LINK_HEADER}`,
    "  Vary: Accept",
    "",
    "/_next/static/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "",
    "/data/*",
    "  Cache-Control: public, max-age=300, must-revalidate",
    "  Access-Control-Allow-Origin: *",
    "",
    "/llms.txt",
    "  Content-Type: text/plain; charset=utf-8",
    `  Content-Signal: ${CONTENT_SIGNAL_DIRECTIVE}`,
    `  Link: ${DISCOVERY_LINK_HEADER}`,
    "  Cache-Control: public, max-age=300, must-revalidate",
    "",
    "/llms-full.txt",
    "  Content-Type: text/plain; charset=utf-8",
    `  Content-Signal: ${CONTENT_SIGNAL_DIRECTIVE}`,
    `  Link: ${DISCOVERY_LINK_HEADER}`,
    "  Cache-Control: public, max-age=300, must-revalidate",
    "",
    "/openapi.json",
    "  Content-Type: application/openapi+json; charset=utf-8",
    "  Access-Control-Allow-Origin: *",
    "  Cache-Control: public, max-age=3600",
    "",
    "/.well-known/api-catalog",
    '  Content-Type: application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"',
    "  Access-Control-Allow-Origin: *",
    "  Cache-Control: public, max-age=3600",
    "",
    "/.well-known/ai-catalog.json",
    "  Content-Type: application/ai-catalog+json; charset=utf-8",
    "  Access-Control-Allow-Origin: *",
    "  Cache-Control: public, max-age=3600",
    "",
    "/.well-known/agent-skills/index.json",
    "  Content-Type: application/json; charset=utf-8",
    "  Access-Control-Allow-Origin: *",
    "  Cache-Control: public, max-age=3600",
    "",
    "/.well-known/agent-skills/*/SKILL.md",
    "  Content-Type: text/markdown; charset=utf-8",
    "  Access-Control-Allow-Origin: *",
    "  Cache-Control: public, max-age=3600",
    "",
    "/mcp/server-card",
    "  Content-Type: application/mcp-server-card+json; charset=utf-8",
    "  Access-Control-Allow-Origin: *",
    "  Cache-Control: public, max-age=3600",
    "",
    "/md/*",
    "  Content-Type: text/markdown; charset=utf-8",
    `  Content-Signal: ${CONTENT_SIGNAL_DIRECTIVE}`,
    "  Cache-Control: public, max-age=300, must-revalidate",
    "",
    "/feed.xml",
    "  Content-Type: application/rss+xml; charset=utf-8",
    "  Cache-Control: public, max-age=300",
    "",
    "/blog/feed.xml",
    "  Content-Type: application/rss+xml; charset=utf-8",
    "  Cache-Control: public, max-age=300",
    "",
    "/zh/feed.xml",
    "  Content-Type: application/rss+xml; charset=utf-8",
    "  Cache-Control: public, max-age=300",
    "",
    "/zh/blog/feed.xml",
    "  Content-Type: application/rss+xml; charset=utf-8",
    "  Cache-Control: public, max-age=300",
    "",
    "/admin",
    "  Cache-Control: no-store, max-age=0",
    "  X-Robots-Tag: noindex, nofollow",
    "",
    "/admin/*",
    "  Cache-Control: no-store, max-age=0",
    "  X-Robots-Tag: noindex, nofollow",
    "",
  ].join("\n");
}

export async function writeAgentReadyStaticFiles(params: {
  publicDir: string;
  siteUrl: string;
  snapshot: AgentSiteSnapshot;
  officialCatalogSha256: string | null;
}): Promise<{ markdownFilesCount: number; skillCount: number }> {
  const { publicDir, siteUrl, snapshot, officialCatalogSha256 } = params;
  const wellKnownDir = path.join(publicDir, ".well-known");
  const skillsDir = path.join(wellKnownDir, "agent-skills");
  const mcpDir = path.join(publicDir, "mcp");
  const dataDir = path.join(publicDir, "data");

  await Promise.all([
    mkdir(wellKnownDir, { recursive: true }),
    mkdir(skillsDir, { recursive: true }),
    mkdir(mcpDir, { recursive: true }),
    mkdir(dataDir, { recursive: true }),
  ]);

  const skillsBundle = buildAgentSkillsBundle(siteUrl);
  const toolsFullPayload: StaticToolsFullPayload = {
    tools: snapshot.toolDetails,
  };
  const benchmarksPayload: StaticBenchmarksPayload = {
    benchmarks: snapshot.benchmarks,
    sha256: officialCatalogSha256,
    generatedAt: snapshot.generatedAt,
  };

  await Promise.all([
    writeFile(path.join(dataDir, "tools-full.json"), JSON.stringify(toolsFullPayload), "utf8"),
    writeFile(path.join(dataDir, "benchmarks.json"), JSON.stringify(benchmarksPayload), "utf8"),
    writeFile(path.join(publicDir, "llms.txt"), renderLlmsTxt(snapshot, siteUrl), "utf8"),
    writeFile(path.join(publicDir, "llms-full.txt"), renderLlmsFullTxt(snapshot, siteUrl), "utf8"),
    writeFile(
      path.join(publicDir, "openapi.json"),
      `${JSON.stringify(buildOpenApiDocument(siteUrl), null, 2)}\n`,
      "utf8",
    ),
    writeFile(
      path.join(wellKnownDir, "api-catalog"),
      `${JSON.stringify(buildApiCatalog(siteUrl), null, 2)}\n`,
      "utf8",
    ),
    writeFile(
      path.join(wellKnownDir, "ai-catalog.json"),
      `${JSON.stringify(buildAiCatalog(siteUrl), null, 2)}\n`,
      "utf8",
    ),
    writeFile(
      path.join(skillsDir, "index.json"),
      `${JSON.stringify(skillsBundle.index, null, 2)}\n`,
      "utf8",
    ),
    writeFile(
      path.join(mcpDir, "server-card"),
      `${JSON.stringify(buildMcpServerCard(siteUrl), null, 2)}\n`,
      "utf8",
    ),
    ...skillsBundle.artifacts.map(async (skill) => {
      const dir = path.join(skillsDir, skill.name);
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, "SKILL.md"), skill.content, "utf8");
    }),
  ]);

  const mirrors = renderAllPageMarkdownMirrors(snapshot, siteUrl);
  const dirs = new Set(mirrors.map((file) => path.dirname(path.join(publicDir, file.relativePath))));
  await Promise.all([...dirs].map((dir) => mkdir(dir, { recursive: true })));
  await Promise.all(
    mirrors.map((file) => writeFile(path.join(publicDir, file.relativePath), file.content, "utf8")),
  );

  return {
    markdownFilesCount: mirrors.length,
    skillCount: skillsBundle.artifacts.length,
  };
}

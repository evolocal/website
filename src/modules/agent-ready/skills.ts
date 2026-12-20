import { INFERYARD_DOWNLOAD_URL, INFERYARD_REPO_URL } from "@/lib/site";
import { sha256HexSync } from "@/modules/community/sha256";
import { DEFAULT_CATALOG_BUNDLE_URL } from "@/modules/community/official-catalog";

import { AGENT_SKILLS_SCHEMA_URL, normalizeSiteUrl } from "./constants";

export interface AgentSkillArtifact {
  name: string;
  type: "skill-md";
  description: string;
  url: string;
  digest: string;
  content: string;
}

export interface AgentSkillsIndexDocument {
  $schema: string;
  skills: Array<{
    name: string;
    type: "skill-md";
    description: string;
    url: string;
    digest: string;
  }>;
}

export interface AgentSkillsBundle {
  index: AgentSkillsIndexDocument;
  artifacts: AgentSkillArtifact[];
}

function sha256Digest(text: string): string {
  return `sha256:${sha256HexSync(new TextEncoder().encode(text))}`;
}

function buildExploreToolsSkill(base: string): Omit<AgentSkillArtifact, "digest"> {
  const name = "explore-local-ai-tools";
  const description =
    "Search and filter EvoLocal Lab's verified local AI tool directory by category, platform, hardware tier, pricing, and open-source license.";
  const content = `---
name: ${name}
description: ${description}
---

# Explore Verified Local AI Tools on EvoLocal Lab

Use this skill when a user asks for software that runs AI models locally or self-hosted (inference engines, desktop chat clients, local RAG, coding assistants, image/audio tools, or learning resources).

## Preferred Access Paths

1. **MCP Server (structured tool calls)**: \`POST ${base}/mcp\`
   - \`list_local_ai_tools\` — filter by \`category\`, \`platform\` (\`macos\`, \`windows\`, \`linux\`, \`docker\`, \`ios\`, \`android\`, \`web\`), \`hardware\` (\`cpu\`, \`gpu\`, \`high-end\`, \`none\`), \`pricing\` (\`open\`, \`free\`, \`freemium\`, \`paid\`), \`open\` (\`true\`/\`false\`), \`q\`, and \`sort\`.
   - \`get_tool_detail\` — fetch full verified summary, highlights, hardware note, license, verified date, and official links by \`slug\`.
2. **Search for Agents (one-shot Markdown)**: \`GET ${base}/.well-known/search?q=<query>\`
3. **Markdown Content Negotiation**: request \`${base}/directory\` or \`${base}/tools/<slug>\` (or \`/zh/tools/<slug>\` for Chinese) with \`Accept: text/markdown\`.
4. **JSON Snapshots**:
   - Compact list + facets: \`GET ${base}/data/tools.json\`
   - Full verified details: \`GET ${base}/data/tools-full.json\`

## Verification Boundary

- Every entry in EvoLocal Lab focuses strictly on local or self-hosted AI workflows (no cloud-only SaaS).
- "Verified" (\`verifiedAt\`) indicates facts were cross-checked against official websites, repositories, or documentation on that date—always link users back to the tool's official URL or repository.
`;
  return {
    name,
    type: "skill-md",
    description,
    url: `/.well-known/agent-skills/${name}/SKILL.md`,
    content,
  };
}

function buildCompareBenchmarksSkill(base: string): Omit<AgentSkillArtifact, "digest"> {
  const name = "compare-local-benchmarks";
  const description =
    "Query InferYard official and community local model benchmarks across GPUs and Apple Silicon, and guide users to run local evaluations.";
  const content = `---
name: ${name}
description: ${description}
---

# Compare Local Model Benchmarks with InferYard & EvoLocal Lab

Use this skill when comparing real-world local LLM performance (pass rate, decode/output tokens per second, latency, peak memory/VRAM) across local hardware and inference engines.

## Data Sources

1. **MCP Tool**: call \`list_benchmarks\` on \`POST ${base}/mcp\` with optional filters \`q\` (model/artifact keyword), \`hardware\`, \`engine\`, \`suite\`, and \`limit\`.
2. **Markdown Leaderboard Overview**: fetch \`${base}/benchmarks\` (or \`${base}/zh/benchmarks\`) with \`Accept: text/markdown\`.
3. **Structured JSON Snapshots**:
   - Website official benchmark snapshot: \`GET ${base}/data/benchmarks.json\`
   - Canonical InferYard R2 catalog bundle: \`GET ${DEFAULT_CATALOG_BUNDLE_URL}\`
4. **Visual Reasoning Gallery (Pelican SVG)**: \`${base}/benchmarks/pelican\` (also supports \`Accept: text/markdown\`).

## Running Local Benchmarks

- InferYard repository: ${INFERYARD_REPO_URL}
- Latest InferYard Studio & CLI releases: ${INFERYARD_DOWNLOAD_URL}
- Users run evaluations locally and may optionally share summary metrics to EvoLocal Lab while keeping full private reports on their own machine.

## Interpretation Notes

- Compare results under matching \`suite\`, \`quantization\`, \`reasoning_mode\`, and \`speed_metric\` (\`decode_tps\` vs \`output_tps\`).
- Check \`peak_mem_bytes\` and \`peak_gpu_mem_bytes\` alongside throughput when recommending models for a user's hardware.
`;
  return {
    name,
    type: "skill-md",
    description,
    url: `/.well-known/agent-skills/${name}/SKILL.md`,
    content,
  };
}

function buildTrackUpdatesSkill(base: string): Omit<AgentSkillArtifact, "digest"> {
  const name = "track-local-ai-updates";
  const description =
    "Read EvoLocal Lab's curated local AI releases, papers, and bilingual technical blog posts via Markdown, JSON, MCP, or RSS.";
  const content = `---
name: ${name}
description: ${description}
---

# Track Local AI Updates & Technical Articles on EvoLocal Lab

Use this skill to retrieve recent open-source local AI releases, papers, and EvoLocal Lab's in-depth technical articles in English or Chinese.

## Endpoints

1. **Site Index & Full Digest**:
   - Overview: \`GET ${base}/llms.txt\`
   - Full single-file digest: \`GET ${base}/llms-full.txt\`
2. **MCP Tools** (\`POST ${base}/mcp\`):
   - \`list_latest_feed\` — filter curated updates by \`type\` (\`release\`, \`blog\`, \`paper\`, \`discussion\`, \`video\`), \`sort\` (\`latest\` or \`score\`), and \`limit\`.
   - \`search_evolocal\` — cross-search tools, blog articles, and curated feed items.
3. **Markdown Pages** (send \`Accept: text/markdown\`):
   - Feed: \`${base}/feed\` (EN) / \`${base}/zh/feed\` (ZH)
   - Blog index & posts: \`${base}/blog\`, \`${base}/blog/<slug>\`, \`${base}/zh/blog/<slug>\`
4. **JSON & RSS Feeds**:
   - Feed JSON: \`GET ${base}/data/feed.json\`
   - Blog JSON: \`GET ${base}/data/blog.json\` (EN) / \`GET ${base}/data/blog.zh.json\` (ZH)
   - RSS XML: \`${base}/feed.xml\`, \`${base}/blog/feed.xml\`, \`${base}/zh/feed.xml\`, \`${base}/zh/blog/feed.xml\`

## Citation Practice

- Always cite the original upstream project/release URL from feed items alongside the EvoLocal Lab reference URL.
`;
  return {
    name,
    type: "skill-md",
    description,
    url: `/.well-known/agent-skills/${name}/SKILL.md`,
    content,
  };
}

export function buildAgentSkillsBundle(siteUrl: string): AgentSkillsBundle {
  const base = normalizeSiteUrl(siteUrl);
  const rawSkills = [
    buildExploreToolsSkill(base),
    buildCompareBenchmarksSkill(base),
    buildTrackUpdatesSkill(base),
  ];

  const artifacts: AgentSkillArtifact[] = rawSkills.map((skill) => ({
    ...skill,
    digest: sha256Digest(skill.content),
  }));

  const index: AgentSkillsIndexDocument = {
    $schema: AGENT_SKILLS_SCHEMA_URL,
    skills: artifacts.map(({ name, type, description, url, digest }) => ({
      name,
      type,
      description,
      url,
      digest,
    })),
  };

  return { index, artifacts };
}

export function getAgentSkillArtifact(siteUrl: string, name: string): AgentSkillArtifact | null {
  const { artifacts } = buildAgentSkillsBundle(siteUrl);
  return artifacts.find((skill) => skill.name === name) ?? null;
}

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

1. **MCP Tool**: call \`list_benchmarks\` on \`POST ${base}/mcp\` with optional filters \`query\` (model/artifact keyword), \`hardware\`, \`engine\`, \`suite\`, and \`limit\`.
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

- Treat \`zh-core\` pass rate as a proxy for Chinese instruction reliability (instruction following, extraction, grounded Q&A, math, classification, and structured output), not a catch-all "model quality" score. Check workload-specific suites (\`zh-vision\`, \`zh-os-ops\`, \`agent-interaction\`) for multimodal, OS operations, and long-context coding-agent workloads.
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

function buildBenchmarkAndSubmitSkill(base: string): Omit<AgentSkillArtifact, "digest"> {
  const name = "benchmark-and-submit-model";
  const description =
    "Install or launch InferYard CLI/Studio, run a compliant formal local model benchmark with recorded launch arguments, and upload verified results to the EvoLocal Lab community leaderboard.";
  const content = `---
name: ${name}
description: ${description}
---

# Benchmark a Local Model & Submit Results to EvoLocal Lab

Use this skill when a user wants to install InferYard CLI/Studio, benchmark their own local LLM according to EvoLocal Lab's reproducibility rules, and publish the verified summary (including sanitized launch command and parameters) to the community leaderboard.

## 1. Check, Upgrade, or Install InferYard CLI / Studio

First check whether \`inferyard\` is already installed and whether it is managed by Studio or standalone:

\`\`\`sh
inferyard --version && inferyard doctor
\`\`\`

- **Already installed (older version)**:
  - Always make sure the CLI is up to date so \`launch_config\` (launch command and parameters) is included in community submissions.
  - **Standalone CLI**: run \`inferyard update\` before benchmarking.
  - **Studio-managed CLI** (reported by \`inferyard doctor\`): update InferYard Studio from the app or ${INFERYARD_DOWNLOAD_URL} — do **not** overwrite a Studio-managed CLI with a separate standalone copy.
  - You can verify support during \`inferyard submit --run <run_dir> --dry-run\`: confirm the preview JSON contains \`launch_config\`.

If not installed:

- **macOS / Linux (standalone CLI, auto-detects Studio if present)**:
  \`\`\`sh
  curl -fsSL https://updates.evolocal.ai/install.sh | sh
  \`\`\`
- **Windows x64 (PowerShell)**:
  \`\`\`powershell
  irm https://updates.evolocal.ai/install.ps1 | iex
  \`\`\`
- **Desktop GUI (InferYard Studio, bundles matching CLI)**: ${INFERYARD_DOWNLOAD_URL}
- **Direct launch from leaderboard**: clicking **Launch in InferYard** on \`${base}/benchmarks\` opens \`inferyard://launch?...\` in InferYard Studio with the model and parameters prefilled.

## 2. Prepare a Compliant Benchmark Workspace

1. Initialize an isolated workspace, run hardware preflight, and inspect bundle-based suites:
   \`\`\`sh
   inferyard init --out ./ws
   inferyard device-check --out ./ws/device
   inferyard bundles list
   \`\`\`
   Supported bundle-based community leaderboard suites (from \`inferyard bundles list\` — each suite declares \`predicts_workload\` for the real workload it targets):
   - \`zh-core\` (default, 120 deterministic tasks — proxy for Chinese instruction reliability, not overall model quality; predicts everyday Chinese instruction execution, extraction, grounded Q&A, and schema-bound JSON pipelines)
   - \`zh-smoke\` (24 lightweight tasks — predicts basic runtime, chat-template, and scorer plumbing health only)
   - \`zh-os-ops\` (30 cross-platform tool-calling & safety tasks — predicts local DevOps/sysadmin terminal troubleshooting and safety defense)
   - \`zh-vision\` (30 Chinese multimodal tasks — predicts local multimodal document OCR, chart reading, layout parsing, spatial grounding, and dev screenshot comparison)
   - \`zh-svg-pelican\` (unscored SVG gallery — qualitative preview of one-shot SVG generation, not a quantitative predictor)

   Long-context agent interaction benchmark (dedicated runner, separate from \`inferyard bundles list\`):
   - \`agent-interaction\`: run via \`inferyard agent-bench run\` (128K–256K long-context agent interaction; built-in drivers: \`dima\`, \`codex\`; example external extensions: \`pi\`, \`dsh\` — predicts real local coding-agent multi-turn repo debugging and KV cache reuse).
2. Prepare the serving plan and candidate config directory so exact launch parameters (\`engine.startup_args\`, \`context_size\`) are frozen into evidence:
   \`\`\`sh
   inferyard serve prepare --model <model_path> --engine <engine_path> --context-size 8192 --out ./ws/serve
   inferyard config create --model <model_path> --engine <engine_path> --results ./ws/results --context-size 8192 --bundle zh-core --out ./ws/candidate
   \`\`\`
3. Start the local model server using \`./ws/serve/serve-plan.json\`, then bind the live loopback endpoint and PID:
   \`\`\`sh
   inferyard config bind --candidate ./ws/candidate/candidate.toml --pid <server_pid> --endpoint http://127.0.0.1:<port> --out ./ws/bound
   \`\`\`

## 3. Run a Formal Benchmark (Reproducibility Rules)

Run the sealed formal evaluation:

\`\`\`sh
inferyard run --config ./ws/bound/config.toml
\`\`\`

Strict project rules for leaderboard eligibility:
- **Do NOT pass \`--diagnostic\`**: diagnostic runs are rejected by community submission.
- **Do NOT edit evidence files or \`manifest.json\`**: every submission is verified against its sealed SHA-256 manifest digest.
- **Never include credentials in launch args**: flags like \`--api-key\`, \`--hf-token\`, or \`sk-*\` tokens are rejected; local file paths are automatically redacted to \`<model>\` in \`launch_config\`.

## 4. Sign In, Dry-Run, and Upload to Community Leaderboard

1. Authenticate with GitHub (if not already signed in):
   \`\`\`sh
   inferyard auth status
   inferyard auth login
   \`\`\`
2. Preview the exact payload before uploading (verify \`artifact_id\`, \`hardware_label\`, \`pass_rate\`, \`speed_tps\`, and sanitized \`launch_config\`):
   \`\`\`sh
   inferyard submit --run <run_dir> --dry-run
   \`\`\`
3. Publish to the community leaderboard (\`--visibility public\` or \`anonymous\`, optional \`--note\` up to 280 chars):
   \`\`\`sh
   inferyard submit --run <run_dir> --visibility public
   \`\`\`

## 5. After Submission

- Manage visibility, notes, or withdrawals at \`${base}/me\`.
- Approved runs appear on \`${base}/benchmarks\`; top-performing runs with valid \`launch_config\` are automatically promoted as the recommended launch configuration for matching hardware and engine groups.
- Repository & docs: ${INFERYARD_REPO_URL}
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
    buildBenchmarkAndSubmitSkill(base),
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

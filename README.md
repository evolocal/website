<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/images/brand/evolocal-mark-dark.svg" />
    <img src="public/images/brand/evolocal-mark-light.svg" alt="EvoLocal Lab" width="112" height="112" />
  </picture>
  <h1>EvoLocal Lab</h1>
  <p>
    <strong>Run AI on your own hardware.</strong><br/>
    A bilingual Local AI community for verified tools, real-world model benchmarks, and open-source updates.
  </p>
  <p>
    <a href="https://evolocal.ai"><strong>Visit evolocal.ai</strong></a>
    &nbsp;·&nbsp;
    <a href="https://evolocal.ai/directory">Directory</a>
    &nbsp;·&nbsp;
    <a href="https://evolocal.ai/benchmarks">Benchmarks</a>
    &nbsp;·&nbsp;
    <a href="https://github.com/evolocal/inferyard">InferYard</a>
    &nbsp;·&nbsp;
    <a href="README.zh-CN.md">简体中文</a>
  </p>
</div>

Bilingual Local AI site at [evolocal.ai](https://evolocal.ai) (English default at `/`; Simplified Chinese at [`/zh`](https://evolocal.ai/zh)). Guides, comparisons, and benchmark summaries stay concise here while linking back to official sites, repositories, and source articles.

## What's on the site

- **Tool directory (`/directory`, `/zh/directory`):** 88 curated local AI tools across 8 categories—Inference runtimes, Chat clients, RAG & knowledge bases, Agents & coding tools, Image generation, Audio & video, Open models, and Resources. Filter by category, platform, hardware tier, pricing, and open-source status; every entry is verified against official sites, repositories, and docs with a verification date.
- **Benchmarks & Pelican Gallery (`/benchmarks`, `/benchmarks/pelican`):** Aggregates [InferYard](https://github.com/evolocal/inferyard) official baselines (served from the R2 catalog) and community benchmark runs (cached via the `public-benchmarks` Supabase Edge Function), alongside the `zh-svg-pelican` visual reasoning gallery. The homepage [InferYard section](https://evolocal.ai/#inferyard) (Chinese: [evolocal.ai/zh#inferyard](https://evolocal.ai/zh#inferyard)) covers hardware-aware recommendations, multi-engine inference, and Magpie plugin integration, with OS-aware downloads for Studio (bundled with the matching `inferyard` CLI) via the R2 manifest and automatic GitHub Releases fallback.
- **Technical blog (`/blog`, `/zh/blog`):** 5 original bilingual articles on local AI hardware math, formats, engines, and tuning, with table-of-contents navigation and RSS feeds (`/blog/feed.xml`, `/zh/blog/feed.xml`).
- **Latest feed (`/feed`, `/zh/feed`):** Curated updates from 31 whitelisted sources (official blogs, GitHub releases, papers, and community discussions), published via whitelist rules or review, filterable by source and type, with bilingual RSS feeds (`/feed.xml`, `/zh/feed.xml`).
- **Search & about (`/search`, `/about`):** Live search across tools, blog posts, and feed items. `/about` documents inclusion criteria, verification boundaries, and partner communities.
- **Community accounts & feedback (`/me`, `/u`, `/feedback`):** Sign in with GitHub via Supabase Auth to manage InferYard benchmark submissions and feedback status under `/me`, share public contributor profiles at `/u`, and submit bug reports or feature requests with screenshots at `/feedback`.
- **Admin console (`/admin`):** Authenticated via Supabase GitHub OAuth and the `admin_github_accounts` allowlist through the `admin-api` Edge Function to review pending feed items and community benchmarks, triage feedback tickets (`/admin/feedback`), inspect ingest runs (`/admin/runs`), and maintain tools and sources.

## Agent & machine-readable interfaces

Both dynamic mode and Cloudflare static deployment (`worker/index.ts`) implement AgentReady standards:

- **Markdown content negotiation:** Public routes return compact Markdown when requested with `Accept: text/markdown` or a `.md` path suffix.
- **Streamable HTTP MCP (`POST /mcp`) & WebMCP:** Exposes read-only MCP tools (site search, directory filtering, tool details, benchmarks, and feed queries) plus in-browser WebMCP tool registration; server metadata is served at `/mcp/server-card`.
- **Discovery & public snapshots:** Serves `/llms.txt`, `/llms-full.txt`, `/openapi.json`, `/.well-known/*` (agent search, catalogs, and agent skills), and public JSON snapshots under `/data/*.json`.

## Editorial principles

- **Local AI only:** Covers tools and content that run locally or self-hosted; excludes cloud-only services.
- **Quality over volume:** Lists actively maintained projects with verifiable facts rather than padding counts.
- **Curated guides, not mirrors:** Provides bilingual summaries and comparisons while always linking back to official sites, repos, and originals.
- **Explicit verification boundary:** "Verified" means facts were checked against official sources on the recorded date, not manual editorial sign-off.
- Users can opt in from **InferYard** to share benchmark summaries while keeping full reports local.
- **Feed items** come from whitelisted sources, receive AI triage and bilingual summaries, and can be reviewed or removed in `/admin`.
- Supports English and Simplified Chinese, light and dark themes, and desktop and mobile layouts.

## Local development & builds

Requires Node.js 24 (no Docker needed; ships with embedded local Postgres):

```bash
npm install
cp .env.example .env.local
npm run db:start        # Terminal 1: start embedded local Postgres
npm run db:migrate      # Terminal 2: apply database schema
npm run db:seed         # Import built-in tools and feed sources
npm run dev             # Open http://localhost:3000
```

Common build and verification commands:

```bash
npm run build:static    # Static export + Cloudflare Edge Worker bundle (.cloudflare/output/v1/)
npm run typecheck && npm run lint && npm run lint:arch && npm run test
```

Signing in to `/admin` or enabling community accounts and feedback requires `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (GitHub OAuth) in `.env.local`. See [.env.example](.env.example) and [package.json](package.json) for ingestion, deployment, and remaining environment variables.

## Documentation

| Topic | Link |
| --- | --- |
| Century maintenance charter | [MAINTENANCE.md](MAINTENANCE.md) |
| Network & deployment topology | [topology/topology.json](topology/topology.json) |
| Editorial design philosophy | [DESIGN.md](DESIGN.md) |
| Contributing & AI policy | [CONTRIBUTING.md](CONTRIBUTING.md) |
| Coding-agent charter & safety boundaries | [AGENTS.md](AGENTS.md) |

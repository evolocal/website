<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

---

# Repository Guidelines for Coding Agents

> Keep the `<!-- BEGIN:nextjs-agent-rules -->` block above intact. Before proposing or implementing non-trivial changes, read [DESIGN.md](DESIGN.md) and [README.md](README.md).

## Project Snapshot

**Local AI Club** is a Chinese-language Local AI vertical site built with Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, PostgreSQL, Drizzle ORM, Zod, and Vitest.

The repository runs in **two modes** from the same codebase:

1. **Dynamic mode (`npm run dev`, `npm run build` / `standalone`)**: Next.js 16 Cache Components (`cacheComponents: true`), PostgreSQL full-text search, and `/admin` management console.
2. **Static export mode (`npm run build:static`, `STATIC_EXPORT=1`)**: Exports public HTML + `out/data/*.json` + `feed.xml` / `sitemap.xml` / `robots.txt` / `_headers` for Cloudflare Workers Static Assets (`wrangler.jsonc`), without `/admin` or `/api`.

## Architecture Invariants

### Dynamic Mode (Next.js 16 Cache Components)

- **Keep `next build` database-free**: Every Server Component that reads PostgreSQL must sit inside `<Suspense>` and call `await atRequestTime()` from `src/lib/request-time.ts` (or read `params` / `searchParams`) before querying.
- **Query through cached entrypoints**: Public data reads go through `"use cache"` functions in `src/modules/content/queries.ts`. Invalidate with `updateTag` in admin Server Actions (`src/app/admin/actions.ts`) and `revalidateTag` in cron ingest (`src/app/api/cron/ingest/route.ts`).
- **Never call `connection()` in `generateMetadata`**: Root/page metadata shells are prerendered; database-dependent metadata or runtime-only values belong in the page body or route-specific `generateMetadata` with cached queries.
- **Guard client-only values in layouts**: Do not read `usePathname()` or resolved theme before mount in layout components; use `useMounted()` from `src/lib/mounted.ts`.
- **Auth on every admin entrypoint**: Next.js App Router layouts do not re-run on soft navigation and do not protect Server Actions. Every admin page and exported mutating Server Action must call `requireAdmin()` first.

### Static Export Mode (`STATIC_EXPORT=1`)

- **Maintain parity between dynamic and static public views**: Changes to filtering, sorting, pagination, facets, or search on `/directory`, `/feed`, or `/search` must update both server pages and client static views (`src/components/site/static-directory-view.tsx`, `static-feed-view.tsx`, `static-search-view.tsx`, `src/modules/static/client-query.ts`, `export-data.ts`).
- **Keep `stripUseCacheDirectives` in sync**: `scripts/build-static.ts` copies the repo to `.static-stage/` and regex-strips `next/cache` imports, `"use cache";`, `cacheLife(...)`, and `cacheTag(...)` from `src/modules/content/queries.ts`. If you change how caching directives are written in `queries.ts`, update `scripts/build-static.ts` accordingly.
- **Respect Supabase connection & session-lock limits**: `src/db/client.ts` defaults to `max: 5` (dynamic) / `max: 1` (`STATIC_EXPORT=1`, paired with `experimental.cpus: 3` and `staticGenerationMaxConcurrency: 2` in `next.config.ts`) plus `connectionTimeoutMillis`, `statement_timeout`, `lock_timeout`, and `idle_in_transaction_session_timeout` — avoid overriding `DB_POOL_MAX` upward during static builds to stay within Supabase free-tier Session Pooler limits (15 connections). Always use the IPv4 Session Pooler (`5432`), never the `6543` Transaction Pooler, because `src/db/migrate.ts` and `src/modules/ingest/lock.ts` rely on Postgres session-level advisory locks.
- **Keep `useSearchParams()` isolated**: In static client views, read query params via `src/components/ui/search-params-sync.tsx` (wrapped in its own `<Suspense fallback={null}>`) so the prerendered HTML preserves default content instead of falling back to a skeleton.

### Database Operations & Supabase Best Practices

- **No ad-hoc production delete/update scripts**: Never sync or prune seed data with one-off `psql` commands or raw `new Client()` snippets that bypass `src/db/client.ts` timeouts. Always use `npm run db:seed`:
  1. Preview first (read-only, zero locks): `npm run db:seed -- --update --prune --dry-run`
  2. Verify the listed `added` / `pruned` slugs (ensure no manual `/admin`-only tools are accidentally pruned), then execute atomically: `npm run db:seed -- --update --prune`
- **Keep transactions short and pure-SQL**: Perform all file I/O, network requests, and Zod validation before opening `db.transaction(...)`; never hold a Supabase Session Pooler connection open while reading disk or calling external APIs.
- **Verify after every database mutation**: Every CLI sync or schema migration must finish with a read-only verification query confirming row counts and expected state (built into `src/modules/content/seed-runner.ts`).
- **Separate DML from DDL**: Seed content updates use idempotent `npm run db:seed` (`INSERT ... ON CONFLICT DO UPDATE` + optional `--prune`), never schema migration files. Schema changes (DDL) live in `src/db/schema.ts`, generated via `npm run db:generate` into `drizzle/`, and applied via `npm run db:migrate`.
- **RLS & privilege hygiene**: Every table in `public` must enable `.enableRLS()` and follow least privilege — revoke `anon`/`authenticated` table & sequence grants for server-only tables; for client-accessible tables use explicit `TO authenticated` / `TO anon` with ownership predicates in both `USING` and `WITH CHECK` (never `auth.role()` or `user_metadata` for authorization); use `security_invoker = true` on views and avoid `SECURITY DEFINER` in `public` unless strictly justified and guarded.

## Single Sources of Truth

| Concern | Authoritative File(s) | Follow-up After Editing |
|---|---|---|
| Site name & public URL | `src/lib/site.ts` | Rebuild static/standalone bundle if `SITE_URL` changes |
| Database schema | `src/db/schema.ts` | Run `npm run db:generate` and verify migration |
| Content contracts & schemas | `src/modules/content/contracts.ts`, `schemas.ts`, `seed-schema.ts` | Keep seed files and admin forms aligned |
| Seed content | `content/seed/tools/*.json`, `topics/*.md`, `sources.json` | Preview with `npm run db:seed -- --update --prune --dry-run`, then run `npm run db:seed -- --update --prune` (or `--update` without pruning) |
| Unlisted / archived tool labels | `src/modules/content/unlisted-names.ts` | Used when rendering `[[tool:slug]]` for tools not in directory |
| Ingest relevance lexicon | `src/modules/ingest/lexicon.ts` | Run `npm run test` |
| Design tokens & rules | `src/app/globals.css`, `DESIGN.md` | Keep tokens and component styles aligned |
| Deployment & toolchain | `wrangler.jsonc`, `mise.toml`, `.github/workflows/` | Keep CI workflows consistent with `wrangler.jsonc` |

## UI & Code Conventions

- **Follow `DESIGN.md` rules strictly**:
  - Square corners everywhere (`0` radius); only `VerifyStamp`, 7px active filter dot, and 44px `ThemeToggle` hit target are circular.
  - Zero box shadows, zero italics (`em`/`i` are upright), single accent family (`seal`).
  - Never hardcode `#000`, `#fff`, or theme-specific literal colors in components; use CSS variables defined in `src/app/globals.css`.
  - Keep public copy strictly to “核实” + date; never claim “人工签审” / “审核人”.
- **Keep comments minimal and high-signal**: Write self-explanatory code. Do not add comments that restate code, file banners, section dividers, or narration. Keep comments only for non-obvious framework, platform, security, or browser constraints that code alone cannot express.
- **Keep files focused**: Split large modules rather than letting individual source files grow past ~500 lines.
- **Database schema defaults**: New tables in `src/db/schema.ts` must enable `.enableRLS()`, use `bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey()`, add `CHECK` constraints for enum-like `text` columns, and revoke `anon`/`authenticated` table & sequence privileges in the migration SQL (see `drizzle/0001_harden_rls_constraints_and_indexes.sql`). Existing tables retain `serial` PKs for compatibility.

## Verification & Safety Boundaries

Run checks matching the scope of your changes before finishing:

- **Every code change**: `npm run typecheck`, `npm run lint`, `npm run test`.
- **Route, layout, cache, or Next.js config changes**: also run `npm run build` (requires no database).
- **Static export, client static views, or Cloudflare config changes**: run `npm run build:static` when a local Postgres/Supabase database is available, or report clearly if skipped.

Never perform irreversible or external operations without explicit user confirmation: production `wrangler deploy`, mutating or resetting a remote production database, force-pushing shared branches, or modifying live secrets.

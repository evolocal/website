<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Agent Charter

Read these authoritative documents before changing the repository:

- [MAINTENANCE.md](MAINTENANCE.md) — Century-scale maintenance laws (zero doc-code intersection, zero source comments, tests as law, executable topology, anti-entropy durability).
- [DESIGN.md](DESIGN.md) — Editorial design philosophy and non-negotiable aesthetic principles.
- [CONTRIBUTING.md](CONTRIBUTING.md) — Contribution workflow, bilingual parity rules, and mandatory AI disclosure policy.
- [topology/topology.json](topology/topology.json) — Machine-validated network, deployment, and cross-repository contract manifest (schema: [topology/topology.schema.json](topology/topology.schema.json)).

## Communication & Scope

- Communicate in Simplified Chinese by default unless the user writes in another language.
- Treat executable code, schemas, manifests, and automated tests as the single source of truth for technical behavior and engineering rules.
- For AI-assisted PRs, follow [CONTRIBUTING.md](CONTRIBUTING.md) and keep the required `AI Disclosure` section in [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md) (exact tool and model version, scope of use, and human line-by-line review confirmation).
- Keep the Next.js rules block at the top of this file intact.

## Human-Only Safety Boundaries

Never perform these irreversible or external actions without explicit human confirmation:

- Deploying to production hosting or modifying live secrets.
- Mutating, pruning, or resetting remote production databases.
- Force-pushing or rewriting shared Git history.
- Publishing externally or cutting releases outside an explicitly authorized release flow.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

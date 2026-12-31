# Contributing

All contributions follow the Century Standard defined in [MAINTENANCE.md](MAINTENANCE.md) and shared agent rules in [AGENTS.md](AGENTS.md).

## Source of Truth

- Behavior, contracts, task entrypoints, and deployment topology live in code, JSON Schemas, [package.json](package.json), [topology/topology.json](topology/topology.json), and automated tests rather than duplicated prose.
- Editorial design philosophy and aesthetic rules live in [DESIGN.md](DESIGN.md).

## Content, Localization, and Documentation

- Preserve bilingual English and Simplified Chinese parity across pages, editorial copy, metadata, and user-facing guides ([README.md](README.md), [README.zh-CN.md](README.zh-CN.md)).
- Keep all directory, benchmark, and feed claims verifiable against official sources; never fabricate benchmark numbers, verification dates, or unverified claims.
- Keep relative Markdown links valid and avoid mirroring source paths, commands, CSS values, or schema details inside governance prose.

## AI-Assisted Contributions

- AI-assisted contributions are welcome when disclosed transparently. Keep the `AI Disclosure` section in [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md), name the exact tool and model version, state what AI was used for, or write `None` when no AI was used.
- Before modifying code or content, coding agents must read [AGENTS.md](AGENTS.md), [MAINTENANCE.md](MAINTENANCE.md), and [DESIGN.md](DESIGN.md), follow all repository invariants, and never remove or dilute the PR disclosure template.
- A human contributor must read every changed line, run real local verification, and be able to explain and maintain the change. Unreviewed or unverified AI-generated pull requests may be closed without review.
- Report only checks and environments actually tested; never fabricate verification results or checkboxes.

## Verification and Review

- Develop on a dedicated branch and run the repository verification scripts defined in [package.json](package.json) before opening a pull request.
- Complete [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md) before requesting review or merge.

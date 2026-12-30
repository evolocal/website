# Maintenance Charter (Century Standard)

## 1. System Mandate

This repository delivers the EvoLocal Lab public community website: a curated directory of verified local AI tools, cross-hardware real-world benchmark leaderboards integrated with InferYard, bilingual editorial publishing, and machine-readable discovery endpoints. Every public capability must remain fast, verifiable, accessible, and reproducible on static edge hosting backed by managed database and edge API services.

## 2. Century-Scale Maintenance Laws

This repository is engineered for a 100-year maintenance horizon. Every change must satisfy all five laws:

1. **Zero Doc-Code Intersection**: Source code, schemas, configuration manifests, and automated tests are the sole source of truth for *what* the system does and *how* it works. Prose documentation expresses only *why* the system exists, product requirements, aesthetic philosophy ([DESIGN.md](DESIGN.md)), and governance principles. Never mirror file paths, pixel values, colors, ports, schemas, commands, or implementation steps in prose.
2. **Zero Source Comments**: Code must explain itself through clear naming, explicit types, and small cohesive units. Human comments and lint-suppression comments are prohibited in source code. Only executable interpreter directives required by the operating system (such as a first-line script shebang) are permitted. Generated immutable database migration ledgers are frozen historical records and must never be edited retroactively.
3. **Tests as Law**: Every engineering convention, architectural dependency boundary, security invariant, bilingual parity requirement, design constraint, file-size budget, and workflow invariant must be enforced by automated tests. Rules that exist only in prose are treated as unenforced and invalid.
4. **Executable Topology**: Network topology, runtime boundaries, authentication models, deployment modes, and cross-repository contracts live in machine-validated structured manifests ([topology/topology.json](topology/topology.json) validated by [topology/topology.schema.json](topology/topology.schema.json)) and are continuously cross-checked by tests against real code and deployment configurations.
5. **Anti-Entropy Durability**:
   - **Open durable formats**: Prefer plain UTF-8 text, standard JSON Schema, standard SQL, and statically typed mainstream languages without proprietary tool lock-in.
   - **Single owner, single mechanism**: Each state domain has one authoritative owner and one code path. When an interface or design evolves, migrate all call sites in the same change and delete obsolete compatibility shells.
   - **Explicit boundaries, loud failures**: Validate all external inputs at system boundaries, version external contracts explicitly, never swallow errors silently, and never fabricate missing measurements.
   - **Bounded file complexity**: New source files must stay concise (at most 500 lines). Any legacy file above the cap is governed by a monotonically shrinking test ratchet and may never grow.
   - **Self-contained verification**: A clean checkout must be able to verify code correctness, architectural boundaries, design invariants, zero-comment compliance, doc-code separation, and topology parity through the repository's standard automated test suite.

## 3. Human-Only Governance Boundaries

Irreversible or external actions require explicit human authorization before execution:

- Deploying to production hosting or mutating production databases and secrets.
- Deleting production data or rewriting shared Git history.
- Publishing externally or messaging external users on behalf of the project.
- Merging pull requests or cutting releases outside an explicitly authorized release flow.

All routine changes are developed on dedicated branches and verified locally before review.

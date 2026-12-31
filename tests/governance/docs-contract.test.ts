import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

const REQUIRED_DOCS = [
  "MAINTENANCE.md",
  "AGENTS.md",
  "DESIGN.md",
  "CONTRIBUTING.md",
  ".github/PULL_REQUEST_TEMPLATE.md",
  "topology/topology.json",
  "topology/topology.schema.json",
] as const;

const LINK_CHECK_DOCS = [
  "MAINTENANCE.md",
  "AGENTS.md",
  "DESIGN.md",
  "CONTRIBUTING.md",
  "README.md",
  "README.zh-CN.md",
] as const;

const NEXTJS_BEGIN = "<!-- BEGIN:nextjs-agent-rules -->";
const NEXTJS_END = "<!-- END:nextjs-agent-rules -->";

const LEAKAGE_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: "hex color", re: /#[0-9a-fA-F]{3,8}\b/ },
  { label: "CSS measurement", re: /\b\d+(?:\.\d+)?(?:px|rem|em|ms|vw|ch)\b/ },
  { label: "source code path", re: /\b(?:src|tests|scripts|worker|supabase|drizzle|content)\// },
  { label: "SQL statement", re: /\b(?:SELECT|INSERT|CREATE\s+TABLE)\s+/i },
  { label: "npm run command", re: /\bnpm\s+run\b/ },
];

function stripNextJsManagedBlock(markdown: string): string {
  const start = markdown.indexOf(NEXTJS_BEGIN);
  const end = markdown.indexOf(NEXTJS_END);
  if (start === -1 || end === -1 || end < start) return markdown;
  return `${markdown.slice(0, start)}\n${markdown.slice(end + NEXTJS_END.length)}`;
}

function stripFencedCodeBlocks(markdown: string): string {
  return markdown.replace(/```[\s\S]*?```/g, "");
}

function extractRelativeMarkdownLinks(markdown: string): string[] {
  const clean = stripFencedCodeBlocks(markdown);
  const targets: string[] = [];
  for (const match of clean.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
    const rawTarget = match[1]!.trim().split(/\s+/)[0] ?? "";
    if (
      !rawTarget ||
      rawTarget.startsWith("#") ||
      rawTarget.startsWith("http://") ||
      rawTarget.startsWith("https://") ||
      rawTarget.startsWith("mailto:")
    ) {
      continue;
    }
    const cleanPath = rawTarget.split("#")[0]!.split("?")[0]!;
    if (cleanPath) targets.push(cleanPath);
  }
  return targets;
}

function countLines(text: string): number {
  const trimmed = text.endsWith("\n") ? text.slice(0, -1) : text;
  return trimmed.length === 0 ? 0 : trimmed.split("\n").length;
}

describe("documentation zero-intersection and link contract", () => {
  it("keeps all required governance, design, and topology files present", () => {
    for (const rel of REQUIRED_DOCS) {
      expect(existsSync(path.join(ROOT, rel)), `missing ${rel}`).toBe(true);
    }
  });

  it("preserves the Next.js managed rules block in AGENTS.md", () => {
    const agentsMd = readFileSync(path.join(ROOT, "AGENTS.md"), "utf8");
    const beginIdx = agentsMd.indexOf(NEXTJS_BEGIN);
    const endIdx = agentsMd.indexOf(NEXTJS_END);
    expect(beginIdx).toBeGreaterThanOrEqual(0);
    expect(endIdx).toBeGreaterThan(beginIdx);
    const blockBody = agentsMd.slice(beginIdx + NEXTJS_BEGIN.length, endIdx).trim();
    expect(blockBody.length).toBeGreaterThan(0);
  });

  it("enforces zero doc-code intersection and compact line budgets on MAINTENANCE.md, AGENTS.md, DESIGN.md, and CONTRIBUTING.md", () => {
    const specs: ReadonlyArray<{ file: string; maxLines: number; stripManaged?: boolean }> = [
      { file: "MAINTENANCE.md", maxLines: 80 },
      { file: "AGENTS.md", maxLines: 50, stripManaged: true },
      { file: "DESIGN.md", maxLines: 80 },
      { file: "CONTRIBUTING.md", maxLines: 45 },
    ];

    const violations: string[] = [];

    for (const spec of specs) {
      const raw = readFileSync(path.join(ROOT, spec.file), "utf8");
      const totalLines = countLines(raw);
      expect(totalLines, `${spec.file} exceeds ${spec.maxLines} lines`).toBeLessThanOrEqual(
        spec.maxLines,
      );

      const inspected = spec.stripManaged ? stripNextJsManagedBlock(raw) : raw;
      const lines = inspected.split("\n");
      lines.forEach((line, idx) => {
        for (const pattern of LEAKAGE_PATTERNS) {
          const match = pattern.re.exec(line);
          if (match) {
            violations.push(`${spec.file}:${idx + 1} [${pattern.label}] -> ${match[0]}`);
          }
        }
      });
    }

    expect(violations).toEqual([]);
  });

  it("ensures all relative Markdown links resolve to existing files on disk", () => {
    const broken: string[] = [];

    for (const rel of LINK_CHECK_DOCS) {
      const filePath = path.join(ROOT, rel);
      const dir = path.dirname(filePath);
      const links = extractRelativeMarkdownLinks(readFileSync(filePath, "utf8"));
      for (const target of links) {
        const resolved = path.resolve(dir, target);
        if (!existsSync(resolved)) {
          broken.push(`${rel} -> ${target}`);
        }
      }
    }

    expect(broken).toEqual([]);
  });

  it("enforces the AI contribution and PR disclosure contract", () => {
    const contributing = readFileSync(path.join(ROOT, "CONTRIBUTING.md"), "utf8");
    for (const marker of [
      "## AI-Assisted Contributions",
      ".github/PULL_REQUEST_TEMPLATE.md",
      "AI Disclosure",
    ]) {
      expect(contributing, `CONTRIBUTING.md missing ${marker}`).toContain(marker);
    }

    const prTemplate = readFileSync(
      path.join(ROOT, ".github", "PULL_REQUEST_TEMPLATE.md"),
      "utf8",
    );
    for (const marker of [
      "Never remove the AI disclosure",
      "## AI Disclosure",
      "- Tool and model:",
      "- Used for:",
      "- [ ] A human read every line of this change and can explain it.",
    ]) {
      expect(prTemplate, `.github/PULL_REQUEST_TEMPLATE.md missing ${marker}`).toContain(marker);
    }
  });
});

import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { TOOL_CATEGORY_IDS } from "../src/modules/content/contracts";
import { seedToolSchema } from "../src/modules/content/seed-schema";

const DEFAULT_DRAFTS_DIR = "content/seed/drafts";
const DEFAULT_TOOLS_OUT_DIR = "content/seed/tools";

const TOOL_FILE = /^tools\.([a-z-]+)\.json$/;
const MAX_ISSUES_SHOWN = 4;
const MAX_SINGLE_FILE_BYTES = 11_000;
const MAX_SHARD_BYTES = 9_500;

interface Rejected {
  index: number;
  slug: string;
  issues: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function writeCategoryToolFiles(
  toolsOutDir: string,
  category: string,
  tools: readonly unknown[],
): string[] {
  const existingPattern = new RegExp(`^${category}(?:-\\d+)?\\.json$`);
  for (const name of readdirSync(toolsOutDir)) {
    if (existingPattern.test(name)) unlinkSync(join(toolsOutDir, name));
  }

  const single = `${JSON.stringify({ tools }, null, 2)}\n`;
  if (Buffer.byteLength(single, "utf8") <= MAX_SINGLE_FILE_BYTES) {
    const fileName = `${category}.json`;
    writeFileSync(join(toolsOutDir, fileName), single, "utf8");
    return [fileName];
  }

  const shards: unknown[][] = [];
  let current: unknown[] = [];
  for (const tool of tools) {
    const next = [...current, tool];
    const nextBytes = Buffer.byteLength(`${JSON.stringify({ tools: next }, null, 2)}\n`, "utf8");
    if (current.length > 0 && nextBytes > MAX_SHARD_BYTES) {
      shards.push(current);
      current = [tool];
    } else {
      current = next;
    }
  }
  if (current.length > 0) shards.push(current);

  return shards.map((shard, index) => {
    const fileName = `${category}-${index + 1}.json`;
    writeFileSync(join(toolsOutDir, fileName), `${JSON.stringify({ tools: shard }, null, 2)}\n`, "utf8");
    return fileName;
  });
}

export function importTools(
  draftsDir = DEFAULT_DRAFTS_DIR,
  toolsOutDir = DEFAULT_TOOLS_OUT_DIR,
): { accepted: number; rejected: number; writtenFiles: string[] } {
  let accepted = 0;
  let rejected = 0;
  const writtenFiles: string[] = [];

  for (const file of readdirSync(draftsDir).filter((name) => TOOL_FILE.test(name)).sort()) {
    const categoryFromFile = TOOL_FILE.exec(file)?.[1] ?? "";
    let data: unknown;
    try {
      data = JSON.parse(readFileSync(join(draftsDir, file), "utf8"));
    } catch (error) {
      console.error(`${file}: 不是合法的 JSON（${error instanceof Error ? error.message : String(error)}）`);
      continue;
    }

    const fileCategory = isRecord(data) && typeof data.category === "string" ? data.category : categoryFromFile;
    if (!(TOOL_CATEGORY_IDS as readonly string[]).includes(fileCategory)) {
      console.error(`${file}: 分类“${fileCategory}”不在定义里，整份跳过`);
      continue;
    }
    const tools = isRecord(data) && Array.isArray(data.tools) ? data.tools : [];

    const passed: unknown[] = [];
    const failed: Rejected[] = [];
    const seenSlugs = new Set<string>();

    tools.forEach((tool, index) => {
      const slug = isRecord(tool) && typeof tool.slug === "string" ? tool.slug : "";
      const parsed = seedToolSchema.safeParse({ ...((isRecord(tool) ? tool : {}) as object), category: fileCategory });
      if (!parsed.success) {
        failed.push({ index, slug, issues: parsed.error.issues.map((i) => `${i.path.join(".") || "(根)"}: ${i.message}`) });
        return;
      }
      if (seenSlugs.has(parsed.data.slug)) {
        failed.push({ index, slug, issues: [`slug 重复：${parsed.data.slug}`] });
        return;
      }
      seenSlugs.add(parsed.data.slug);
      passed.push(parsed.data);
    });

    const files = passed.length > 0 ? writeCategoryToolFiles(toolsOutDir, fileCategory, passed) : [];
    writtenFiles.push(...files);
    accepted += passed.length;
    rejected += failed.length;
    const targetLabel = files.length > 0 ? files.map((name) => `tools/${name}`).join(", ") : `tools/${fileCategory}.json`;
    console.log(`${file} → ${targetLabel}：通过 ${passed.length} 条，退回 ${failed.length} 条`);
    for (const item of failed) {
      console.log(`  - 第 ${item.index + 1} 条 ${item.slug || "(没有 slug)"}：${item.issues.slice(0, MAX_ISSUES_SHOWN).join("；")}`);
    }
  }

  console.log(`目录条目草稿：通过 ${accepted} 条，退回 ${rejected} 条。`);
  return { accepted, rejected, writtenFiles };
}

const isEntrypoint = Boolean(process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url));
if (isEntrypoint) {
  if (!existsSync(DEFAULT_DRAFTS_DIR)) {
    console.log(`没有 ${DEFAULT_DRAFTS_DIR} 目录，没有可导入的草稿。`);
  } else {
    mkdirSync(DEFAULT_TOOLS_OUT_DIR, { recursive: true });
    const result = importTools();
    if (result.rejected > 0) process.exitCode = 1;
  }
}

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { TOOL_CATEGORY_IDS } from "../src/modules/content/contracts";
import { seedToolSchema } from "../src/modules/content/seed-schema";

const DRAFTS = "content/seed/drafts";
const TOOLS_OUT = "content/seed/tools";

const TOOL_FILE = /^tools\.([a-z-]+)\.json$/;
const MAX_ISSUES_SHOWN = 4;

interface Rejected {
  index: number;
  slug: string;
  issues: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function importTools() {
  let accepted = 0;
  let rejected = 0;

  for (const file of readdirSync(DRAFTS).filter((name) => TOOL_FILE.test(name)).sort()) {
    const categoryFromFile = TOOL_FILE.exec(file)?.[1] ?? "";
    let data: unknown;
    try {
      data = JSON.parse(readFileSync(join(DRAFTS, file), "utf8"));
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

    if (passed.length > 0) {
      writeFileSync(join(TOOLS_OUT, `${fileCategory}.json`), `${JSON.stringify({ tools: passed }, null, 2)}\n`);
    }
    accepted += passed.length;
    rejected += failed.length;
    console.log(`${file} → tools/${fileCategory}.json：通过 ${passed.length} 条，退回 ${failed.length} 条`);
    for (const item of failed) {
      console.log(`  - 第 ${item.index + 1} 条 ${item.slug || "(没有 slug)"}：${item.issues.slice(0, MAX_ISSUES_SHOWN).join("；")}`);
    }
  }

  console.log(`目录条目草稿：通过 ${accepted} 条，退回 ${rejected} 条。`);
}

if (!existsSync(DRAFTS)) {
  console.log(`没有 ${DRAFTS} 目录，没有可导入的草稿。`);
} else {
  mkdirSync(TOOLS_OUT, { recursive: true });
  importTools();
}

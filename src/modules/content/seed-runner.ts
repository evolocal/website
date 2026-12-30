import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { count, inArray, notInArray, sql } from "drizzle-orm";

import { sources, tools, type Database } from "@/db";

import { toolContentValues } from "./content-values";
import { seedSourcesFileSchema, seedToolsFileSchema, type SeedSource } from "./seed-schema";

export interface SeedOptions {
  update: boolean;
  prune: boolean;
  dryRun: boolean;
  emitSql: boolean;
  sqlOut: string | null;
  help: boolean;
}

export interface LoadedSeedBundle {
  sources: SeedSource[];
  tools: Array<typeof tools.$inferInsert>;
}

export interface SeedExecutionReport {
  dryRun: boolean;
  sources: { added: number; existing: number };
  tools: {
    added: string[];
    updated: string[];
    unchanged: string[];
    pruned: string[];
  };
  verified: {
    toolCount: number;
    sourceCount: number;
  } | null;
}

const KNOWN_FLAGS = new Set(["--update", "--prune", "--dry-run", "--emit-sql", "--help", "-h"]);

export function parseSeedArgs(argv: readonly string[]): SeedOptions {
  let sqlOut: string | null = null;
  const flags = new Set<string>();
  const unknown: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined || arg === "--") continue;
    if (arg === "--out") {
      const next = argv[i + 1];
      if (!next || next.startsWith("-")) {
        throw new Error("--out 后面必须跟 SQL 输出文件路径，例如 --out=/tmp/seed-sync.sql");
      }
      sqlOut = next;
      i += 1;
      continue;
    }
    if (arg.startsWith("--out=")) {
      const value = arg.slice("--out=".length).trim();
      if (!value) throw new Error("--out= 不能为空");
      sqlOut = value;
      continue;
    }
    if (KNOWN_FLAGS.has(arg)) {
      flags.add(arg);
      continue;
    }
    unknown.push(arg);
  }

  if (unknown.length > 0) {
    throw new Error(
      `未知参数：${unknown.join(" ")}。可用参数：--update、--prune、--dry-run、--emit-sql、--out=<file>、--help`,
    );
  }
  return {
    update: flags.has("--update"),
    prune: flags.has("--prune"),
    dryRun: flags.has("--dry-run"),
    emitSql: flags.has("--emit-sql") || sqlOut !== null,
    sqlOut,
    help: flags.has("--help") || flags.has("-h"),
  };
}

export const SEED_USAGE = [
  "用法：npm run db:seed -- [选项]",
  "",
  "选项：",
  "  --update      覆盖更新数据库中已存在的种子工具（默认仅插入新条目）",
  "  --prune       在同一事务中删除数据库中不在当前种子目录里的旧工具条目",
  "  --dry-run     只读预演：列出待新增、更新、删除的条目，不写入数据库",
  "  --out=<file>  离线生成标准 SQL 文件（搭配 --dry-run 生成只读预演 SQL），供 npx supabase db query 执行",
  "  --emit-sql    离线输出标准 SQL 到 stdout（推荐配合 npm run -s）",
  "  --help        显示此帮助信息",
  "",
  "推荐流程（通过 npx supabase 操作托管 Supabase 库）：",
  "  1. npm run db:seed -- --update --prune --dry-run --out=/tmp/seed-preview.sql",
  "  2. npx supabase db query --remote --read-only -f /tmp/seed-preview.sql",
  "  3. npm run db:seed -- --update --prune --out=/tmp/seed-sync.sql",
  "  4. npx supabase db query --remote -f /tmp/seed-sync.sql",
  "  5. npx supabase db advisors --remote",
  "",
  "本地嵌入式库直连流程：",
  "  1. npm run db:seed -- --update --prune --dry-run",
  "  2. npm run db:seed -- --update --prune",
].join("\n");

function readJson(filePath: string): unknown {
  return JSON.parse(readFileSync(filePath, "utf8"));
}

function failValidation(label: string, issues: Array<{ path: PropertyKey[]; message: string }>): never {
  const detail = issues.map((issue) => `${issue.path.join(".") || "(根)"}: ${issue.message}`).join("\n  ");
  throw new Error(`${label} 不合法：\n  ${detail}`);
}

export function loadSeedBundle(seedDir: string): LoadedSeedBundle {
  const parsedSources = seedSourcesFileSchema.safeParse(readJson(join(seedDir, "sources.json")));
  if (!parsedSources.success) failValidation("sources.json", parsedSources.error.issues);

  const toolsDir = join(seedDir, "tools");
  const toolFiles = readdirSync(toolsDir)
    .filter((name) => name.endsWith(".json"))
    .sort();
  const seenSlugs = new Map<string, string>();
  const toolRows: Array<typeof tools.$inferInsert> = [];

  for (const file of toolFiles) {
    const parsed = seedToolsFileSchema.safeParse(readJson(join(toolsDir, file)));
    if (!parsed.success) failValidation(file, parsed.error.issues);
    for (const tool of parsed.data.tools) {
      if (seenSlugs.has(tool.slug)) {
        throw new Error(`slug 重复：${tool.slug} 同时出现在 ${seenSlugs.get(tool.slug)} 和 ${file}`);
      }
      seenSlugs.set(tool.slug, file);

      toolRows.push({
        ...toolContentValues({
          ...tool,
          verifiedAt: new Date(`${tool.verifiedAt}T00:00:00Z`),
        }),
        seedManaged: true,
      });
    }
  }

  return {
    sources: parsedSources.data.sources,
    tools: toolRows,
  };
}

function sourceKey(source: Pick<SeedSource, "type" | "url" | "query">): string {
  return `${source.type}|${source.url ?? ""}|${source.query ?? ""}`;
}

function valueOrNull<T>(value: T | undefined): T | null {
  return value ?? null;
}

type ReadExecutor = Pick<Database, "select">;
type WriteExecutor = Pick<Database, "select" | "insert" | "delete">;

async function computePlan(db: ReadExecutor, bundle: LoadedSeedBundle, options: Pick<SeedOptions, "update" | "prune">) {
  const existingSources = await db.select({ type: sources.type, url: sources.url, query: sources.query }).from(sources);
  const existingTools = await db.select({ slug: tools.slug }).from(tools);

  const knownSourceKeys = new Set(existingSources.map((s) => `${s.type}|${s.url ?? ""}|${s.query ?? ""}`));
  const sourcesToInsert: Array<typeof sources.$inferInsert> = [];
  for (const source of bundle.sources) {
    const key = sourceKey(source);
    if (knownSourceKeys.has(key)) continue;
    knownSourceKeys.add(key);
    sourcesToInsert.push({
      name: source.name,
      type: source.type,
      url: valueOrNull(source.url),
      query: valueOrNull(source.query),
      homeUrl: valueOrNull(source.homeUrl),
      trust: source.trust,
      autoApprove: source.autoApprove,
      minScore: valueOrNull(source.minScore),
      note: valueOrNull(source.note),
    });
  }

  const existingToolSlugs = new Set(existingTools.map((row) => row.slug));
  const seedToolSlugs = new Set(bundle.tools.map((row) => row.slug));
  const toolsAdded = bundle.tools.filter((row) => !existingToolSlugs.has(row.slug)).map((row) => row.slug);
  const toolsMatched = bundle.tools.filter((row) => existingToolSlugs.has(row.slug)).map((row) => row.slug);
  const toolsToPrune = options.prune
    ? [...existingToolSlugs].filter((slug) => !seedToolSlugs.has(slug)).sort()
    : [];

  return {
    existingSourceCount: existingSources.length,
    sourcesToInsert,
    toolsAdded,
    toolsUpdated: options.update ? toolsMatched : [],
    toolsUnchanged: options.update ? [] : toolsMatched,
    toolsToPrune,
  };
}

async function applyInTransaction(
  tx: WriteExecutor,
  bundle: LoadedSeedBundle,
  options: Pick<SeedOptions, "update" | "prune">,
) {
  const plan = await computePlan(tx, bundle, options);

  if (plan.sourcesToInsert.length > 0) {
    await tx.insert(sources).values(plan.sourcesToInsert);
  }

  if (bundle.tools.length > 0) {
    if (options.update) {
      await tx
        .insert(tools)
        .values(bundle.tools)
        .onConflictDoUpdate({
          target: tools.slug,
          set: {
            name: sql`excluded.name`,
            tagline: sql`excluded.tagline`,
            summary: sql`excluded.summary`,
            bestFor: sql`excluded.best_for`,
            highlights: sql`excluded.highlights`,
            category: sql`excluded.category`,
            platforms: sql`excluded.platforms`,
            license: sql`excluded.license`,
            isOpenSource: sql`excluded.is_open_source`,
            pricing: sql`excluded.pricing`,
            hardware: sql`excluded.hardware`,
            hardwareNote: sql`excluded.hardware_note`,
            websiteUrl: sql`excluded.website_url`,
            repoUrl: sql`excluded.repo_url`,
            repoFullName: sql`excluded.repo_full_name`,
            docsUrl: sql`excluded.docs_url`,
            featured: sql`excluded.featured`,
            published: sql`excluded.published`,
            seedManaged: sql`excluded.seed_managed`,
            verifiedAt: sql`excluded.verified_at`,
            searchTitle: sql`excluded.search_title`,
            searchBody: sql`excluded.search_body`,
            updatedAt: sql`excluded.updated_at`,
          },
        });
    } else {
      await tx.insert(tools).values(bundle.tools).onConflictDoNothing({ target: tools.slug });
    }
  }

  let prunedSlugs: string[] = [];
  if (options.prune) {
    const seedSlugs = bundle.tools.map((row) => row.slug);
    if (seedSlugs.length === 0) {
      throw new Error("拒绝执行 --prune：种子工具列表为空，防止误清整表。");
    }
    const deleted = await tx
      .delete(tools)
      .where(notInArray(tools.slug, seedSlugs))
      .returning({ slug: tools.slug });
    prunedSlugs = deleted.map((row) => row.slug).sort();
  }

  return {
    sources: { added: plan.sourcesToInsert.length, existing: plan.existingSourceCount },
    tools: {
      added: plan.toolsAdded,
      updated: plan.toolsUpdated,
      unchanged: plan.toolsUnchanged,
      pruned: prunedSlugs,
    },
  };
}

async function verifySeededDatabase(
  db: ReadExecutor,
  bundle: LoadedSeedBundle,
  options: Pick<SeedOptions, "prune">,
) {
  const seedToolSlugs = bundle.tools.map((row) => row.slug);
  const [[toolTotal], [sourceTotal], matchedTools] = await Promise.all([
    db.select({ n: count() }).from(tools),
    db.select({ n: count() }).from(sources),
    seedToolSlugs.length > 0
      ? db.select({ slug: tools.slug }).from(tools).where(inArray(tools.slug, seedToolSlugs))
      : Promise.resolve([]),
  ]);

  const matchedSet = new Set(matchedTools.map((row) => row.slug));
  const missingTools = seedToolSlugs.filter((slug) => !matchedSet.has(slug));
  if (missingTools.length > 0) {
    throw new Error(`提交后核验失败：缺少种子工具 ${missingTools.join("、")}`);
  }

  const toolCount = toolTotal?.n ?? 0;
  if (options.prune && toolCount !== seedToolSlugs.length) {
    throw new Error(`提交后核验失败：--prune 后 tools 总数为 ${toolCount}，预期 ${seedToolSlugs.length}`);
  }

  return {
    toolCount,
    sourceCount: sourceTotal?.n ?? 0,
  };
}

export async function runSeed(
  db: Database,
  bundle: LoadedSeedBundle,
  options: Pick<SeedOptions, "update" | "prune" | "dryRun">,
): Promise<SeedExecutionReport> {
  if (options.dryRun) {
    const plan = await computePlan(db, bundle, options);
    return {
      dryRun: true,
      sources: { added: plan.sourcesToInsert.length, existing: plan.existingSourceCount },
      tools: {
        added: plan.toolsAdded,
        updated: plan.toolsUpdated,
        unchanged: plan.toolsUnchanged,
        pruned: plan.toolsToPrune,
      },
      verified: null,
    };
  }

  const applied = await db.transaction((tx) => applyInTransaction(tx, bundle, options));
  const verified = await verifySeededDatabase(db, bundle, options);
  return { dryRun: false, ...applied, verified };
}

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { count, inArray, notInArray, sql } from "drizzle-orm";

import { sources, tools, topics, type Database } from "@/db";

import { toolContentValues, topicContentValues } from "./content-values";
import { TOPIC_SLUGS, type TopicSlug } from "./contracts";
import { extractRefs } from "./markdown";
import { seedSourcesFileSchema, seedToolsFileSchema, type SeedSource } from "./seed-schema";
import { parseTopicFile } from "./topic-file";
import { UNLISTED_TOOL_NAMES } from "./unlisted-names";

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
  topics: Array<typeof topics.$inferInsert>;
  warnings: string[];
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
  topics: { added: number; updated: number; unchanged: number };
  verified: {
    toolCount: number;
    topicCount: number;
    sourceCount: number;
  } | null;
}

const KNOWN_FLAGS = new Set(["--update", "--prune", "--dry-run", "--emit-sql", "--help", "-h"]);

export function parseSeedArgs(argv: readonly string[]): SeedOptions {
  let sqlOut: string | null = null;
  const flags = new Set<string>();
  const unknown: string[] = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "--") continue;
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
  "  --update      覆盖更新数据库中已存在的种子工具与专题（默认仅插入新条目）",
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

function readJson<T>(filePath: string): T {
  return JSON.parse(readFileSync(filePath, "utf8")) as T;
}

function failValidation(label: string, issues: Array<{ path: PropertyKey[]; message: string }>): never {
  const detail = issues.map((issue) => `${issue.path.join(".") || "(根)"}: ${issue.message}`).join("\n  ");
  throw new Error(`${label} 不合法：\n  ${detail}`);
}

// 在开启数据库事务之前完成全部磁盘读取、Zod 校验与内链检查，确保事务短小不占连接。
export function loadSeedBundle(seedDir: string): LoadedSeedBundle {
  const warnings: string[] = [];

  const parsedSources = seedSourcesFileSchema.safeParse(readJson<unknown>(join(seedDir, "sources.json")));
  if (!parsedSources.success) failValidation("sources.json", parsedSources.error.issues);

  const topicsDir = join(seedDir, "topics");
  const topicFiles = readdirSync(topicsDir)
    .filter((name) => name.endsWith(".md"))
    .sort();
  const topicLinks = new Map<string, TopicSlug[]>();
  const topicRefs = new Array<{ file: string; toolSlug: string }>();
  const topicRows: Array<typeof topics.$inferInsert> = [];

  for (const file of topicFiles) {
    const { meta, body, missingSections } = parseTopicFile(readFileSync(join(topicsDir, file), "utf8"));
    const topicSlug = TOPIC_SLUGS.find((slug) => slug === meta.slug);
    if (!topicSlug) throw new Error(`${file} 的专题 slug 不在 TOPIC_SLUGS 里：${meta.slug}`);
    if (missingSections.length > 0) {
      warnings.push(`专题 ${meta.slug} 缺少小节：${missingSections.join("、")}`);
    }
    for (const toolSlug of extractRefs(body).tools) {
      topicLinks.set(toolSlug, [...(topicLinks.get(toolSlug) ?? []), topicSlug]);
      topicRefs.push({ file, toolSlug });
    }
    topicRows.push(
      topicContentValues({
        ...meta,
        body,
        sortOrder: Math.max(0, TOPIC_SLUGS.indexOf(topicSlug)),
        updatedAt: new Date(`${meta.updatedAt}T00:00:00Z`),
      }),
    );
  }

  const toolsDir = join(seedDir, "tools");
  const toolFiles = readdirSync(toolsDir)
    .filter((name) => name.endsWith(".json"))
    .sort();
  const seenSlugs = new Map<string, string>();
  const toolRows: Array<typeof tools.$inferInsert> = [];

  for (const file of toolFiles) {
    const parsed = seedToolsFileSchema.safeParse(readJson<unknown>(join(toolsDir, file)));
    if (!parsed.success) failValidation(file, parsed.error.issues);
    for (const tool of parsed.data.tools) {
      if (seenSlugs.has(tool.slug)) {
        throw new Error(`slug 重复：${tool.slug} 同时出现在 ${seenSlugs.get(tool.slug)} 和 ${file}`);
      }
      seenSlugs.set(tool.slug, file);

      const mergedTopics = [...new Set([...tool.topicSlugs, ...(topicLinks.get(tool.slug) ?? [])])].sort(
        (a, b) => TOPIC_SLUGS.indexOf(a as TopicSlug) - TOPIC_SLUGS.indexOf(b as TopicSlug),
      );
      toolRows.push(
        toolContentValues({
          ...tool,
          topicSlugs: mergedTopics,
          verifiedAt: new Date(`${tool.verifiedAt}T00:00:00Z`),
        }),
      );
    }
  }

  for (const { file, toolSlug } of topicRefs) {
    if (!seenSlugs.has(toolSlug) && !(toolSlug in UNLISTED_TOOL_NAMES)) {
      throw new Error(`${file} 包含无效工具引用 [[tool:${toolSlug}]]`);
    }
  }

  return {
    sources: parsedSources.data.sources,
    tools: toolRows,
    topics: topicRows,
    warnings,
  };
}

function sourceKey(source: Pick<SeedSource, "type" | "url" | "query">): string {
  return `${source.type}|${source.url ?? ""}|${source.query ?? ""}`;
}

type ReadExecutor = Pick<Database, "select">;
type WriteExecutor = Pick<Database, "select" | "insert" | "delete">;

async function computePlan(db: ReadExecutor, bundle: LoadedSeedBundle, options: Pick<SeedOptions, "update" | "prune">) {
  // 在事务内 db 对应单个 pg.Client，顺序执行避免单连接并发查询触发 pg 弃用告警。
  const existingSources = await db.select({ type: sources.type, url: sources.url, query: sources.query }).from(sources);
  const existingTools = await db.select({ slug: tools.slug }).from(tools);
  const existingTopics = await db.select({ slug: topics.slug }).from(topics);

  const knownSourceKeys = new Set(existingSources.map((s) => `${s.type}|${s.url ?? ""}|${s.query ?? ""}`));
  const sourcesToInsert: Array<typeof sources.$inferInsert> = [];
  for (const source of bundle.sources) {
    const key = sourceKey(source);
    if (knownSourceKeys.has(key)) continue;
    knownSourceKeys.add(key);
    sourcesToInsert.push({
      name: source.name,
      type: source.type,
      url: source.url ?? null,
      query: source.query ?? null,
      homeUrl: source.homeUrl ?? null,
      trust: source.trust,
      autoApprove: source.autoApprove,
      topicHints: source.topicHints,
      minScore: source.minScore ?? null,
      note: source.note ?? null,
    });
  }

  const existingToolSlugs = new Set(existingTools.map((row) => row.slug));
  const seedToolSlugs = new Set(bundle.tools.map((row) => row.slug));
  const toolsAdded = bundle.tools.filter((row) => !existingToolSlugs.has(row.slug)).map((row) => row.slug);
  const toolsMatched = bundle.tools.filter((row) => existingToolSlugs.has(row.slug)).map((row) => row.slug);
  const toolsToPrune = options.prune
    ? [...existingToolSlugs].filter((slug) => !seedToolSlugs.has(slug)).sort()
    : [];

  const existingTopicSlugs = new Set(existingTopics.map((row) => row.slug));
  const topicsAdded = bundle.topics.filter((row) => !existingTopicSlugs.has(row.slug)).length;
  const topicsMatched = bundle.topics.length - topicsAdded;

  return {
    existingSourceCount: existingSources.length,
    sourcesToInsert,
    toolsAdded,
    toolsUpdated: options.update ? toolsMatched : [],
    toolsUnchanged: options.update ? [] : toolsMatched,
    toolsToPrune,
    topicsAdded,
    topicsUpdated: options.update ? topicsMatched : 0,
    topicsUnchanged: options.update ? 0 : topicsMatched,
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
            topicSlugs: sql`excluded.topic_slugs`,
            featured: sql`excluded.featured`,
            published: sql`excluded.published`,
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

  if (bundle.topics.length > 0) {
    if (options.update) {
      await tx
        .insert(topics)
        .values(bundle.topics)
        .onConflictDoUpdate({
          target: topics.slug,
          set: {
            name: sql`excluded.name`,
            kicker: sql`excluded.kicker`,
            summary: sql`excluded.summary`,
            body: sql`excluded.body`,
            sortOrder: sql`excluded.sort_order`,
            published: sql`excluded.published`,
            searchTitle: sql`excluded.search_title`,
            searchBody: sql`excluded.search_body`,
            updatedAt: sql`excluded.updated_at`,
          },
        });
    } else {
      await tx.insert(topics).values(bundle.topics).onConflictDoNothing({ target: topics.slug });
    }
  }

  return {
    sources: { added: plan.sourcesToInsert.length, existing: plan.existingSourceCount },
    tools: {
      added: plan.toolsAdded,
      updated: plan.toolsUpdated,
      unchanged: plan.toolsUnchanged,
      pruned: prunedSlugs,
    },
    topics: {
      added: plan.topicsAdded,
      updated: plan.topicsUpdated,
      unchanged: plan.topicsUnchanged,
    },
  };
}

async function verifySeededDatabase(
  db: ReadExecutor,
  bundle: LoadedSeedBundle,
  options: Pick<SeedOptions, "prune">,
) {
  const seedToolSlugs = bundle.tools.map((row) => row.slug);
  const [[toolTotal], [topicTotal], [sourceTotal], matchedTools] = await Promise.all([
    db.select({ n: count() }).from(tools),
    db.select({ n: count() }).from(topics),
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
    topicCount: topicTotal?.n ?? 0,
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
      topics: {
        added: plan.topicsAdded,
        updated: plan.topicsUpdated,
        unchanged: plan.topicsUnchanged,
      },
      verified: null,
    };
  }

  const applied = await db.transaction((tx) => applyInTransaction(tx, bundle, options));
  const verified = await verifySeededDatabase(db, bundle, options);
  return { dryRun: false, ...applied, verified };
}

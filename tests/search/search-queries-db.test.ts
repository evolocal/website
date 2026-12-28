import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { asc, desc } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import EmbeddedPostgres from "embedded-postgres";
import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Database } from "@/db";
import { runMigrations } from "@/db/migrate";
import * as schema from "@/db/schema";
import { SEARCH_LIMITS } from "@/modules/content/contracts";
import type { ToolFilters } from "@/modules/content/filters";
import { loadSeedBundle } from "@/modules/content/seed-runner";
import { getToolEnglishSearchFields } from "@/modules/i18n/catalog";
import { parseQuery } from "@/modules/search/relevance";
import {
  listToolsPage,
  publishedTool,
  searchTools,
  starsFirst,
  verifiedFirst,
} from "@/modules/search/search-queries";
import { mergeSearchFields, toSearchField } from "@/modules/search/tokenize";
import { queryStaticTools, searchStaticSite } from "@/modules/static/client-query";
import type { StaticToolRecord } from "@/modules/static/types";
import { allocateFreeLoopbackPort } from "../helpers/loopback-port";

const MIGRATIONS_DIR = path.join(process.cwd(), "drizzle");
const SEED_DIR = path.join(process.cwd(), "content/seed");

type ToolInsert = typeof schema.tools.$inferInsert;

type ToolRowIdentityKey = "slug" | "name" | "category";
type ToolRowContentKey = "tagline" | "summary";
type ToolRowOverrides = Partial<ToolInsert> &
  Pick<ToolInsert, ToolRowIdentityKey> &
  Pick<ToolInsert, ToolRowContentKey>;

function toolRow(overrides: ToolRowOverrides): ToolInsert {
  const { slug, name, category, tagline, summary, ...rest } = overrides;
  return {
    slug,
    name,
    category,
    tagline,
    summary,
    bestFor: "本地部署",
    platforms: ["linux", "macos"],
    license: "MIT",
    isOpenSource: true,
    pricing: "open",
    hardware: "gpu",
    websiteUrl: `https://example.com/${slug}`,
    stars: 1000,
    featured: false,
    published: true,
    searchTitle: toSearchField(name, tagline),
    searchBody: toSearchField(summary),
    ...rest,
  };
}

function requireParsedQuery(text: string) {
  const parsed = parseQuery(text);
  if (!parsed) throw new Error(`Failed to parse query: ${text}`);
  return parsed;
}

describe("PostgreSQL 工具搜索回归测试", () => {
  let dataDir: string;
  let pg: EmbeddedPostgres;
  let pool: Pool;
  let db: Database;
  const activeClients = new Set<PoolClient>();
  let notifyDrained: (() => void) | null = null;

  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "website-search-queries-"));
    const port = await allocateFreeLoopbackPort();
    pg = new EmbeddedPostgres({ databaseDir: dataDir, user: "postgres", password: "postgres", port, persistent: false });

    await pg.initialise();
    await pg.start();
    await pg.createDatabase("search_test");
    const url = `postgres://postgres:postgres@127.0.0.1:${port}/search_test`;

    pool = new Pool({ connectionString: url, max: 2 });
    pool.on("connect", (client) => {
      activeClients.add(client);
    });
    pool.on("remove", (client) => {
      activeClients.delete(client);
      if (activeClients.size === 0) notifyDrained?.();
    });
    pool.on("error", (error) => {
      if (!pool.ending || (error as { code?: string }).code !== "57P01") throw error;
    });
    db = drizzle({ client: pool, schema });
    await runMigrations(url, MIGRATIONS_DIR);
  }, 30_000);

  beforeEach(async () => {
    await db.delete(schema.tools);
  });

  afterAll(async () => {
    await pool.end();
    if (activeClients.size > 0) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 2_000);
        notifyDrained = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
    await pg.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }, 15_000);

  it(
    "在真实 Postgres 中验证同名收窄、筛选作用域、衍生家族排序、未入索引 slug 与 NFKC 归一化",
    async () => {
      const rows: ToolInsert[] = [
        toolRow({
          slug: "vllm",
          name: "vLLM",
          category: "inference",
          stars: 40000,
          tagline: "高吞吐推理引擎",
          summary: "面向 GPU 的高吞吐推理与服务引擎",
        }),
        toolRow({
          slug: "deepseek",
          name: "DeepSeek",
          category: "models",
          stars: 50000,
          tagline: "开源大模型",
          summary: "可用 vLLM 和 Ollama 本地部署",
        }),
        toolRow({
          slug: "ollama",
          name: "Ollama",
          category: "inference",
          stars: 120000,
          tagline: "本地推理运行时",
          summary: "支持 GGUF 量化模型的本地运行工具",
        }),
        toolRow({
          slug: "open-webui",
          name: "Open WebUI",
          category: "chat",
          stars: 80000,
          tagline: "本地聊天前端",
          summary: "原生支持连接 Ollama 与 OpenAI 兼容接口",
        }),
        toolRow({
          slug: "whisper",
          name: "Whisper",
          category: "av",
          stars: 70000,
          tagline: "OpenAI 语音识别模型",
          summary: "多语言语音转文字参考实现",
        }),
        toolRow({
          slug: "faster-whisper",
          name: "faster-whisper",
          category: "av",
          stars: 95000,
          tagline: "基于 CTranslate2 的 Whisper 重写实现",
          summary: "更快更省显存的 Whisper 推理库",
        }),
        toolRow({
          slug: "whisper-cpp",
          name: "whisper.cpp",
          category: "av",
          stars: 85000,
          tagline: "C/C++ 移植的 Whisper",
          summary: "纯 CPU 与边缘设备运行 Whisper",
        }),
        toolRow({
          slug: "funasr",
          name: "FunASR",
          category: "av",
          stars: 99000,
          tagline: "中文语音识别工具箱",
          summary: "中文场景常与 Whisper 对比评测",
        }),
        toolRow({
          slug: "sd-webui-forge",
          name: "Stable Diffusion WebUI Forge（Forge Neo）",
          category: "image",
          stars: 20000,
          tagline: "A1111 WebUI 的改进版",
          summary: "社区维护的本地图像生成界面",
        }),
        toolRow({
          slug: "executetorch",
          name: "ExecuTorch",
          category: "inference",
          stars: 15000,
          tagline: "PyTorch 端侧推理栈",
          summary: "在手机和嵌入式设备上运行模型",
        }),
        toolRow({
          slug: "self-llm",
          name: "self-llm（开源大模型食用指南）",
          category: "resources",
          stars: 30000,
          tagline: "Datawhale 中文教程",
          summary: "教你本地部署和微调开源大模型",
        }),
        toolRow({
          slug: "llm-handbook",
          name: "LLM Handbook",
          category: "resources",
          stars: 35000,
          tagline: "入门手册",
          summary: "收录 self-llm 开源大模型食用指南 精选章节",
        }),
        toolRow({
          slug: "draft-hidden",
          name: "QuantGuide",
          category: "resources",
          stars: 100,
          published: false,
          tagline: "未发布草稿",
          summary: "不应影响公开搜索的同名判定",
        }),
        toolRow({
          slug: "quant-helper",
          name: "Quant Helper",
          category: "resources",
          stars: 500,
          tagline: "量化辅助",
          summary: "包含 QuantGuide 相关经验整理",
        }),
      ];

      await db.insert(schema.tools).values(rows);

      const staticTools: StaticToolRecord[] = rows
        .filter((row) => row.published !== false)
        .map((row) => ({
          slug: row.slug,
          name: row.name,
          tagline: row.tagline,
          category: row.category,
          platforms: row.platforms ?? [],
          license: row.license,
          isOpenSource: row.isOpenSource,
          pricing: row.pricing,
          hardware: row.hardware,
          stars: row.stars ?? null,
          featured: row.featured ?? false,
          verifiedAt: null,
          searchTitle: row.searchTitle ?? "",
          searchBody: row.searchBody ?? "",
        }));

      const q = requireParsedQuery;

      const vllmDir = await listToolsPage(db, { q: "vLLM", sort: "recommended", page: 1 }, q("vLLM"), 20, 0);
      expect(vllmDir.total).toBe(1);
      expect(vllmDir.items.map((item) => item.slug)).toEqual(["vllm"]);
      expect((await searchTools(db, q("vLLM"), 20)).map((item) => item.slug)).toEqual(["vllm"]);

      const ollamaDir = await listToolsPage(db, { q: "ollama", sort: "recommended", page: 1 }, q("ollama"), 20, 0);
      expect(ollamaDir.total).toBe(1);
      expect(ollamaDir.items.map((item) => item.slug)).toEqual(["ollama"]);
      expect((await searchTools(db, q("ollama"), 20)).map((item) => item.slug)).toEqual(["ollama"]);

      const chatOllama = await listToolsPage(
        db,
        { q: "ollama", category: "chat", sort: "recommended", page: 1 },
        q("ollama"),
        20,
        0,
      );
      expect(chatOllama.total).toBe(1);
      expect(chatOllama.items.map((item) => item.slug)).toEqual(["open-webui"]);

      const inferenceOllama = await listToolsPage(
        db,
        { q: "ollama", category: "inference", sort: "recommended", page: 1 },
        q("ollama"),
        20,
        0,
      );
      expect(inferenceOllama.total).toBe(1);
      expect(inferenceOllama.items.map((item) => item.slug)).toEqual(["ollama"]);

      const whisperDir = await listToolsPage(db, { q: "whisper", sort: "recommended", page: 1 }, q("whisper"), 20, 0);
      expect(whisperDir.total).toBe(3);
      expect(whisperDir.items.map((item) => item.slug)).toEqual(["whisper", "faster-whisper", "whisper-cpp"]);
      expect((await searchTools(db, q("whisper"), 20)).map((item) => item.slug)).toEqual([
        "whisper",
        "faster-whisper",
        "whisper-cpp",
      ]);

      for (const slug of ["sd-webui-forge", "executetorch"]) {
        const dir = await listToolsPage(db, { q: slug, sort: "recommended", page: 1 }, q(slug), 20, 0);
        expect(dir.total, slug).toBe(1);
        expect(dir.items.map((item) => item.slug), slug).toEqual([slug]);
        expect((await searchTools(db, q(slug), 20)).map((item) => item.slug), slug).toEqual([slug]);
      }

      for (const term of ["self-llm（开源大模型食用指南）", "self-llm(开源大模型食用指南)"]) {
        const dir = await listToolsPage(db, { q: term, sort: "recommended", page: 1 }, q(term), 20, 0);
        expect(dir.total, term).toBe(1);
        expect(dir.items.map((item) => item.slug), term).toEqual(["self-llm"]);
        expect((await searchTools(db, q(term), 20)).map((item) => item.slug), term).toEqual(["self-llm"]);
      }

      const multiWord = await listToolsPage(
        db,
        { q: "ollama 量化", sort: "recommended", page: 1 },
        q("ollama 量化"),
        20,
        0,
      );
      expect(multiWord.total).toBe(1);
      expect(multiWord.items.map((item) => item.slug)).toEqual(["ollama"]);

      expect((await searchTools(db, q("vllm vllm"), 20)).map((item) => item.slug)).toEqual(["vllm", "deepseek"]);

      const unpublished = await listToolsPage(
        db,
        { q: "QuantGuide", sort: "recommended", page: 1 },
        q("QuantGuide"),
        20,
        0,
      );
      expect(unpublished.total).toBe(1);
      expect(unpublished.items.map((item) => item.slug)).toEqual(["quant-helper"]);

      const parityCases = [
        { q: "vLLM" },
        { q: "ollama" },
        { q: "ollama", category: "chat" as const },
        { q: "ollama", category: "inference" as const },
        { q: "whisper" },
        { q: "sd-webui-forge" },
        { q: "executetorch" },
        { q: "self-llm（开源大模型食用指南）" },
        { q: "self-llm(开源大模型食用指南)" },
        { q: "ollama 量化" },
        { q: "vllm vllm" },
        { q: "QuantGuide" },
      ];
      for (const tc of parityCases) {
        const filters = { ...tc, sort: "recommended" as const, page: 1 };
        const dbDir = await listToolsPage(db, filters, q(tc.q), 20, 0);
        const staticDir = queryStaticTools(staticTools, filters, 20);
        expect(dbDir.items.map((item) => item.slug), `dir parity: ${JSON.stringify(tc)}`).toEqual(
          staticDir.items.map((item) => item.slug),
        );
        if (!tc.category) {
          const dbSite = await searchTools(db, q(tc.q), SEARCH_LIMITS.tools);
          const staticSite = searchStaticSite({ tools: staticTools, feed: [] }, { q: tc.q, page: 1 });
          expect(dbSite.map((item) => item.slug), `site parity: ${tc.q}`).toEqual(
            staticSite.tools.map((item) => item.slug),
          );
        }
      }
    },
    30_000,
  );

  it(
    "真实 88 条种子数据在动态 DB 与静态导出模式下双语检索结果和排序完全一致",
    async () => {
      const bundle = loadSeedBundle(SEED_DIR);
      expect(bundle.tools).toHaveLength(88);
      await db.insert(schema.tools).values(bundle.tools);

      const exportedRows = await db
        .select({
          slug: schema.tools.slug,
          name: schema.tools.name,
          tagline: schema.tools.tagline,
          category: schema.tools.category,
          platforms: schema.tools.platforms,
          license: schema.tools.license,
          isOpenSource: schema.tools.isOpenSource,
          pricing: schema.tools.pricing,
          hardware: schema.tools.hardware,
          stars: schema.tools.stars,
          featured: schema.tools.featured,
          verifiedAt: schema.tools.verifiedAt,
          searchTitle: schema.tools.searchTitle,
          searchBody: schema.tools.searchBody,
        })
        .from(schema.tools)
        .where(publishedTool)
        .orderBy(desc(schema.tools.featured), starsFirst, verifiedFirst, asc(schema.tools.slug));

      const staticTools: StaticToolRecord[] = exportedRows.map((row) => {
        const enSearch = getToolEnglishSearchFields(row.slug, row.name);
        const searchTitle = mergeSearchFields(row.searchTitle, enSearch.searchTitle);
        const searchBody = mergeSearchFields(row.searchBody, enSearch.searchBody);
        expect(searchTitle, `${row.slug} searchTitle should have no missing or duplicated tokens`).toBe(
          row.searchTitle,
        );
        expect(searchBody, `${row.slug} searchBody should have no missing or duplicated tokens`).toBe(row.searchBody);
        return {
          slug: row.slug,
          name: row.name,
          tagline: row.tagline,
          category: row.category,
          platforms: row.platforms,
          license: row.license,
          isOpenSource: row.isOpenSource,
          pricing: row.pricing,
          hardware: row.hardware,
          stars: row.stars,
          featured: row.featured,
          verifiedAt: row.verifiedAt?.toISOString() ?? null,
          searchTitle,
          searchBody,
        };
      });

      const filteredCases: Array<{ filters: Omit<ToolFilters, "sort" | "page">; expected?: string[] }> = [
        {
          filters: { q: "vllm serving", category: "inference", platform: "linux", open: "true", hardware: "gpu" },
          expected: ["vllm", "sglang", "tensorrt-llm"],
        },
        {
          filters: { q: "ollama downloads", category: "inference", hardware: "cpu", open: "true" },
        },
        {
          filters: { q: "vllm 部署", category: "av" },
        },
      ];

      for (const tc of filteredCases) {
        const filters: ToolFilters = { ...tc.filters, sort: "recommended", page: 1 };
        const parsed = requireParsedQuery(filters.q);
        const dbDir = await listToolsPage(db, filters, parsed, 100, 0);
        const staticDir = queryStaticTools(staticTools, filters, 100);
        const dbSlugs = dbDir.items.map((item) => item.slug);
        const staticSlugs = staticDir.items.map((item) => item.slug);

        expect(dbDir.total, `filtered non-empty: ${JSON.stringify(tc.filters)}`).toBeGreaterThan(0);
        expect(dbDir.total, `filtered total parity: ${JSON.stringify(tc.filters)}`).toBe(staticDir.total);
        expect(dbSlugs, `filtered parity: ${JSON.stringify(tc.filters)}`).toEqual(staticSlugs);
        if (tc.expected) {
          expect(dbSlugs, `filtered expected: ${JSON.stringify(tc.filters)}`).toEqual(tc.expected);
        }
      }

      const unfilteredQueries = [
        "vllm serving",
        "whisper speech",
        "ollama model downloads",
        "vllm 部署",
        "ollama 量化",
        "vLLM",
        "ollama",
        "whisper",
      ];

      for (const term of unfilteredQueries) {
        const filters: ToolFilters = { q: term, sort: "recommended", page: 1 };
        const parsed = requireParsedQuery(term);

        const dbDir = await listToolsPage(db, filters, parsed, 100, 0);
        const staticDir = queryStaticTools(staticTools, filters, 100);
        expect(dbDir.total, `unfiltered dir non-empty: ${term}`).toBeGreaterThan(0);
        expect(dbDir.total, `unfiltered dir total parity: ${term}`).toBe(staticDir.total);
        expect(dbDir.items.map((item) => item.slug), `unfiltered dir parity: ${term}`).toEqual(
          staticDir.items.map((item) => item.slug),
        );

        const dbSite = await searchTools(db, parsed, SEARCH_LIMITS.tools);
        const staticSite = searchStaticSite({ tools: staticTools, feed: [] }, { q: term, page: 1 });
        expect(dbSite.length, `unfiltered site non-empty: ${term}`).toBeGreaterThan(0);
        expect(dbSite.map((item) => item.slug), `unfiltered site parity: ${term}`).toEqual(
          staticSite.tools.map((item) => item.slug),
        );
      }
    },
    30_000,
  );

  it(
    "扩展平面汉字不产生替换字符误匹配，且特殊大小写折叠字符不会触发 Postgres tsquery 报错",
    async () => {
      await db.insert(schema.tools).values([
        toolRow({
          slug: "astral-a",
          name: "𠮷野推理",
          category: "inference",
          tagline: "使用 𠮷野 本地模型",
          summary: "测试扩展汉字 𠮷野 与 𠮷𠀀 的全文检索行为。",
        }),
        toolRow({
          slug: "astral-b",
          name: "𪚥田工具",
          category: "inference",
          tagline: "另一个不相关的扩展汉字 𪚥田",
          summary: "完全不包含目标词，只包含两个其他扩展汉字 𪚥𪛕。",
        }),
      ]);

      const stored = await db
        .select({
          slug: schema.tools.slug,
          searchTitle: schema.tools.searchTitle,
          searchBody: schema.tools.searchBody,
        })
        .from(schema.tools);
      for (const row of stored) {
        expect(row.searchTitle).not.toContain("\uFFFD");
        expect(row.searchBody).not.toContain("\uFFFD");
      }

      const astralMatches = await searchTools(db, requireParsedQuery("𠮷𠀀"), 10);
      expect(astralMatches.map((item) => item.slug)).toEqual(["astral-a"]);

      const astralPairMatches = await searchTools(db, requireParsedQuery("𠮷野"), 10);
      expect(astralPairMatches.map((item) => item.slug)).toEqual(["astral-a"]);

      for (const tricky of ["aİb", "İstanbul", "aßb"]) {
        const parsed = parseQuery(tricky);
        if (parsed) {
          await expect(searchTools(db, parsed, 5)).resolves.toEqual([]);
        }
      }
    },
    30_000,
  );
});

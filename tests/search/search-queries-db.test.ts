import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import EmbeddedPostgres from "embedded-postgres";
import { Pool, type PoolClient } from "pg";
import { describe, expect, it } from "vitest";

import { runMigrations } from "@/db/migrate";
import * as schema from "@/db/schema";
import { parseQuery } from "@/modules/search/relevance";
import { listToolsPage, searchTools } from "@/modules/search/search-queries";
import { toSearchField } from "@/modules/search/tokenize";
import { queryStaticTools, searchStaticSite } from "@/modules/static/client-query";
import type { StaticToolRecord } from "@/modules/static/types";

const MIGRATIONS_DIR = path.join(process.cwd(), "drizzle");
const PORT = 54538;

type ToolInsert = typeof schema.tools.$inferInsert;

function toolRow(
  overrides: Partial<ToolInsert> & Pick<ToolInsert, "slug" | "name" | "category" | "tagline" | "summary">,
): ToolInsert {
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

describe("PostgreSQL 工具搜索回归测试", () => {
  it(
    "在真实 Postgres 中验证同名收窄、筛选作用域、衍生家族排序、未入索引 slug 与 NFKC 归一化",
    async () => {
      const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "website-search-queries-"));
      const pg = new EmbeddedPostgres({
        databaseDir: dataDir,
        user: "postgres",
        password: "postgres",
        port: PORT,
        persistent: false,
      });

      await pg.initialise();
      await pg.start();
      await pg.createDatabase("search_test");
      const url = `postgres://postgres:postgres@127.0.0.1:${PORT}/search_test`;

      const pool = new Pool({ connectionString: url, max: 2 });
      const activeClients = new Set<PoolClient>();
      let notifyDrained: (() => void) | null = null;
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
      const db = drizzle({ client: pool, schema });

      try {
        await runMigrations(url, MIGRATIONS_DIR);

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

        const q = (text: string) => {
          const parsed = parseQuery(text);
          if (!parsed) throw new Error(`Failed to parse query: ${text}`);
          return parsed;
        };

        // 精确名称收窄：排除仅在正文提及的条目
        const vllmDir = await listToolsPage(db, { q: "vLLM", sort: "recommended", page: 1 }, q("vLLM"), 20, 0);
        expect(vllmDir.total).toBe(1);
        expect(vllmDir.items.map((item) => item.slug)).toEqual(["vllm"]);
        expect((await searchTools(db, q("vLLM"), 20)).map((item) => item.slug)).toEqual(["vllm"]);

        const ollamaDir = await listToolsPage(db, { q: "ollama", sort: "recommended", page: 1 }, q("ollama"), 20, 0);
        expect(ollamaDir.total).toBe(1);
        expect(ollamaDir.items.map((item) => item.slug)).toEqual(["ollama"]);
        expect((await searchTools(db, q("ollama"), 20)).map((item) => item.slug)).toEqual(["ollama"]);

        // 带筛选条件时仅在当前筛选范围内触发精确收窄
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

        // 名称衍生家族保留且精确匹配排第一，排除正文提及
        const whisperDir = await listToolsPage(db, { q: "whisper", sort: "recommended", page: 1 }, q("whisper"), 20, 0);
        expect(whisperDir.total).toBe(3);
        expect(whisperDir.items.map((item) => item.slug)).toEqual(["whisper", "faster-whisper", "whisper-cpp"]);
        expect((await searchTools(db, q("whisper"), 20)).map((item) => item.slug)).toEqual([
          "whisper",
          "faster-whisper",
          "whisper-cpp",
        ]);

        // 未入全文索引的精确 slug 直接命中
        for (const slug of ["sd-webui-forge", "executetorch"]) {
          const dir = await listToolsPage(db, { q: slug, sort: "recommended", page: 1 }, q(slug), 20, 0);
          expect(dir.total, slug).toBe(1);
          expect(dir.items.map((item) => item.slug), slug).toEqual([slug]);
          expect((await searchTools(db, q(slug), 20)).map((item) => item.slug), slug).toEqual([slug]);
        }

        // NFKC 全角与半角括号精确名称匹配
        for (const term of ["self-llm（开源大模型食用指南）", "self-llm(开源大模型食用指南)"]) {
          const dir = await listToolsPage(db, { q: term, sort: "recommended", page: 1 }, q(term), 20, 0);
          expect(dir.total, term).toBe(1);
          expect(dir.items.map((item) => item.slug), term).toEqual(["self-llm"]);
          expect((await searchTools(db, q(term), 20)).map((item) => item.slug), term).toEqual(["self-llm"]);
        }

        // 多词 AND 查询
        const multiWord = await listToolsPage(
          db,
          { q: "ollama 量化", sort: "recommended", page: 1 },
          q("ollama 量化"),
          20,
          0,
        );
        expect(multiWord.total).toBe(1);
        expect(multiWord.items.map((item) => item.slug)).toEqual(["ollama"]);

        // 重复词查询去重后走全文匹配，标题命中排在正文提及前面
        expect((await searchTools(db, q("vllm vllm"), 20)).map((item) => item.slug)).toEqual(["vllm", "deepseek"]);

        // 未发布工具不触发精确收窄、也不泄露到结果中
        const unpublished = await listToolsPage(
          db,
          { q: "QuantGuide", sort: "recommended", page: 1 },
          q("QuantGuide"),
          20,
          0,
        );
        expect(unpublished.total).toBe(1);
        expect(unpublished.items.map((item) => item.slug)).toEqual(["quant-helper"]);

        // 动态 DB 模式与静态导出模式全量结果与排序保持一致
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
            const dbSite = await searchTools(db, q(tc.q), 20);
            const staticSite = searchStaticSite({ tools: staticTools, feed: [] }, { q: tc.q, page: 1 });
            expect(dbSite.map((item) => item.slug), `site parity: ${tc.q}`).toEqual(
              staticSite.tools.map((item) => item.slug),
            );
          }
        }
      } finally {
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
      }
    },
    30_000,
  );
});

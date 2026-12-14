import { and, desc, eq, isNull, sql } from "drizzle-orm";

import { feedItems, sources, type Database } from "@/db";
import { feedItemSearchValues } from "@/modules/content/content-values";
import type { FeedItemType, SourceTrust, TopicSlug } from "@/modules/content/contracts";

import { errorMessage } from "./http";
import { fetchSupplementExcerpt } from "./triage-excerpt";
import {
  extractJsonObject,
  llmTriagePayloadSchema,
  TRIAGE_MODES,
  type LlmTriagePayload,
  type TriageMode,
  type TriageSuggestion,
  type TriageVerdict,
} from "./triage-schema";

export { fetchSupplementExcerpt };

export interface LlmTriageConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  mode: TriageMode;
  maxItems: number;
  maxAutoApprove: number;
}

export interface TriageCandidate {
  id: number;
  title: string;
  excerpt: string;
  url: string;
  sourceName: string;
  sourceTrust: SourceTrust;
  itemType: FeedItemType;
  score: number;
  topicSlugs: string[];
  points?: number;
}

export interface TriageOptions {
  config: LlmTriageConfig;
  githubToken?: string | null;
  now?: Date;
  concurrency?: number;
  enrichApprovedLimit?: number;
  fetchImpl?: typeof fetch;
}

export interface TriageSummary {
  processed: number;
  approvedSuggested: number;
  maybeSuggested: number;
  rejectedSuggested: number;
  autoApproved: number;
  autoRejected: number;
  keptPending: number;
  enrichedApproved: number;
  errors: Array<{ id: number; title: string; message: string }>;
}

const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_MODEL = "gpt-4o-mini";
const DEFAULT_MODE: TriageMode = "auto";
const DEFAULT_MAX_ITEMS = 25;
const DEFAULT_MAX_AUTO_APPROVE = 8;
const DEFAULT_CONCURRENCY = 2;
const DEFAULT_ENRICH_APPROVED = 10;
const SHORT_EXCERPT_THRESHOLD = 80;
const LLM_TIMEOUT_MS = 30_000;

const TOPIC_DESCRIPTIONS: Record<TopicSlug, string> = {
  "getting-started": "新手入门与本地 AI 桌面体验",
  "inference-engines": "本地推理引擎与运行时（llama.cpp、Ollama、vLLM、MLX、SGLang 等）",
  "quantization-formats": "模型量化与格式（GGUF、AWQ、FP4/FP8、QLoRA 等）",
  "hardware-guide": "消费级硬件与算力选型（Apple Silicon、NVIDIA/AMD GPU、CPU/NPU）",
  "local-rag": "本地知识库与 RAG",
  "local-coding-agents": "本地编程 Agent、浏览器 Agent 与 MCP 工具",
  "local-image-generation": "本地图像/视频生成（ComfyUI、Flux、SD 等）",
  "local-speech": "本地语音识别与合成（Whisper、ASR、TTS）",
};

const SYSTEM_PROMPT = [
  "你是 EvoLocal Lab（面向中文实践者的本地 AI 垂直站）的预审编辑。",
  "请按「精选实践向」标准评估候选动态，并输出严格 JSON（不要输出解释文字）。",
  "判定标准：",
  "- approve：重要版本发布、一线官方/技术博客、高价值开源本地工具/基准面板、或极少数对本地部署有直接指导意义的系统级论文。",
  "- maybe：例行小补丁版本、泛 AI 行业长文、低热度早期项目、或偏边缘的实用论文。",
  "- reject：关键词误命中（与本地 AI 无关）、纯云端服务/行业八卦、付费墙预告、无更新说明的空日志补丁、与近期已发布标题重复的同一事件、纯理论/芯片微架构/小众垂直学术论文。",
  "字段要求：",
  "- verdict: \"approve\" | \"maybe\" | \"reject\"",
  "- reason: 简短中文判断理由（<= 60 字）",
  "- titleZh: 准确自然的中文标题（<= 60 字，保留常见英文项目/模型名）",
  "- summaryZh: 1～2 句中文导读（40～110 字），严格基于给定事实，禁止编造未提及的参数或功能",
  `- topicSlugs: 从以下合法 slug 中选 1～2 个最贴切的数组：${Object.entries(TOPIC_DESCRIPTIONS)
    .map(([slug, desc]) => `${slug}(${desc})`)
    .join("；")}`,
].join("\n");

const isTriageMode = (value: string): value is TriageMode => (TRIAGE_MODES as readonly string[]).includes(value);

export function readLlmTriageConfig(
  env: Record<string, string | undefined> = process.env,
): LlmTriageConfig | null {
  const apiKey = env.LLM_API_KEY?.trim();
  if (!apiKey) return null;

  const rawBase = env.LLM_BASE_URL?.trim() || DEFAULT_BASE_URL;
  let baseUrl = DEFAULT_BASE_URL;
  try {
    const parsed = new URL(rawBase);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      baseUrl = rawBase.replace(/\/+$/, "");
    }
  } catch {
    baseUrl = DEFAULT_BASE_URL;
  }

  const model = env.LLM_MODEL?.trim() || DEFAULT_MODEL;
  const rawMode = env.LLM_TRIAGE_MODE?.trim().toLowerCase() ?? "";
  const mode: TriageMode = isTriageMode(rawMode) ? rawMode : DEFAULT_MODE;

  const parsedLimit = Number(env.LLM_TRIAGE_LIMIT);
  const maxItems =
    Number.isInteger(parsedLimit) && parsedLimit >= 1 ? Math.min(parsedLimit, 60) : DEFAULT_MAX_ITEMS;

  const parsedMaxApprove = Number(env.LLM_TRIAGE_MAX_APPROVE);
  const maxAutoApprove =
    Number.isInteger(parsedMaxApprove) && parsedMaxApprove >= 1
      ? Math.min(parsedMaxApprove, 30)
      : DEFAULT_MAX_AUTO_APPROVE;

  return { apiKey, baseUrl, model, mode, maxItems, maxAutoApprove };
}

export function resolveTriageOutcome(
  verdict: TriageVerdict,
  mode: TriageMode,
  autoApprovedSoFar: number,
  maxAutoApprove: number,
): { status: "approved" | "rejected" | "pending"; rejectReason: string | null } {
  switch (mode) {
    case "draft":
      return { status: "pending", rejectReason: null };
    case "auto":
      if (verdict === "approve") {
        return autoApprovedSoFar < maxAutoApprove
          ? { status: "approved", rejectReason: null }
          : { status: "pending", rejectReason: null };
      }
      if (verdict === "reject") return { status: "rejected", rejectReason: "ai-triage" };
      return { status: "pending", rejectReason: null };
    case "strict":
      if (verdict === "approve") {
        return autoApprovedSoFar < maxAutoApprove
          ? { status: "approved", rejectReason: null }
          : { status: "pending", rejectReason: null };
      }
      return {
        status: "rejected",
        rejectReason: verdict === "maybe" ? "ai-triage-maybe" : "ai-triage",
      };
    default: {
      const unreachable: never = mode;
      throw new Error(`未知预审模式：${String(unreachable)}`);
    }
  }
}

export async function callLlmTriage(
  candidate: TriageCandidate,
  recentApprovedTitles: readonly string[],
  config: LlmTriageConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<LlmTriagePayload> {
  const userContent = JSON.stringify(
    {
      candidate: {
        title: candidate.title,
        excerpt: candidate.excerpt || "(无原文摘要，请仅基于标题与来源保守撰写)",
        url: candidate.url,
        sourceName: candidate.sourceName,
        sourceTrust: candidate.sourceTrust,
        itemType: candidate.itemType,
        ruleScore: candidate.score,
        currentTopicSlugs: candidate.topicSlugs,
        ...(candidate.points !== undefined ? { hnPoints: candidate.points } : {}),
      },
      recentApprovedTitles: recentApprovedTitles.slice(0, 30),
    },
    null,
    2,
  );

  const response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${config.apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userContent },
      ],
    }),
    signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`LLM HTTP ${response.status}${body ? `: ${body.slice(0, 120)}` : ""}`);
  }

  const envelope = (await response.json()) as {
    choices?: Array<{ message?: { content?: unknown } }>;
  };
  const content = envelope.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("LLM 返回内容为空");
  }

  const parsed = llmTriagePayloadSchema.safeParse(extractJsonObject(content));
  if (!parsed.success) {
    throw new Error(`LLM JSON 字段不合法：${parsed.error.issues.map((i) => i.path.join(".")).join(", ")}`);
  }
  return parsed.data;
}

async function runPool<T>(items: readonly T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  let index = 0;
  const lane = async () => {
    while (index < items.length) {
      const current = items[index++] as T;
      await worker(current);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
}

export async function runTriage(db: Database, options: TriageOptions): Promise<TriageSummary> {
  const { config, githubToken = null, fetchImpl = fetch } = options;
  const now = options.now ?? new Date();
  const concurrency = options.concurrency ?? DEFAULT_CONCURRENCY;
  const enrichApprovedLimit = options.enrichApprovedLimit ?? DEFAULT_ENRICH_APPROVED;

  const summary: TriageSummary = {
    processed: 0,
    approvedSuggested: 0,
    maybeSuggested: 0,
    rejectedSuggested: 0,
    autoApproved: 0,
    autoRejected: 0,
    keptPending: 0,
    enrichedApproved: 0,
    errors: [],
  };

  const [pendingRows, approvedNeedZh, recentApproved] = await Promise.all([
    db
      .select({
        id: feedItems.id,
        title: feedItems.title,
        titleZh: feedItems.titleZh,
        excerpt: feedItems.excerpt,
        summaryZh: feedItems.summaryZh,
        url: feedItems.url,
        itemType: feedItems.itemType,
        score: feedItems.score,
        topicSlugs: feedItems.topicSlugs,
        raw: feedItems.raw,
        sourceName: sources.name,
        sourceTrust: sources.trust,
      })
      .from(feedItems)
      .innerJoin(sources, eq(sources.id, feedItems.sourceId))
      .where(and(eq(feedItems.status, "pending"), sql`(${feedItems.raw} -> 'triage') is null`))
      .orderBy(desc(feedItems.score), sql`${feedItems.publishedAt} desc nulls last`, desc(feedItems.id))
      .limit(config.maxItems),
    enrichApprovedLimit > 0
      ? db
          .select({
            id: feedItems.id,
            title: feedItems.title,
            excerpt: feedItems.excerpt,
            summaryZh: feedItems.summaryZh,
            url: feedItems.url,
            itemType: feedItems.itemType,
            score: feedItems.score,
            topicSlugs: feedItems.topicSlugs,
            raw: feedItems.raw,
            sourceName: sources.name,
            sourceTrust: sources.trust,
          })
          .from(feedItems)
          .innerJoin(sources, eq(sources.id, feedItems.sourceId))
          .where(and(eq(feedItems.status, "approved"), isNull(feedItems.titleZh)))
          .orderBy(sql`${feedItems.publishedAt} desc nulls last`, desc(feedItems.id))
          .limit(enrichApprovedLimit)
      : Promise.resolve([]),
    db
      .select({ title: feedItems.title })
      .from(feedItems)
      .where(eq(feedItems.status, "approved"))
      .orderBy(sql`${feedItems.publishedAt} desc nulls last`, desc(feedItems.id))
      .limit(40),
  ]);

  const recentTitles = recentApproved.map((row) => row.title);

  await runPool(pendingRows, concurrency, async (row) => {
    try {
      const baseExcerpt = row.excerpt.trim();
      const extraExcerpt =
        baseExcerpt.length < SHORT_EXCERPT_THRESHOLD
          ? await fetchSupplementExcerpt(row.url, { githubToken, fetchImpl })
          : "";
      const points = typeof row.raw?.points === "number" ? row.raw.points : undefined;
      const payload = await callLlmTriage(
        {
          id: row.id,
          title: row.title,
          excerpt: extraExcerpt || baseExcerpt,
          url: row.url,
          sourceName: row.sourceName,
          sourceTrust: row.sourceTrust,
          itemType: row.itemType,
          score: row.score,
          topicSlugs: row.topicSlugs,
          points,
        },
        recentTitles,
        config,
        fetchImpl,
      );

      const triage: TriageSuggestion = {
        ...payload,
        model: config.model,
        triagedAt: now.toISOString(),
      };
      const titleZh = row.titleZh ?? triage.titleZh;
      const summaryZh = row.summaryZh ?? triage.summaryZh;
      const topicSlugs = triage.topicSlugs.length > 0 ? triage.topicSlugs : row.topicSlugs;
      const outcome = resolveTriageOutcome(triage.verdict, config.mode, summary.autoApproved, config.maxAutoApprove);
      if (outcome.status === "approved") summary.autoApproved += 1;
      else if (outcome.status === "rejected") summary.autoRejected += 1;
      else summary.keptPending += 1;

      await db
        .update(feedItems)
        .set({
          titleZh,
          summaryZh,
          topicSlugs,
          raw: { ...(row.raw ?? {}), triage },
          ...(outcome.status === "approved"
            ? { status: "approved" as const, approvedAt: now, decidedAt: now, rejectReason: null }
            : outcome.status === "rejected"
              ? { status: "rejected" as const, rejectReason: outcome.rejectReason, decidedAt: now, approvedAt: null }
              : {}),
          ...feedItemSearchValues({
            title: row.title,
            titleZh,
            excerpt: row.excerpt,
            summaryZh,
          }),
          updatedAt: now,
        })
        .where(and(eq(feedItems.id, row.id), eq(feedItems.status, "pending")));

      summary.processed += 1;
      if (triage.verdict === "approve") summary.approvedSuggested += 1;
      else if (triage.verdict === "maybe") summary.maybeSuggested += 1;
      else summary.rejectedSuggested += 1;
    } catch (error) {
      summary.errors.push({ id: row.id, title: row.title, message: errorMessage(error) });
    }
  });

  await runPool(approvedNeedZh, concurrency, async (row) => {
    try {
      const baseExcerpt = row.excerpt.trim();
      const extraExcerpt =
        baseExcerpt.length < SHORT_EXCERPT_THRESHOLD
          ? await fetchSupplementExcerpt(row.url, { githubToken, fetchImpl })
          : "";
      const payload = await callLlmTriage(
        {
          id: row.id,
          title: row.title,
          excerpt: extraExcerpt || baseExcerpt,
          url: row.url,
          sourceName: row.sourceName,
          sourceTrust: row.sourceTrust,
          itemType: row.itemType,
          score: row.score,
          topicSlugs: row.topicSlugs,
        },
        recentTitles,
        config,
        fetchImpl,
      );
      const summaryZh = row.summaryZh ?? payload.summaryZh;
      await db
        .update(feedItems)
        .set({
          titleZh: payload.titleZh,
          summaryZh,
          ...feedItemSearchValues({
            title: row.title,
            titleZh: payload.titleZh,
            excerpt: row.excerpt,
            summaryZh,
          }),
          updatedAt: now,
        })
        .where(and(eq(feedItems.id, row.id), eq(feedItems.status, "approved"), isNull(feedItems.titleZh)));
      summary.enrichedApproved += 1;
    } catch (error) {
      summary.errors.push({ id: row.id, title: row.title, message: errorMessage(error) });
    }
  });

  return summary;
}

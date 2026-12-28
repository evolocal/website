import { and, desc, eq, isNull, sql } from "drizzle-orm";

import { feedItems, sources, type Database } from "@/db";
import { createLogger, redactString, serializeError } from "@/lib/logger";
import { feedItemSearchValues } from "@/modules/content/content-values";
import type { FeedItemType, SourceTrust } from "@/modules/content/contracts";

import { assertNotAborted, combineAbortSignal, errorMessage } from "./http";
import { fetchSupplementExcerpt } from "./triage-excerpt";
import {
  extractJsonObject,
  llmTriagePayloadSchema,
  readLlmTriageConfig,
  resolveTriageOutcome,
  type LlmTriageConfig,
  type LlmTriagePayload,
  type TriageSuggestion,
} from "./triage-schema";

export { fetchSupplementExcerpt, readLlmTriageConfig, resolveTriageOutcome, type LlmTriageConfig };

export interface TriageCandidate {
  id: number;
  title: string;
  excerpt: string;
  url: string;
  sourceName: string;
  sourceTrust: SourceTrust;
  itemType: FeedItemType;
  score: number;
  points?: number;
}

interface TriageRuntimeOptions {
  githubToken?: string | null;
  now?: Date;
  concurrency?: number;
}

interface TriageEnrichmentOptions {
  enrichApprovedLimit?: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

export interface TriageOptions extends TriageRuntimeOptions, TriageEnrichmentOptions {
  config: LlmTriageConfig;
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

const DEFAULT_CONCURRENCY = 2;
const DEFAULT_ENRICH_APPROVED = 10;
const SHORT_EXCERPT_THRESHOLD = 80;
const LLM_TIMEOUT_MS = 30_000;
const LLM_ERROR_SNIPPET_LIMIT = 160;
const logger = createLogger("ingest:triage");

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
].join("\n");

function stripNul(value: string): string {
  return value.replaceAll("\u0000", "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function sanitizeTriagePayload(raw: unknown): unknown {
  if (!isRecord(raw)) return raw;
  return {
    ...raw,
    ...(typeof raw.reason === "string" ? { reason: stripNul(raw.reason) } : {}),
    ...(typeof raw.titleZh === "string" ? { titleZh: stripNul(raw.titleZh) } : {}),
    ...(typeof raw.summaryZh === "string" ? { summaryZh: stripNul(raw.summaryZh) } : {}),
  };
}

function extractChoiceContent(decoded: unknown): unknown {
  if (!isRecord(decoded) || !Array.isArray(decoded.choices)) return undefined;
  const first: unknown = decoded.choices[0];
  if (!isRecord(first) || !isRecord(first.message)) return undefined;
  return first.message.content;
}

function resolveConcurrency(value: number | undefined): number {
  if (value === undefined) return DEFAULT_CONCURRENCY;
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`Invalid triage concurrency: ${String(value)} (must be an integer >= 1)`);
  }
  return value;
}

export async function callLlmTriage(
  candidate: TriageCandidate,
  recentApprovedTitles: readonly string[],
  config: LlmTriageConfig,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<LlmTriagePayload> {
  assertNotAborted(signal);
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
        ...(candidate.points !== undefined ? { hnPoints: candidate.points } : {}),
      },
      recentApprovedTitles: recentApprovedTitles.slice(0, 30),
    },
    null,
    2,
  );

  const startedAt = Date.now();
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
    signal: combineAbortSignal(LLM_TIMEOUT_MS, signal),
  });
  assertNotAborted(signal);

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    const snippet = redactString(body.replace(/\s+/g, " ").trim()).slice(0, 120);
    throw new Error(`LLM HTTP ${response.status}${snippet ? `: ${snippet}` : ""}`);
  }

  const rawBody = await response.text();
  assertNotAborted(signal);
  let content: unknown;
  try {
    content = extractChoiceContent(JSON.parse(rawBody));
  } catch (error) {
    const bodySnippet = redactString(rawBody.replace(/\s+/g, " ").trim()).slice(0, LLM_ERROR_SNIPPET_LIMIT);
    logger.error("triage_llm_invalid_json", {
      candidate_id: candidate.id,
      model: config.model,
      status: response.status,
      elapsed_ms: Date.now() - startedAt,
      body_snippet: bodySnippet,
      error: serializeError(error),
    });
    throw new Error(
      `LLM 返回非 JSON 响应（HTTP ${response.status}）${bodySnippet ? `：${bodySnippet}` : ""}`,
    );
  }
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("LLM 返回内容为空");
  }

  const parsed = llmTriagePayloadSchema.safeParse(sanitizeTriagePayload(extractJsonObject(content)));
  if (!parsed.success) {
    throw new Error(`LLM JSON 字段不合法：${parsed.error.issues.map((i) => i.path.join(".")).join(", ")}`);
  }
  return parsed.data;
}

async function resolveCandidateExcerpt(
  row: { excerpt: string; url: string },
  githubToken: string | null,
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
): Promise<string> {
  const baseExcerpt = row.excerpt.trim();
  if (baseExcerpt.length >= SHORT_EXCERPT_THRESHOLD) return baseExcerpt;
  return (await fetchSupplementExcerpt(row.url, { githubToken, fetchImpl, signal })) || baseExcerpt;
}

async function runPool<T>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<void>,
  signal?: AbortSignal,
): Promise<void> {
  if (items.length === 0) return;
  const workerCount = Math.min(Math.max(1, Math.floor(limit)), items.length);
  const iterator = items.values();
  const lane = async () => {
    while (true) {
      if (signal?.aborted) return;
      const step = iterator.next();
      if (step.done) break;
      await worker(step.value);
    }
  };
  await Promise.all(Array.from({ length: workerCount }, lane));
}

export async function runTriage(db: Database, options: TriageOptions): Promise<TriageSummary> {
  const { config, githubToken = null, fetchImpl = fetch, signal } = options;
  const now = options.now ?? new Date();
  const concurrency = resolveConcurrency(options.concurrency);
  const enrichApprovedLimit = options.enrichApprovedLimit ?? DEFAULT_ENRICH_APPROVED;
  const startedAt = Date.now();
  const runId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `triage-${startedAt.toString(36)}`;
  const log = logger.child({ run_id: runId, model: config.model, mode: config.mode });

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
  if (signal?.aborted) return summary;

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
  log.info("triage_run_started", {
    pending_count: pendingRows.length,
    approved_need_zh_count: approvedNeedZh.length,
    max_items: config.maxItems,
    max_auto_approve: config.maxAutoApprove,
  });

  let inFlightAutoApproves = 0;
  await runPool(
    pendingRows,
    concurrency,
    async (row) => {
      if (signal?.aborted) return;
      try {
        const excerpt = await resolveCandidateExcerpt(row, githubToken, fetchImpl, signal);
        if (signal?.aborted) return;
        const points = typeof row.raw?.points === "number" ? row.raw.points : undefined;
        const payload = await callLlmTriage(
          {
            id: row.id,
            title: row.title,
            excerpt,
            url: row.url,
            sourceName: row.sourceName,
            sourceTrust: row.sourceTrust,
            itemType: row.itemType,
            score: row.score,
            points,
          },
          recentTitles,
          config,
          fetchImpl,
          signal,
        );
        if (signal?.aborted) return;

        const triage: TriageSuggestion = {
          ...payload,
          model: stripNul(config.model),
          triagedAt: now.toISOString(),
        };
        const titleZh = row.titleZh ?? triage.titleZh;
        const summaryZh = row.summaryZh ?? triage.summaryZh;
        const outcome = resolveTriageOutcome(
          triage.verdict,
          config.mode,
          summary.autoApproved + inFlightAutoApproves,
          config.maxAutoApprove,
        );
        if (signal?.aborted) return;
        const reservedApprove = outcome.status === "approved";
        if (reservedApprove) inFlightAutoApproves += 1;

        let updated: Array<{ id: number }>;
        try {
          updated = await db
            .update(feedItems)
            .set({
              titleZh,
              summaryZh,
              raw: sql<Record<string, unknown>>`case when jsonb_typeof(${feedItems.raw}) = 'object' then ${feedItems.raw} else '{}'::jsonb end || ${JSON.stringify({ triage })}::jsonb`,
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
            .where(and(eq(feedItems.id, row.id), eq(feedItems.status, "pending")))
            .returning({ id: feedItems.id });
        } finally {
          if (reservedApprove) inFlightAutoApproves -= 1;
        }

        if (updated.length === 0) return;

        if (outcome.status === "approved") summary.autoApproved += 1;
        else if (outcome.status === "rejected") summary.autoRejected += 1;
        else summary.keptPending += 1;

        summary.processed += 1;
        if (triage.verdict === "approve") summary.approvedSuggested += 1;
        else if (triage.verdict === "maybe") summary.maybeSuggested += 1;
        else summary.rejectedSuggested += 1;
      } catch (error) {
        if (signal?.aborted) return;
        log.warn("triage_item_failed", {
          stage: "pending",
          item_id: row.id,
          title: row.title,
          source: row.sourceName,
          error: serializeError(error),
        });
        summary.errors.push({ id: row.id, title: row.title, message: errorMessage(error) });
      }
    },
    signal,
  );

  if (!signal?.aborted) {
    await runPool(
      approvedNeedZh,
      concurrency,
      async (row) => {
        if (signal?.aborted) return;
        try {
          const excerpt = await resolveCandidateExcerpt(row, githubToken, fetchImpl, signal);
          if (signal?.aborted) return;
          const payload = await callLlmTriage(
            {
              id: row.id,
              title: row.title,
              excerpt,
              url: row.url,
              sourceName: row.sourceName,
              sourceTrust: row.sourceTrust,
              itemType: row.itemType,
              score: row.score,
            },
            recentTitles,
            config,
            fetchImpl,
            signal,
          );
          if (signal?.aborted) return;
          const summaryZh = row.summaryZh ?? payload.summaryZh;
          const updated = await db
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
            .where(and(eq(feedItems.id, row.id), eq(feedItems.status, "approved"), isNull(feedItems.titleZh)))
            .returning({ id: feedItems.id });
          if (updated.length > 0) {
            summary.enrichedApproved += 1;
          }
        } catch (error) {
          if (signal?.aborted) return;
          log.warn("triage_item_failed", {
            stage: "enrich_approved",
            item_id: row.id,
            title: row.title,
            source: row.sourceName,
            error: serializeError(error),
          });
          summary.errors.push({ id: row.id, title: row.title, message: errorMessage(error) });
        }
      },
      signal,
    );
  }

  log.info("triage_run_completed", {
    processed: summary.processed,
    approved_suggested: summary.approvedSuggested,
    maybe_suggested: summary.maybeSuggested,
    rejected_suggested: summary.rejectedSuggested,
    auto_approved: summary.autoApproved,
    auto_rejected: summary.autoRejected,
    kept_pending: summary.keptPending,
    enriched_approved: summary.enrichedApproved,
    error_count: summary.errors.length,
    elapsed_ms: Date.now() - startedAt,
  });

  return summary;
}

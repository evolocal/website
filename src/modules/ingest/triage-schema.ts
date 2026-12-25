import { z } from "zod";

export const TRIAGE_VERDICTS = ["approve", "maybe", "reject"] as const;
export type TriageVerdict = (typeof TRIAGE_VERDICTS)[number];

export const TRIAGE_MODES = ["auto", "strict", "draft"] as const;
export type TriageMode = (typeof TRIAGE_MODES)[number];

export const TRIAGE_VERDICT_LABELS: Record<TriageVerdict, string> = {
  approve: "AI 推荐",
  maybe: "AI 待定",
  reject: "AI 建议拒绝",
};

export const triageSuggestionSchema = z.object({
  verdict: z.enum(TRIAGE_VERDICTS),
  reason: z.string().trim().min(1).max(160),
  titleZh: z.string().trim().min(1).max(200),
  summaryZh: z.string().trim().min(1).max(500),
  model: z.string().trim().min(1).max(100),
  triagedAt: z.iso.datetime(),
});
export type TriageSuggestion = z.infer<typeof triageSuggestionSchema>;

export const llmTriagePayloadSchema = z.object({
  verdict: z.enum(TRIAGE_VERDICTS),
  reason: z.string().trim().min(1).max(160),
  titleZh: z.string().trim().min(1).max(200),
  summaryZh: z.string().trim().min(1).max(500),
});
export type LlmTriagePayload = z.infer<typeof llmTriagePayloadSchema>;

export function parseTriage(raw: Record<string, unknown> | null | undefined): TriageSuggestion | null {
  if (!raw || typeof raw !== "object" || !("triage" in raw)) return null;
  const parsed = triageSuggestionSchema.safeParse(raw.triage);
  return parsed.success ? parsed.data : null;
}

export function extractJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = (fenced?.[1] ?? trimmed).trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("模型返回中不包含有效 JSON 对象");
  }
  return JSON.parse(candidate.slice(start, end + 1)) as unknown;
}

export interface LlmTriageConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  mode: TriageMode;
  maxItems: number;
  maxAutoApprove: number;
}

const DEFAULT_BASE_URL = "https://api.openai.com/v1";
const DEFAULT_MODEL = "gpt-4o-mini";
const DEFAULT_MODE: TriageMode = "auto";
const DEFAULT_MAX_ITEMS = 25;
const DEFAULT_MAX_AUTO_APPROVE = 8;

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

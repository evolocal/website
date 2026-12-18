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

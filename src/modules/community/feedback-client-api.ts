"use client";

import { z } from "zod";

import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import {
  FEEDBACK_MAX_TICKETS_PER_HOUR,
  feedbackSubmitResultSchema,
  feedbackTicketInputSchema,
  myFeedbackTicketSchema,
  type FeedbackSubmitResult,
  type FeedbackTicketInput,
  type MyFeedbackTicket,
} from "@/modules/community/feedback-contracts";

const MY_FEEDBACK_COLUMNS = [
  "id",
  "schema_version",
  "source",
  "category",
  "title",
  "description",
  "status",
  "error_code",
  "app_version",
  "os_platform",
  "hardware_label",
  "hardware_class",
  "diagnostics",
  "admin_reply",
  "admin_replied_at",
  "admin_replied_by",
  "github_issue_repo",
  "github_issue_number",
  "github_issue_url",
  "created_at",
  "updated_at",
].join(", ");

const errorBodySchema = z.object({
  error: z.string().optional(),
  limit_per_hour: z.number().optional(),
});

function requireClient() {
  const client = getSupabaseBrowserClient();
  if (!client) {
    throw new Error("未配置 Supabase 连接（请设置 NEXT_PUBLIC_SUPABASE_URL 与 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY）");
  }
  return client;
}

function mapFeedbackErrorMessage(code: string | undefined, status: number, limitPerHour?: number): string {
  switch (code) {
    case "missing_bearer_token":
    case "empty_bearer_token":
    case "invalid_or_expired_token":
      return "登录状态已失效，请重新使用 GitHub 登录。";
    case "github_identity_required":
    case "github_profile_sync_failed":
    case "profile_unavailable":
      return "需要已验证的 GitHub 账号才能提交反馈，请重新登录。";
    case "account_blocked":
      return "当前账号已被限制提交，如有疑问请通过 GitHub Issues 联系维护者。";
    case "payload_too_large":
      return "提交内容超出 64 KiB 上限，请精简描述或诊断信息后重试。";
    case "rate_limit_exceeded":
      return `提交过于频繁，每小时最多提交 ${limitPerHour ?? FEEDBACK_MAX_TICKETS_PER_HOUR} 条反馈，请稍后再试。`;
    case "empty_payload":
    case "invalid_payload":
    case "invalid_title":
      return "请检查表单字段（标题不能为空且不超过 140 字）。";
    default:
      return code ? `提交失败（${code}）` : `提交失败（HTTP ${status}）`;
  }
}

export async function submitFeedbackTicket(
  input: z.input<typeof feedbackTicketInputSchema>,
): Promise<FeedbackSubmitResult> {
  const validated: FeedbackTicketInput = feedbackTicketInputSchema.parse(input);
  const client = requireClient();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";
  if (!url || !publishableKey) {
    throw new Error("未配置 Supabase 服务地址。");
  }

  const { data } = await client.auth.getSession();
  const token = data.session?.access_token;
  if (!token) {
    throw new Error("请先使用 GitHub 登录。");
  }

  const endpoint = `${url.replace(/\/+$/, "")}/functions/v1/inferyard-feedback`;
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        apikey: publishableKey,
      },
      body: JSON.stringify(validated),
    });
  } catch (err) {
    throw new Error(err instanceof Error ? `网络请求失败：${err.message}` : "无法连接到反馈服务。");
  }

  const rawBody: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const parsedErr = errorBodySchema.safeParse(rawBody);
    const code = parsedErr.success ? parsedErr.data.error : undefined;
    const limit = parsedErr.success ? parsedErr.data.limit_per_hour : undefined;
    throw new Error(mapFeedbackErrorMessage(code, response.status, limit));
  }

  const parsed = feedbackSubmitResultSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new Error("反馈已提交，但服务端返回格式异常，请前往「我的空间」查看。");
  }
  return parsed.data;
}

export async function fetchMyFeedbackTickets(): Promise<MyFeedbackTicket[]> {
  const client = requireClient();
  const { data, error } = await client
    .from("feedback_tickets")
    .select(MY_FEEDBACK_COLUMNS)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(200);
  if (error) {
    throw new Error(error.message);
  }
  const parsed = z.array(myFeedbackTicketSchema).safeParse(data ?? []);
  if (!parsed.success) {
    throw new Error("反馈记录数据格式异常，请刷新重试。");
  }
  return parsed.data;
}

export async function closeMyFeedbackTicket(id: number): Promise<void> {
  const client = requireClient();
  const { error } = await client.rpc("close_my_feedback_ticket", { p_id: id });
  if (error) {
    throw new Error("关闭反馈失败，请稍后重试。");
  }
}

export async function deleteMyFeedbackTicket(id: number): Promise<void> {
  const client = requireClient();
  const { data, error } = await client.rpc("delete_my_feedback_ticket", { p_id: id });
  if (error) {
    throw new Error("删除反馈失败，请稍后重试。");
  }
  if (data !== true) {
    throw new Error("反馈记录不存在或已被删除，请刷新后重试。");
  }
}

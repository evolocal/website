import { describe, expect, it } from "vitest";

import {
  COMMUNITY_SUBMISSION_SCHEMA_VERSION,
  communitySubmissionInputSchema,
} from "@/modules/community/contracts";
import { toolInputSchema } from "@/modules/content/schemas";
import {
  FEEDBACK_ATTACHMENTS_BUCKET,
  FEEDBACK_DESCRIPTION_MAX_LEN,
  FEEDBACK_HARDWARE_LABEL_MAX_LEN,
  FEEDBACK_TICKET_SCHEMA_VERSION,
  FEEDBACK_TITLE_MAX_LEN,
  MAX_FEEDBACK_ATTACHMENTS,
  MAX_FEEDBACK_ATTACHMENT_BYTES,
  MAX_FEEDBACK_ATTACHMENT_FILENAME_LEN,
  MAX_FEEDBACK_MULTIPART_BYTES,
  codePointLength,
  defaultGitHubRepoForSource,
  feedbackAttachmentSchema,
  feedbackSubmitResultSchema,
  feedbackTicketInputSchema,
  myFeedbackTicketSchema,
  resolveMeSignInNextPath,
} from "@/modules/community/feedback-contracts";
import {
  buildGitHubIssueFallbackUrl,
  formatGitHubIssueMarkdown,
  parseGitHubIssueUrl,
  type HydratedFeedbackTicket,
} from "../supabase/functions/admin-api/handlers-feedback";
import {
  FEEDBACK_ATTACHMENTS_BUCKET as EDGE_BUCKET,
  MAX_FEEDBACK_ATTACHMENTS as EDGE_MAX_ATTACHMENTS,
  MAX_FEEDBACK_ATTACHMENT_BYTES as EDGE_MAX_BYTES,
  MAX_FEEDBACK_ATTACHMENT_FILENAME_LEN as EDGE_MAX_FILENAME_LEN,
  MAX_FEEDBACK_MULTIPART_BYTES as EDGE_MAX_MULTIPART_BYTES,
} from "../supabase/functions/inferyard-feedback/attachments";
import { parseFeedbackTicket } from "../supabase/functions/inferyard-feedback/validate";

function makeHydratedTicket(overrides: Partial<HydratedFeedbackTicket> = {}): HydratedFeedbackTicket {
  return {
    id: 42,
    user_id: "11111111-1111-1111-1111-111111111111",
    schema_version: FEEDBACK_TICKET_SCHEMA_VERSION,
    source: "studio",
    category: "bug",
    title: "Metal 后端 OOM",
    description: "加载 70B 模型时崩溃",
    status: "open",
    error_code: "ERR_METAL_OOM",
    app_version: "0.4.2",
    os_platform: "darwin-arm64",
    hardware_label: "Apple M4 Max 64GB",
    hardware_class: "apple-m4-max-64g",
    diagnostics: {
      log_tail: "SECRET_LOCAL_LOG_LINE",
      error_details: "PRIVATE_STACK_TRACE",
      exit_code: 137,
    },
    attachments: [],
    admin_reply: "",
    admin_replied_at: null,
    admin_replied_by: null,
    github_issue_repo: null,
    github_issue_number: null,
    github_issue_url: null,
    created_at: "2026-12-13T10:00:00.000Z",
    updated_at: "2026-12-13T10:00:00.000Z",
    github_login: "alice",
    avatar_url: "",
    ...overrides,
  };
}

describe("feedback-contracts schema, helpers & edge parity", () => {
  const minimalValid = {
    schema_version: FEEDBACK_TICKET_SCHEMA_VERSION,
    source: "studio" as const,
    category: "bug" as const,
    title: "  Studio 启动 llama-server 失败  ",
  };

  it("parses minimal and full payloads identically in Zod and Edge validator", () => {
    const zodMinimal = feedbackTicketInputSchema.parse(minimalValid);
    const edgeMinimal = parseFeedbackTicket(minimalValid);
    expect(edgeMinimal).toEqual(zodMinimal);
    expect(zodMinimal).toEqual({
      schema_version: "feedback-ticket.v1",
      source: "studio",
      category: "bug",
      title: "Studio 启动 llama-server 失败",
      description: "",
      error_code: "",
      app_version: "",
      os_platform: "",
      hardware_label: "",
      hardware_class: "",
      diagnostics: null,
    });

    const fullValid = {
      schema_version: FEEDBACK_TICKET_SCHEMA_VERSION,
      source: "cli" as const,
      category: "model_request" as const,
      title: "支持 Qwen3.5 35B MoE",
      description: "第一行\r\n第二行\n第三行",
      error_code: "ERR_MODEL_UNSUPPORTED",
      app_version: "0.4.2",
      os_platform: "darwin-arm64",
      hardware_label: "Apple M4 Max 64GB",
      hardware_class: "apple-m4-max-64g",
      diagnostics: { engine: "llama-cpp", exit_code: 1, gpu_layers: 99 },
    };
    expect(parseFeedbackTicket(fullValid)).toEqual(feedbackTicketInputSchema.parse(fullValid));
  });

  it("enforces exact boundary lengths and rejects invalid enums or non-object diagnostics", () => {
    const maxBoundary = {
      schema_version: FEEDBACK_TICKET_SCHEMA_VERSION,
      source: "web" as const,
      category: "feature" as const,
      title: "a".repeat(FEEDBACK_TITLE_MAX_LEN),
      description: "b".repeat(FEEDBACK_DESCRIPTION_MAX_LEN),
      error_code: "c".repeat(120),
      app_version: "d".repeat(64),
      os_platform: "e".repeat(64),
      hardware_label: "f".repeat(FEEDBACK_HARDWARE_LABEL_MAX_LEN),
      hardware_class: "g".repeat(120),
      diagnostics: null,
    };
    expect(feedbackTicketInputSchema.safeParse(maxBoundary).success).toBe(true);
    expect(parseFeedbackTicket(maxBoundary)).toEqual(maxBoundary);

    const invalidCases: Record<string, unknown>[] = [
      { ...minimalValid, schema_version: "feedback-ticket.v2" },
      { ...minimalValid, source: "mobile" },
      { ...minimalValid, category: "question" },
      { ...minimalValid, title: "   \n\t  " },
      { ...minimalValid, title: "a".repeat(FEEDBACK_TITLE_MAX_LEN + 1) },
      { ...minimalValid, description: "b".repeat(FEEDBACK_DESCRIPTION_MAX_LEN + 1) },
      { ...minimalValid, error_code: "c".repeat(121) },
      { ...minimalValid, app_version: "d".repeat(65) },
      { ...minimalValid, os_platform: "e".repeat(65) },
      { ...minimalValid, hardware_label: "f".repeat(FEEDBACK_HARDWARE_LABEL_MAX_LEN + 1) },
      { ...minimalValid, hardware_class: "g".repeat(121) },
      { ...minimalValid, description: null },
      { ...minimalValid, diagnostics: ["not-an-object"] },
      { ...minimalValid, diagnostics: "string-not-allowed" },
    ];

    for (const sample of invalidCases) {
      expect(feedbackTicketInputSchema.safeParse(sample).success).toBe(false);
      expect(() => parseFeedbackTicket(sample)).toThrow();
    }
  });

  it("counts Unicode code points identically across Zod, Edge validator, and UI helper for supplementary-plane characters", () => {
    const title140 = "测".repeat(139) + "\u{20000}";
    const title141 = "测".repeat(140) + "\u{20000}";
    expect(title140.length).toBe(141);
    expect(codePointLength(title140)).toBe(140);
    expect(codePointLength(title141)).toBe(141);

    const desc4000 = "测".repeat(3999) + "\u{20000}";
    const desc4001 = "测".repeat(4000) + "\u{20000}";
    const hw160 = "测".repeat(159) + "\u{20000}";
    const hw161 = "测".repeat(160) + "\u{20000}";

    const validUnicode = {
      ...minimalValid,
      title: title140,
      description: desc4000,
      hardware_label: hw160,
    };
    expect(feedbackTicketInputSchema.safeParse(validUnicode).success).toBe(true);
    expect(parseFeedbackTicket(validUnicode).title).toBe(title140);

    const emojiTitle100 = "🔥".repeat(100);
    expect(emojiTitle100.length).toBe(200);
    expect(codePointLength(emojiTitle100)).toBe(100);
    const emojiPayload = { ...minimalValid, title: emojiTitle100 };
    expect(feedbackTicketInputSchema.parse(emojiPayload)).toEqual(parseFeedbackTicket(emojiPayload));
    expect(feedbackTicketInputSchema.safeParse({ ...minimalValid, title: "🔥".repeat(140) }).success).toBe(true);
    expect(feedbackTicketInputSchema.safeParse({ ...minimalValid, title: "🔥".repeat(141) }).success).toBe(false);

    for (const overLimit of [
      { ...minimalValid, title: title141 },
      { ...minimalValid, description: desc4001 },
      { ...minimalValid, hardware_label: hw161 },
    ]) {
      expect(feedbackTicketInputSchema.safeParse(overLimit).success).toBe(false);
      expect(() => parseFeedbackTicket(overLimit)).toThrow();
    }

    const hwNormalized = communitySubmissionInputSchema.parse({
      schema_version: COMMUNITY_SUBMISSION_SCHEMA_VERSION,
      source_manifest_sha256: "a".repeat(64),
      artifact_id: "qwen3-8b-q4",
      engine: "llama-cpp",
      backend: "metal",
      suite: "zh-core",
      bundle_version: "3.1.0",
      scorer_version: "phase2.v3",
      reasoning_mode: "off",
      speed_metric: "decode_tps",
      speed_tps: 42.5,
      passed: 80,
      total: 100,
      pass_rate: 0.8,
      peak_mem_bytes: 4_000_000_000,
      hardware_label: "Apple M4 Max 64GB",
      hardware_class: "apple-m4-max-64gb",
      hardware_spec: {
        vendor: "apple",
        accelerator: "unified",
        chip_family: "  Apple M4 MAX  ",
        ram_gb: 64.26,
        vram_gb: null,
      },
    });
    expect(hwNormalized.hardware_spec).toEqual({
      vendor: "apple",
      accelerator: "unified",
      chip_family: "Apple M4 Max",
      ram_gb: 64.3,
      vram_gb: null,
    });

    const hwBlankChip = communitySubmissionInputSchema.parse({
      schema_version: COMMUNITY_SUBMISSION_SCHEMA_VERSION,
      source_manifest_sha256: "a".repeat(64),
      artifact_id: "qwen3-8b-q4",
      engine: "llama-cpp",
      backend: "cuda",
      suite: "zh-core",
      bundle_version: "3.1.0",
      scorer_version: "phase2.v3",
      reasoning_mode: "off",
      speed_metric: "decode_tps",
      speed_tps: 42.5,
      passed: 80,
      total: 100,
      pass_rate: 0.8,
      peak_mem_bytes: 4_000_000_000,
      hardware_label: "NVIDIA RTX 4090 24GB",
      hardware_class: "nvidia-rtx-4090-24gb",
      hardware_spec: {
        vendor: "nvidia",
        accelerator: "gpu",
        chip_family: "   ",
        ram_gb: 63.94,
        vram_gb: 24.06,
      },
    });
    expect(hwBlankChip.hardware_spec).toEqual({
      vendor: "nvidia",
      accelerator: "gpu",
      chip_family: null,
      ram_gb: 63.9,
      vram_gb: 24.1,
    });

    const parsedTool = toolInputSchema.parse({
      slug: "ollama",
      name: "Ollama",
      tagline: "Run open LLMs locally with one command",
      summary: "Cross-platform local model runtime powered by llama.cpp for developers and enthusiasts.",
      bestFor: "Developers wanting local models",
      highlights: ["One-command pull", "OpenAI REST API", "Local quantized models"],
      category: "inference",
      platforms: ["macos", "linux", "macos", "docker", "linux"],
      license: "MIT",
      isOpenSource: true,
      pricing: "open",
      hardware: "cpu",
      websiteUrl: "https://ollama.com",
    });
    expect(parsedTool.platforms).toEqual(["macos", "linux", "docker"]);
  });

  it("maps sources to default repos, validates GitHub issue URLs, and preserves safe /me feedback hashes", () => {
    expect(defaultGitHubRepoForSource("studio")).toBe("evolocal/inferyard");
    expect(defaultGitHubRepoForSource("cli")).toBe("evolocal/inferyard");
    expect(defaultGitHubRepoForSource("web")).toBe("evolocal/website");

    expect(resolveMeSignInNextPath("")).toBe("/me");
    expect(resolveMeSignInNextPath("#feedback-42")).toBe("/me#feedback-42");
    expect(resolveMeSignInNextPath("#evil")).toBe("/me");
    expect(resolveMeSignInNextPath("#//other")).toBe("/me");
    expect(resolveMeSignInNextPath("#feedback-42?x=1")).toBe("/me");
    expect(resolveMeSignInNextPath("#feedback-abc")).toBe("/me");

    expect(parseGitHubIssueUrl("https://github.com/evolocal/inferyard/issues/42")).toEqual({
      repo: "evolocal/inferyard",
      issueNumber: 42,
      url: "https://github.com/evolocal/inferyard/issues/42",
    });
    expect(parseGitHubIssueUrl("https://github.com/evolocal/website/issues/7/")).toEqual({
      repo: "evolocal/website",
      issueNumber: 7,
      url: "https://github.com/evolocal/website/issues/7",
    });
    expect(parseGitHubIssueUrl("https://github.com/evolocal/inferyard/pull/42")).toBeNull();
    expect(parseGitHubIssueUrl("http://github.com/evolocal/inferyard/issues/42")).toBeNull();
    expect(parseGitHubIssueUrl("https://evil.example/evolocal/inferyard/issues/42")).toBeNull();
    expect(parseGitHubIssueUrl("https://github.com/evolocal/inferyard/issues/0")).toBeNull();
  });

  it("builds public GitHub Issue Markdown without leaking diagnostics and bounds prefilled URL length", () => {
    const ticket = makeHydratedTicket();
    const markdown = formatGitHubIssueMarkdown(ticket, {
      siteUrl: "https://evolocal.ai/",
    });
    expect(markdown).toContain("| 反馈编号 | #42 |");
    expect(markdown).toContain("| 提交者 | @alice |");
    expect(markdown).toContain("| 错误码 | `ERR_METAL_OOM` |");
    expect(markdown).toContain("加载 70B 模型时崩溃");
    expect(markdown).toContain("详细脱敏诊断包请在管理后台工单 #42 查看，未自动公开。");
    expect(markdown).toContain("https://evolocal.ai/admin/feedback?q=%2342");
    expect(markdown).not.toContain("log_tail");
    expect(markdown).not.toContain("SECRET_LOCAL_LOG_LINE");
    expect(markdown).not.toContain("error_details");
    expect(markdown).not.toContain("PRIVATE_STACK_TRACE");
    expect(markdown).not.toContain("```json");

    const longCjkTicket = makeHydratedTicket({
      description: "中文测试".repeat(1000),
    });
    expect(codePointLength(longCjkTicket.description)).toBe(4000);
    const url = buildGitHubIssueFallbackUrl("evolocal/inferyard", longCjkTicket);
    expect(Buffer.byteLength(url, "utf8")).toBeLessThanOrEqual(6000);
    expect(url).not.toContain("SECRET_LOCAL_LOG_LINE");
    expect(url).not.toContain("PRIVATE_STACK_TRACE");

    const parsed = new URL(url);
    expect(parsed.origin).toBe("https://github.com");
    expect(parsed.pathname).toBe("/evolocal/inferyard/issues/new");
    expect(parsed.searchParams.get("title")).toBe("[Bug 反馈] Metal 后端 OOM");
    expect(parsed.searchParams.get("labels")).toBe("bug");
    const body = parsed.searchParams.get("body") ?? "";
    expect(body).toContain("…（完整内容请查看管理后台）");
    expect(body).toContain("详细脱敏诊断包请在管理后台工单 #42 查看，未自动公开。");
    expect(body).not.toContain("log_tail");
    expect(body).not.toContain("error_details");
  });

  it("keeps attachment constants & Zod schemas aligned with edge attachment module", () => {
    expect(FEEDBACK_ATTACHMENTS_BUCKET).toBe(EDGE_BUCKET);
    expect(MAX_FEEDBACK_ATTACHMENTS).toBe(EDGE_MAX_ATTACHMENTS);
    expect(MAX_FEEDBACK_ATTACHMENT_BYTES).toBe(EDGE_MAX_BYTES);
    expect(MAX_FEEDBACK_MULTIPART_BYTES).toBe(EDGE_MAX_MULTIPART_BYTES);
    expect(MAX_FEEDBACK_ATTACHMENT_FILENAME_LEN).toBe(EDGE_MAX_FILENAME_LEN);

    const validAtt = {
      path: "11111111-1111-1111-1111-111111111111/42/a.png",
      filename: "crash.png",
      content_type: "image/png" as const,
      size_bytes: 2048,
      width: 1280,
      height: 720,
    };
    expect(feedbackAttachmentSchema.parse(validAtt)).toEqual(validAtt);
    expect(
      feedbackAttachmentSchema.safeParse({ ...validAtt, content_type: "image/svg+xml" }).success,
    ).toBe(false);

    expect(
      feedbackSubmitResultSchema.parse({
        outcome: "created",
        ticket_id: 42,
        status: "open",
        workspace_url: "https://evolocal.ai/me#feedback-42",
        attachments_count: 2,
      }).attachments_count,
    ).toBe(2);

    expect(
      feedbackSubmitResultSchema.safeParse({
        outcome: "created",
        ticket_id: 42,
        status: "open",
        workspace_url: "/me#feedback-42",
      }).success,
    ).toBe(true);

    for (const badUrl of [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "//evil.com/me",
      "/\\evil.com/me",
      "/me\u0000#feedback-42",
      " https://evolocal.ai/me",
      "not-a-url",
    ]) {
      expect(
        feedbackSubmitResultSchema.safeParse({
          outcome: "created",
          ticket_id: 42,
          status: "open",
          workspace_url: badUrl,
        }).success,
        badUrl,
      ).toBe(false);
    }

    const baseSubmission = {
      schema_version: COMMUNITY_SUBMISSION_SCHEMA_VERSION,
      source_manifest_sha256: "a".repeat(64),
      artifact_id: "qwen3-8b-q4",
      engine: "llama-cpp",
      backend: "metal",
      suite: "zh-core",
      bundle_version: "3.1.0",
      scorer_version: "phase2.v3",
      reasoning_mode: "off" as const,
      speed_metric: "decode_tps" as const,
      speed_tps: 42.5,
      passed: 80,
      total: 100,
      pass_rate: 0.8,
      peak_mem_bytes: 4_000_000_000,
      hardware_label: "Apple M4 Max 64GB",
      hardware_class: "apple-m4-max-64gb",
    };
    expect(communitySubmissionInputSchema.safeParse(baseSubmission).success).toBe(true);
    for (const field of [
      "artifact_id",
      "model_source_ref",
      "model_title",
      "model_quantization",
      "model_publisher",
      "hardware_label",
      "note",
    ] as const) {
      expect(
        communitySubmissionInputSchema.safeParse({
          ...baseSubmission,
          [field]: `bad\u0000${field}`,
        }).success,
        field,
      ).toBe(false);
    }
    expect(
      communitySubmissionInputSchema.safeParse({
        ...baseSubmission,
        bundle_version: "3.1.\u0000",
      }).success,
    ).toBe(false);

    const baseRow = {
      id: 42,
      schema_version: FEEDBACK_TICKET_SCHEMA_VERSION,
      source: "web",
      category: "bug",
      title: "Sample",
      description: "",
      status: "open",
      error_code: "",
      app_version: "",
      os_platform: "",
      hardware_label: "",
      hardware_class: "",
      diagnostics: null,
      admin_reply: "",
      admin_replied_at: null,
      admin_replied_by: null,
      github_issue_repo: null,
      github_issue_number: null,
      github_issue_url: null,
      created_at: "2026-12-13T10:00:00.000Z",
      updated_at: "2026-12-13T10:00:00.000Z",
    };
    expect(myFeedbackTicketSchema.parse(baseRow).attachments).toEqual([]);
    expect(myFeedbackTicketSchema.parse({ ...baseRow, attachments: [validAtt] }).attachments).toEqual([
      validAtt,
    ]);
    expect(
      myFeedbackTicketSchema.safeParse({
        ...baseRow,
        attachments: [validAtt, validAtt, validAtt, validAtt],
      }).success,
    ).toBe(false);
  });
});

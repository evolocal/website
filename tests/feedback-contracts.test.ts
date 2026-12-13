import { describe, expect, it } from "vitest";

import {
  FEEDBACK_DESCRIPTION_MAX_LEN,
  FEEDBACK_TICKET_SCHEMA_VERSION,
  FEEDBACK_TITLE_MAX_LEN,
  buildFeedbackIssueMarkdown,
  buildPrefilledGitHubIssueUrl,
  defaultGitHubRepoForSource,
  feedbackTicketInputSchema,
  parseGitHubIssueUrl,
} from "@/modules/community/feedback-contracts";
import { parseFeedbackTicket } from "../supabase/functions/inferyard-feedback/validate";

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
      hardware_label: "f".repeat(160),
      hardware_class: "g".repeat(120),
      diagnostics: null,
    };
    expect(feedbackTicketInputSchema.safeParse(maxBoundary).success).toBe(true);
    expect(() => parseFeedbackTicket(maxBoundary)).not.toThrow();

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
      { ...minimalValid, hardware_label: "f".repeat(161) },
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

  it("maps sources to default repos and validates GitHub issue URLs", () => {
    expect(defaultGitHubRepoForSource("studio")).toBe("sunny0826/inferyard");
    expect(defaultGitHubRepoForSource("cli")).toBe("sunny0826/inferyard");
    expect(defaultGitHubRepoForSource("web")).toBe("local-ai-club/website");

    expect(parseGitHubIssueUrl("https://github.com/sunny0826/inferyard/issues/42")).toEqual({
      repo: "sunny0826/inferyard",
      issueNumber: 42,
      url: "https://github.com/sunny0826/inferyard/issues/42",
    });
    expect(parseGitHubIssueUrl("https://github.com/local-ai-club/website/issues/7/")).toEqual({
      repo: "local-ai-club/website",
      issueNumber: 7,
      url: "https://github.com/local-ai-club/website/issues/7",
    });
    expect(parseGitHubIssueUrl("https://github.com/sunny0826/inferyard/pull/42")).toBeNull();
    expect(parseGitHubIssueUrl("http://github.com/sunny0826/inferyard/issues/42")).toBeNull();
    expect(parseGitHubIssueUrl("https://evil.example/sunny0826/inferyard/issues/42")).toBeNull();
    expect(parseGitHubIssueUrl("https://github.com/sunny0826/inferyard/issues/0")).toBeNull();
  });

  it("builds structured Markdown and bounded prefilled GitHub Issue URLs", () => {
    const bigDiagnostics = { log: "x".repeat(5000), exit_code: 137 };
    const markdown = buildFeedbackIssueMarkdown(
      {
        id: 42,
        category: "bug",
        source: "studio",
        title: "Metal 后端 OOM",
        description: "加载 70B 模型时崩溃",
        error_code: "ERR_METAL_OOM",
        app_version: "0.4.2",
        os_platform: "darwin-arm64",
        hardware_label: "Apple M4 Max 64GB",
        hardware_class: "apple-m4-max-64g",
        github_login: "alice",
        diagnostics: bigDiagnostics,
      },
      { siteUrl: "https://local-ai.guoxudong.io/" },
    );
    expect(markdown).toContain("| 反馈编号 | #42 |");
    expect(markdown).toContain("| 提交者 | @alice |");
    expect(markdown).toContain("| 错误码 | `ERR_METAL_OOM` |");
    expect(markdown).toContain("<details>");
    expect(markdown).toContain("https://local-ai.guoxudong.io/admin/feedback?q=%2342");

    const url = buildPrefilledGitHubIssueUrl("sunny0826/inferyard", {
      id: 42,
      category: "bug",
      source: "studio",
      title: "Metal 后端 OOM",
      description: "加载 70B 模型时崩溃",
      github_login: "alice",
      diagnostics: bigDiagnostics,
    });
    const parsed = new URL(url);
    expect(parsed.origin).toBe("https://github.com");
    expect(parsed.pathname).toBe("/sunny0826/inferyard/issues/new");
    expect(parsed.searchParams.get("title")).toBe("[Bug 反馈] Metal 后端 OOM");
    expect(parsed.searchParams.get("labels")).toBe("bug");
    expect(parsed.searchParams.get("body")).toContain("[truncated, see admin console]");
  });
});

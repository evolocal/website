import { describe, expect, it } from "vitest";

import { buildAdminFeedbackPatch } from "@/modules/community/feedback-contracts";
import {
  buildGitHubIssueFallbackUrl,
  createGitHubIssueForTicket,
  formatGitHubIssueMarkdown,
  handleFeedbackAction,
  isAllowedGitHubRepo,
  validateFeedbackUpdate,
  type FeedbackTicketRow,
  type HydratedFeedbackTicket,
} from "../supabase/functions/admin-api/handlers-feedback";

function makeTicket(overrides: Partial<HydratedFeedbackTicket> = {}): HydratedFeedbackTicket {
  return {
    id: 42,
    user_id: "11111111-1111-1111-1111-111111111111",
    schema_version: "feedback-ticket.v1",
    source: "studio",
    category: "bug",
    title: "Metal 推理偶发崩溃",
    description: "连续跑 3 个模型后出现错误退出。",
    status: "open",
    error_code: "ERR_METAL_ABORT",
    app_version: "0.4.2",
    os_platform: "darwin-arm64",
    hardware_label: "Apple M4 Max 64GB",
    hardware_class: "apple-m4-max-64g",
    diagnostics: {
      exit_code: 134,
      engine: "llama-cpp",
      log_tail: "PRIVATE_LOG_TAIL_DO_NOT_LEAK",
      error_details: "PRIVATE_ERROR_DETAILS_DO_NOT_LEAK",
    },
    admin_reply: "",
    admin_replied_at: null,
    admin_replied_by: null,
    github_issue_repo: null,
    github_issue_number: null,
    github_issue_url: null,
    created_at: "2026-12-13T10:00:00.000Z",
    updated_at: "2026-12-13T10:00:00.000Z",
    github_login: "alice",
    avatar_url: "https://avatars.githubusercontent.com/u/1001",
    ...overrides,
  };
}

describe("admin feedback handlers: formatting, validation & GitHub issue creation", () => {
  it("enforces allowed repo whitelist and formats structured issue markdown", () => {
    expect(isAllowedGitHubRepo("evolocal/inferyard")).toBe(true);
    expect(isAllowedGitHubRepo("evolocal/website")).toBe(true);
    expect(isAllowedGitHubRepo("sunny0826/inferyard")).toBe(false);
    expect(isAllowedGitHubRepo("evil/repo")).toBe(false);
    expect(isAllowedGitHubRepo("")).toBe(false);

    const md = formatGitHubIssueMarkdown(makeTicket(), {
      siteUrl: "https://evolocal.ai",
    });
    expect(md).toContain("| 反馈编号 | #42 |");
    expect(md).toContain("| 分类 | Bug 反馈 (bug) |");
    expect(md).toContain("| 来源 | Studio (studio) |");
    expect(md).toContain("| 提交者 | @alice |");
    expect(md).toContain("`ERR_METAL_ABORT`");
    expect(md).toContain("详细脱敏诊断包请在管理后台工单 #42 查看，未自动公开。");
    expect(md).toContain("https://evolocal.ai/admin/feedback?q=%2342");
    expect(md).not.toContain("```json");
    expect(md).not.toContain("log_tail");
    expect(md).not.toContain("PRIVATE_LOG_TAIL_DO_NOT_LEAK");
    expect(md).not.toContain("error_details");
    expect(md).not.toContain("PRIVATE_ERROR_DETAILS_DO_NOT_LEAK");
  });

  it("validates feedback.update status, adminReply (by code points), and githubIssueUrl", () => {
    expect(validateFeedbackUpdate({ id: 0, status: "open" }).ok).toBe(false);
    expect(validateFeedbackUpdate({ id: 42 }).ok).toBe(false);
    expect(validateFeedbackUpdate({ id: 42, status: "invalid" }).ok).toBe(false);
    expect(validateFeedbackUpdate({ id: 42, adminReply: "x".repeat(2001) }).ok).toBe(false);
    expect(validateFeedbackUpdate({ id: 42, adminReply: "测".repeat(1999) + "\u{20000}" }).ok).toBe(true);
    expect(validateFeedbackUpdate({ id: 42, adminReply: "测".repeat(2000) + "\u{20000}" }).ok).toBe(false);
    expect(
      validateFeedbackUpdate({ id: 42, githubIssueUrl: "https://github.com/evolocal/inferyard/pull/9" }).ok,
    ).toBe(false);

    const validUpdate = validateFeedbackUpdate({
      id: 42,
      status: "investigating",
      adminReply: "  正在复现 Metal OOM  ",
      githubIssueUrl: "https://github.com/evolocal/inferyard/issues/19",
    });
    expect(validUpdate).toEqual({
      ok: true,
      data: {
        id: 42,
        status: "investigating",
        adminReply: "正在复现 Metal OOM",
        hasGitHubIssueUrl: true,
        githubIssue: {
          repo: "evolocal/inferyard",
          issueNumber: 19,
          url: "https://github.com/evolocal/inferyard/issues/19",
        },
      },
    });

    const clearIssue = validateFeedbackUpdate({ id: 42, githubIssueUrl: "" });
    expect(clearIssue).toEqual({
      ok: true,
      data: {
        id: 42,
        status: undefined,
        adminReply: undefined,
        hasGitHubIssueUrl: true,
        githubIssue: null,
      },
    });
  });

  it("returns prefilled fallback URL when GITHUB_ISSUES_TOKEN is unset and rejects non-whitelisted repo", async () => {
    const rejected = await createGitHubIssueForTicket(makeTicket(), "other/repo", {});
    expect(rejected).toMatchObject({ ok: false, status: 400 });

    const alreadyLinked = await createGitHubIssueForTicket(
      makeTicket({
        github_issue_repo: "evolocal/inferyard",
        github_issue_number: 8,
        github_issue_url: "https://github.com/evolocal/inferyard/issues/8",
      }),
      "evolocal/inferyard",
      { GITHUB_ISSUES_TOKEN: "ghp_secret" },
      async () => {
        throw new Error("fetch should not be called when already linked");
      },
    );
    expect(alreadyLinked).toMatchObject({ ok: true, created: false, alreadyLinked: true });

    const fallback = await createGitHubIssueForTicket(
      makeTicket(),
      "evolocal/inferyard",
      {},
      async () => {
        throw new Error("fetch should not be called without token");
      },
    );
    expect(fallback.ok).toBe(true);
    if (fallback.ok && !fallback.created && "fallbackUrl" in fallback) {
      expect(fallback.fallbackUrl).toBe(
        buildGitHubIssueFallbackUrl("evolocal/inferyard", makeTicket()),
      );
      expect(fallback.fallbackUrl).toContain("https://github.com/evolocal/inferyard/issues/new?");
      expect(fallback.fallbackUrl).not.toContain("PRIVATE_LOG_TAIL_DO_NOT_LEAK");
      expect(fallback.fallbackUrl).not.toContain("PRIVATE_ERROR_DETAILS_DO_NOT_LEAK");
    } else {
      throw new Error("expected fallbackUrl outcome");
    }

    const hugeFallback = await createGitHubIssueForTicket(
      makeTicket({ description: "测试描述".repeat(1000) }),
      "evolocal/inferyard",
      {},
      async () => {
        throw new Error("fetch should not be called without token");
      },
    );
    expect(hugeFallback.ok).toBe(true);
    if (hugeFallback.ok && !hugeFallback.created && "fallbackUrl" in hugeFallback) {
      expect(Buffer.byteLength(hugeFallback.fallbackUrl, "utf8")).toBeLessThanOrEqual(6000);
      const parsedBody = new URL(hugeFallback.fallbackUrl).searchParams.get("body") ?? "";
      expect(parsedBody).toContain("…（完整内容请查看管理后台）");
      expect(parsedBody).not.toContain("log_tail");
      expect(parsedBody).not.toContain("error_details");
    } else {
      throw new Error("expected huge fallbackUrl outcome");
    }
  });

  it("creates GitHub issue via mocked fetch when GITHUB_ISSUES_TOKEN is configured and persists via handler", async () => {
    const storedRow: FeedbackTicketRow = {
      ...makeTicket(),
    };
    const patches: Array<Record<string, unknown>> = [];

    const fakeDb = {
      from(table: string) {
        if (table === "feedback_tickets") {
          return {
            select() {
              return {
                eq() {
                  return {
                    async maybeSingle() {
                      return { data: { ...storedRow }, error: null };
                    },
                  };
                },
              };
            },
            update(patch: Record<string, unknown>) {
              patches.push(patch);
              Object.assign(storedRow, patch);
              return {
                eq() {
                  return {
                    select() {
                      return {
                        async single() {
                          return { data: { ...storedRow }, error: null };
                        },
                      };
                    },
                  };
                },
              };
            },
          };
        }
        if (table === "user_profiles") {
          return {
            select() {
              return {
                async in() {
                  return {
                    data: [{ user_id: storedRow.user_id, github_login: "alice", avatar_url: "" }],
                    error: null,
                  };
                },
              };
            },
          };
        }
        throw new Error(`unexpected table ${table}`);
      },
      async rpc() {
        return { data: null, error: null };
      },
    };

    // 1. Update status and adminReply sets admin_replied_by and admin_replied_at
    const updateRes = await handleFeedbackAction(
      fakeDb,
      { githubLogin: "sunny0826" },
      "feedback.update",
      { id: 42, status: "investigating", adminReply: "已定位到上下文缓存释放问题" },
      {},
    );
    expect(updateRes?.status).toBe(200);
    const firstPatch = patches[0];
    expect(firstPatch).toMatchObject({
      status: "investigating",
      admin_reply: "已定位到上下文缓存释放问题",
      admin_replied_by: "sunny0826",
    });
    expect(typeof firstPatch?.admin_replied_at).toBe("string");

    // 2. Create GitHub Issue via mocked API
    let capturedUrl = "";
    let capturedAuth = "";
    let capturedBody = "";
    const createRes = await handleFeedbackAction(
      fakeDb,
      { githubLogin: "sunny0826" },
      "feedback.create_github_issue",
      { id: 42, repo: "evolocal/inferyard" },
      { GITHUB_ISSUES_TOKEN: "ghp_test_token", SITE_URL: "https://evolocal.ai" },
      async (input, init) => {
        capturedUrl = String(input);
        const headers = init?.headers as Record<string, string>;
        capturedAuth = headers.authorization;
        capturedBody = String(init?.body ?? "");
        return new Response(
          JSON.stringify({ number: 123, html_url: "https://github.com/evolocal/inferyard/issues/123" }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      },
    );

    expect(capturedUrl).toBe("https://api.github.com/repos/evolocal/inferyard/issues");
    expect(capturedAuth).toBe("Bearer ghp_test_token");
    const parsedRequest = JSON.parse(capturedBody) as { title: string; body: string; labels: string[] };
    expect(parsedRequest).toMatchObject({
      title: "[Bug 反馈] Metal 推理偶发崩溃",
      labels: ["bug"],
    });
    expect(parsedRequest.body).toContain("详细脱敏诊断包请在管理后台工单 #42 查看，未自动公开。");
    expect(parsedRequest.body).not.toContain("log_tail");
    expect(parsedRequest.body).not.toContain("PRIVATE_LOG_TAIL_DO_NOT_LEAK");
    expect(parsedRequest.body).not.toContain("error_details");
    expect(parsedRequest.body).not.toContain("PRIVATE_ERROR_DETAILS_DO_NOT_LEAK");
    expect(parsedRequest.body).not.toContain("```json");
    expect(createRes?.status).toBe(200);
    expect(createRes?.body).toMatchObject({
      ok: true,
      created: true,
      ticket: {
        id: 42,
        github_issue_repo: "evolocal/inferyard",
        github_issue_number: 123,
        github_issue_url: "https://github.com/evolocal/inferyard/issues/123",
      },
    });
  });

  it("builds minimal admin update patches so replying alone preserves a concurrent user-closed status", async () => {
    const staleOpenView = {
      id: 42,
      status: "open" as const,
      admin_reply: "",
      github_issue_url: null,
    };

    expect(
      buildAdminFeedbackPatch(staleOpenView, {
        status: "open",
        adminReply: "   ",
        githubIssueUrl: "",
      }),
    ).toBeNull();

    const replyOnlyPatch = buildAdminFeedbackPatch(staleOpenView, {
      status: "open",
      adminReply: "  已确认根因，下个版本修复  ",
      githubIssueUrl: "",
    });
    expect(replyOnlyPatch).toEqual({
      id: 42,
      adminReply: "已确认根因，下个版本修复",
    });
    expect(replyOnlyPatch && "status" in replyOnlyPatch).toBe(false);
    expect(replyOnlyPatch && "githubIssueUrl" in replyOnlyPatch).toBe(false);

    // Server row was already closed by the user while the admin card still displayed "open"
    const storedRow: FeedbackTicketRow = { ...makeTicket({ status: "closed" }) };
    const patches: Array<Record<string, unknown>> = [];
    const fakeDb = {
      from(table: string) {
        if (table === "feedback_tickets") {
          return {
            select() {
              return {
                eq() {
                  return {
                    async maybeSingle() {
                      return { data: { ...storedRow }, error: null };
                    },
                  };
                },
              };
            },
            update(patch: Record<string, unknown>) {
              patches.push(patch);
              Object.assign(storedRow, patch);
              return {
                eq() {
                  return {
                    select() {
                      return {
                        async single() {
                          return { data: { ...storedRow }, error: null };
                        },
                      };
                    },
                  };
                },
              };
            },
          };
        }
        return {
          select() {
            return {
              async in() {
                return {
                  data: [{ user_id: storedRow.user_id, github_login: "alice", avatar_url: "" }],
                  error: null,
                };
              },
            };
          },
        };
      },
      async rpc() {
        return { data: null, error: null };
      },
    };

    const res = await handleFeedbackAction(
      fakeDb,
      { githubLogin: "sunny0826" },
      "feedback.update",
      replyOnlyPatch as unknown as Record<string, unknown>,
      {},
    );
    expect(res?.status).toBe(200);
    expect(patches[0]).not.toHaveProperty("status");
    expect(patches[0]).not.toHaveProperty("github_issue_url");
    expect(res?.body.ticket).toMatchObject({
      id: 42,
      status: "closed",
      admin_reply: "已确认根因，下个版本修复",
      admin_replied_by: "sunny0826",
    });
  });

  it("surfaces 502 error cleanly if GitHub API returns an error", async () => {
    const errOutcome = await createGitHubIssueForTicket(
      makeTicket(),
      "evolocal/website",
      { GITHUB_ISSUES_TOKEN: "ghp_bad" },
      async () => new Response("Bad credentials", { status: 401 }),
    );
    expect(errOutcome).toMatchObject({ ok: false, status: 502 });
  });
});

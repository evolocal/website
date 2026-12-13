import { describe, expect, it } from "vitest";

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
    diagnostics: { exit_code: 134, engine: "llama-cpp" },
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
    expect(isAllowedGitHubRepo("sunny0826/inferyard")).toBe(true);
    expect(isAllowedGitHubRepo("local-ai-club/website")).toBe(true);
    expect(isAllowedGitHubRepo("evil/repo")).toBe(false);
    expect(isAllowedGitHubRepo("")).toBe(false);

    const md = formatGitHubIssueMarkdown(makeTicket(), {
      siteUrl: "https://local-ai.guoxudong.io",
    });
    expect(md).toContain("| 反馈编号 | #42 |");
    expect(md).toContain("| 分类 | Bug 反馈 (bug) |");
    expect(md).toContain("| 来源 | Studio (studio) |");
    expect(md).toContain("| 提交者 | @alice |");
    expect(md).toContain("`ERR_METAL_ABORT`");
    expect(md).toContain("```json");
    expect(md).toContain("https://local-ai.guoxudong.io/admin/feedback?q=%2342");
  });

  it("validates feedback.update status, adminReply, and githubIssueUrl", () => {
    expect(validateFeedbackUpdate({ id: 0, status: "open" }).ok).toBe(false);
    expect(validateFeedbackUpdate({ id: 42 }).ok).toBe(false);
    expect(validateFeedbackUpdate({ id: 42, status: "invalid" }).ok).toBe(false);
    expect(validateFeedbackUpdate({ id: 42, adminReply: "x".repeat(2001) }).ok).toBe(false);
    expect(
      validateFeedbackUpdate({ id: 42, githubIssueUrl: "https://github.com/sunny0826/inferyard/pull/9" }).ok,
    ).toBe(false);

    const validUpdate = validateFeedbackUpdate({
      id: 42,
      status: "investigating",
      adminReply: "  正在复现 Metal OOM  ",
      githubIssueUrl: "https://github.com/sunny0826/inferyard/issues/19",
    });
    expect(validUpdate).toEqual({
      ok: true,
      data: {
        id: 42,
        status: "investigating",
        adminReply: "正在复现 Metal OOM",
        hasGitHubIssueUrl: true,
        githubIssue: {
          repo: "sunny0826/inferyard",
          issueNumber: 19,
          url: "https://github.com/sunny0826/inferyard/issues/19",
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
        github_issue_repo: "sunny0826/inferyard",
        github_issue_number: 8,
        github_issue_url: "https://github.com/sunny0826/inferyard/issues/8",
      }),
      "sunny0826/inferyard",
      { GITHUB_ISSUES_TOKEN: "ghp_secret" },
      async () => {
        throw new Error("fetch should not be called when already linked");
      },
    );
    expect(alreadyLinked).toMatchObject({ ok: true, created: false, alreadyLinked: true });

    const fallback = await createGitHubIssueForTicket(
      makeTicket(),
      "sunny0826/inferyard",
      {},
      async () => {
        throw new Error("fetch should not be called without token");
      },
    );
    expect(fallback.ok).toBe(true);
    if (fallback.ok && !fallback.created && "fallbackUrl" in fallback) {
      expect(fallback.fallbackUrl).toBe(
        buildGitHubIssueFallbackUrl("sunny0826/inferyard", makeTicket()),
      );
      expect(fallback.fallbackUrl).toContain("https://github.com/sunny0826/inferyard/issues/new?");
    } else {
      throw new Error("expected fallbackUrl outcome");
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
      { id: 42, repo: "sunny0826/inferyard" },
      { GITHUB_ISSUES_TOKEN: "ghp_test_token", SITE_URL: "https://local-ai.guoxudong.io" },
      async (input, init) => {
        capturedUrl = String(input);
        const headers = init?.headers as Record<string, string>;
        capturedAuth = headers.authorization;
        capturedBody = String(init?.body ?? "");
        return new Response(
          JSON.stringify({ number: 123, html_url: "https://github.com/sunny0826/inferyard/issues/123" }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      },
    );

    expect(capturedUrl).toBe("https://api.github.com/repos/sunny0826/inferyard/issues");
    expect(capturedAuth).toBe("Bearer ghp_test_token");
    expect(JSON.parse(capturedBody)).toMatchObject({
      title: "[Bug 反馈] Metal 推理偶发崩溃",
      labels: ["bug"],
    });
    expect(createRes?.status).toBe(200);
    expect(createRes?.body).toMatchObject({
      ok: true,
      created: true,
      ticket: {
        id: 42,
        github_issue_repo: "sunny0826/inferyard",
        github_issue_number: 123,
        github_issue_url: "https://github.com/sunny0826/inferyard/issues/123",
      },
    });
  });

  it("surfaces 502 error cleanly if GitHub API returns an error", async () => {
    const errOutcome = await createGitHubIssueForTicket(
      makeTicket(),
      "local-ai-club/website",
      { GITHUB_ISSUES_TOKEN: "ghp_bad" },
      async () => new Response("Bad credentials", { status: 401 }),
    );
    expect(errOutcome).toMatchObject({ ok: false, status: 502 });
  });
});

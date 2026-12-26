import { describe, expect, it, vi } from "vitest";

vi.mock("jsr:@supabase/supabase-js@2", () => ({
  createClient: vi.fn(),
}));

import { buildAdminFeedbackPatch } from "@/modules/community/feedback-contracts";
import {
  ALLOWED_GITHUB_REPOS as FORMAT_ALLOWED_GITHUB_REPOS,
  buildGitHubIssueFallbackUrl as formatBuildFallbackUrl,
  fitWithinUrlCap,
  formatGitHubIssueMarkdown as formatIssueMarkdown,
  isAllowedGitHubRepo as formatIsAllowedRepo,
  parseGitHubIssueUrl as formatParseIssueUrl,
  redactPrivateAttachmentUrls as formatRedactUrls,
} from "../supabase/functions/admin-api/feedback-format";
import {
  ALLOWED_GITHUB_REPOS,
  buildGitHubIssueFallbackUrl,
  createGitHubIssueForTicket,
  formatGitHubIssueMarkdown,
  handleFeedbackAction,
  isAllowedGitHubRepo,
  parseGitHubIssueUrl,
  redactPrivateAttachmentUrls,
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
    avatar_url: "https://avatars.githubusercontent.com/u/1001",
    ...overrides,
  };
}

function createFakeFeedbackDb(
  storedRow: FeedbackTicketRow | null,
  options?: { storageErr?: string },
) {
  const patches: Array<Record<string, unknown>> = [];
  const signedCalls: Array<{ bucket: string; paths: string[]; expiresIn: number }> = [];
  const db = {
    from(table: string) {
      if (table === "feedback_tickets") {
        return {
          select() {
            return {
              eq() {
                return {
                  async maybeSingle() {
                    return { data: storedRow ? { ...storedRow } : null, error: null };
                  },
                };
              },
            };
          },
          update(patch: Record<string, unknown>) {
            patches.push(patch);
            if (storedRow) Object.assign(storedRow, patch);
            return {
              eq() {
                return {
                  select() {
                    return {
                      async single() {
                        return { data: storedRow ? { ...storedRow } : null, error: null };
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
                  data: storedRow ? [{ user_id: storedRow.user_id, github_login: "alice", avatar_url: "" }] : [],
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
    storage: {
      from(bucket: string) {
        return {
          async createSignedUrls(paths: string[], expiresIn: number) {
            signedCalls.push({ bucket, paths, expiresIn });
            if (options?.storageErr) return { data: null, error: { message: options.storageErr } };
            return {
              data: paths.map((p) => ({
                path: p,
                signedUrl: `https://signed.example/${encodeURIComponent(p)}`,
                error: null,
              })),
              error: null,
            };
          },
        };
      },
    },
  };
  return { db, patches, signedCalls };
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
    const storedRow: FeedbackTicketRow = { ...makeTicket() };
    const { db: fakeDb, patches } = createFakeFeedbackDb(storedRow);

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
    const { db: fakeDb, patches } = createFakeFeedbackDb(storedRow);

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

  it("mentions private screenshots without leaking paths/URLs and serves feedback.attachment_urls", async () => {
    const att1 = {
      path: "11111111-1111-1111-1111-111111111111/42/one.png",
      filename: "crash-1.png",
      content_type: "image/png" as const,
      size_bytes: 12000,
      width: 1280,
      height: 720,
    };
    const att2 = {
      path: "11111111-1111-1111-1111-111111111111/42/two.webp",
      filename: "crash-2.webp",
      content_type: "image/webp" as const,
      size_bytes: 9400,
      width: 800,
      height: 600,
    };

    const mdWithAtt = formatGitHubIssueMarkdown(makeTicket({ attachments: [att1, att2] }), {
      siteUrl: "https://evolocal.ai",
    });
    expect(mdWithAtt).toContain("| 截图附件 | 2 张（仅后台可见） |");
    expect(mdWithAtt).toContain("私有截图附件");
    expect(mdWithAtt).not.toContain(att1.path);
    expect(mdWithAtt).not.toContain("![");

    const missing = createFakeFeedbackDb(null);
    const missingRes = await handleFeedbackAction(
      missing.db,
      { githubLogin: "admin" },
      "feedback.attachment_urls",
      { id: 99 },
      {},
    );
    expect(missingRes?.status).toBe(404);

    const empty = createFakeFeedbackDb(makeTicket({ attachments: [] }));
    const emptyRes = await handleFeedbackAction(
      empty.db,
      { githubLogin: "admin" },
      "feedback.attachment_urls",
      { id: 42 },
      {},
    );
    expect(emptyRes).toEqual({
      status: 200,
      body: { ticket_id: 42, urls: {}, expires_in: 3600 },
    });
    expect(empty.signedCalls).toHaveLength(0);

    const withAtt = createFakeFeedbackDb(makeTicket({ attachments: [att1, att2] }));
    const urlsRes = await handleFeedbackAction(
      withAtt.db,
      { githubLogin: "admin" },
      "feedback.attachment_urls",
      { id: 42 },
      {},
    );
    expect(urlsRes?.status).toBe(200);
    expect(withAtt.signedCalls).toEqual([
      { bucket: "feedback-attachments", paths: [att1.path, att2.path], expiresIn: 3600 },
    ]);
    expect(urlsRes?.body).toEqual({
      ticket_id: 42,
      urls: {
        [att1.path]: `https://signed.example/${encodeURIComponent(att1.path)}`,
        [att2.path]: `https://signed.example/${encodeURIComponent(att2.path)}`,
      },
      expires_in: 3600,
    });

    const errStorage = createFakeFeedbackDb(makeTicket({ attachments: [att1] }), {
      storageErr: "storage offline",
    });
    const errRes = await handleFeedbackAction(
      errStorage.db,
      { githubLogin: "admin" },
      "feedback.attachment_urls",
      { id: 42 },
      {},
    );
    expect(errRes?.status).toBe(502);

    // 100% per-entry failures must fail closed (HTTP 502) instead of returning 200 { urls: {} }.
    const perEntryAllFailDb = {
      ...createFakeFeedbackDb(makeTicket({ attachments: [att1, att2] })).db,
      storage: {
        from: () => ({
          async createSignedUrls(paths: string[]) {
            return {
              data: paths.map((p) => ({ path: p, signedUrl: null, error: "Object not found" })),
              error: null,
            };
          },
        }),
      },
    };
    const allFailRes = await handleFeedbackAction(
      perEntryAllFailDb,
      { githubLogin: "admin" },
      "feedback.attachment_urls",
      { id: 42 },
      {},
    );
    expect(allFailRes?.status).toBe(502);
    expect(allFailRes?.body).toMatchObject({
      failed: [
        { path: att1.path, error: "Object not found" },
        { path: att2.path, error: "Object not found" },
      ],
    });

    // Partial signing failure returns valid URLs plus explicit failed entries.
    const perEntryPartialDb = {
      ...createFakeFeedbackDb(makeTicket({ attachments: [att1, att2] })).db,
      storage: {
        from: () => ({
          async createSignedUrls(paths: string[]) {
            return {
              data: [
                { path: paths[0]!, signedUrl: `https://signed.example/${encodeURIComponent(paths[0]!)}`, error: null },
                { path: paths[1]!, signedUrl: null, error: "RLS denied" },
              ],
              error: null,
            };
          },
        }),
      },
    };
    const partialRes = await handleFeedbackAction(
      perEntryPartialDb,
      { githubLogin: "admin" },
      "feedback.attachment_urls",
      { id: 42 },
      {},
    );
    expect(partialRes?.status).toBe(200);
    expect(partialRes?.body).toEqual({
      ticket_id: 42,
      urls: { [att1.path]: `https://signed.example/${encodeURIComponent(att1.path)}` },
      failed: [{ path: att2.path, error: "RLS denied" }],
      expires_in: 3600,
    });
  });

  it("redacts pasted private feedback-attachment URLs across markdown, fallback URL, and API issue creation", async () => {
    const signedUrl = "https://proj.supabase.co/storage/v1/object/sign/feedback-attachments/1111/42/shot.png?token=eyJSECRET";
    const authUrl = "https://proj.supabase.co/storage/v1/object/authenticated/feedback-attachments/1111/42/a.webp";
    const ticket = makeTicket({ title: `Crash ${signedUrl}`, description: `See ![s](${signedUrl}) & <${authUrl}>`, hardware_label: `Mac (${signedUrl})` });

    const md = formatGitHubIssueMarkdown(ticket);
    expect(md).toContain("[私有截图链接已隐藏]");
    expect(md).not.toContain("eyJSECRET");
    expect(md).not.toContain("feedback-attachments/");

    const fallbackUrl = new URL(buildGitHubIssueFallbackUrl("evolocal/inferyard", ticket));
    expect(fallbackUrl.searchParams.get("title")).toBe("[Bug 反馈] Crash [私有截图链接已隐藏]");
    expect(fallbackUrl.searchParams.get("body")).toContain("![s]([私有截图链接已隐藏]) & <[私有截图链接已隐藏]>");
    expect(fallbackUrl.toString()).not.toContain("eyJSECRET");

    let sent: { title: string; body: string } | null = null;
    const outcome = await createGitHubIssueForTicket(ticket, "evolocal/inferyard", { GITHUB_ISSUES_TOKEN: "ghp_tok" }, async (_url, init) => {
      sent = JSON.parse(String(init?.body ?? "{}")) as { title: string; body: string };
      return new Response(JSON.stringify({ number: 55, html_url: "https://github.com/evolocal/inferyard/issues/55" }), { status: 201 });
    });
    expect(outcome).toMatchObject({ ok: true, created: true, issueNumber: 55 });
    expect(sent!.title).toBe("[Bug 反馈] Crash [私有截图链接已隐藏]");
    expect(sent!.body).not.toMatch(/eyJSECRET|feedback-attachments\//);
  });

  it("maintains exact export parity between feedback-format.ts and handlers-feedback.ts", () => {
    expect(ALLOWED_GITHUB_REPOS).toBe(FORMAT_ALLOWED_GITHUB_REPOS);
    expect(isAllowedGitHubRepo).toBe(formatIsAllowedRepo);
    expect(parseGitHubIssueUrl).toBe(formatParseIssueUrl);
    expect(redactPrivateAttachmentUrls).toBe(formatRedactUrls);
    expect(formatGitHubIssueMarkdown).toBe(formatIssueMarkdown);
    expect(buildGitHubIssueFallbackUrl).toBe(formatBuildFallbackUrl);

    const capped = fitWithinUrlCap(10_000, (n) => `https://github.com/a/b/issues/new?body=${"x".repeat(n)}`);
    expect(capped.length).toBeLessThanOrEqual(6000);
    expect(capped.length).toBeGreaterThan(5900);
  });

  it("serializes concurrent feedback.create_github_issue requests for the same ticket so only one issue is created", async () => {
    const storedRow: FeedbackTicketRow = { ...makeTicket({ id: 420 }) };
    const { db } = createFakeFeedbackDb(storedRow);

    let ghCalls = 0;
    const slowFetch: typeof fetch = async () => {
      await new Promise((r) => setTimeout(r, 25));
      ghCalls += 1;
      return new Response(
        JSON.stringify({ number: 100 + ghCalls, html_url: `https://github.com/evolocal/inferyard/issues/${100 + ghCalls}` }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      );
    };

    const [r1, r2] = await Promise.all([
      handleFeedbackAction(
        db,
        { githubLogin: "admin1" },
        "feedback.create_github_issue",
        { id: 420, repo: "evolocal/inferyard" },
        { GITHUB_ISSUES_TOKEN: "ghp_tok" },
        slowFetch,
      ),
      handleFeedbackAction(
        db,
        { githubLogin: "admin2" },
        "feedback.create_github_issue",
        { id: 420, repo: "evolocal/inferyard" },
        { GITHUB_ISSUES_TOKEN: "ghp_tok" },
        slowFetch,
      ),
    ]);

    expect(ghCalls).toBe(1);
    expect(r1?.status).toBe(200);
    expect(r1?.body).toMatchObject({ ok: true, created: true, ticket: { github_issue_number: 101 } });
    expect(r2?.status).toBe(200);
    expect(r2?.body).toMatchObject({
      ok: true,
      created: false,
      alreadyLinked: true,
      ticket: { github_issue_number: 101, github_issue_url: "https://github.com/evolocal/inferyard/issues/101" },
    });
  });

  it("surfaces created github_issue_url and logs an error when DB persistence fails after GitHub 201 Created", async () => {
    const storedRow: FeedbackTicketRow = { ...makeTicket({ id: 421 }) };
    const failingDb = {
      from(table: string) {
        if (table === "user_profiles") {
          return {
            select: () => ({
              in: async () => ({ data: [{ user_id: storedRow.user_id, github_login: "alice", avatar_url: "" }], error: null }),
            }),
          };
        }
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...storedRow }, error: null }) }) }),
          update: () => ({
            eq: () => ({
              select: () => ({
                single: async () => ({ data: null, error: { message: "connection terminated" } }),
              }),
            }),
          }),
        };
      },
      rpc: async () => ({ data: null, error: null }),
    };

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await handleFeedbackAction(
        failingDb,
        { githubLogin: "admin1" },
        "feedback.create_github_issue",
        { id: 421, repo: "evolocal/inferyard" },
        { GITHUB_ISSUES_TOKEN: "ghp_tok" },
        async () =>
          new Response(
            JSON.stringify({ number: 201, html_url: "https://github.com/evolocal/inferyard/issues/201" }),
            { status: 201, headers: { "Content-Type": "application/json" } },
          ),
      );

      expect(res?.status).toBe(500);
      expect(res?.body).toMatchObject({
        partial: true,
        github_issue_repo: "evolocal/inferyard",
        github_issue_number: 201,
        github_issue_url: "https://github.com/evolocal/inferyard/issues/201",
      });
      expect(String(res?.body.error)).toContain("https://github.com/evolocal/inferyard/issues/201");
      expect(errSpy).toHaveBeenCalledTimes(1);
      const logEntry = JSON.parse(String(errSpy.mock.calls[0]![0]));
      expect(logEntry).toMatchObject({
        level: "error",
        event: "feedback_github_issue_persist_failed",
        ticket_id: 421,
        github_issue_number: 201,
        github_issue_url: "https://github.com/evolocal/inferyard/issues/201",
      });
    } finally {
      errSpy.mockRestore();
    }
  });

  it("applies conditional .is('github_issue_url', null) guard and surfaces 409 conflict with both URLs on cross-isolate race", async () => {
    const storedRow: FeedbackTicketRow = { ...makeTicket({ id: 422 }) };
    let isGuardArgs: [string, unknown] | null = null;
    const racingDb = {
      from(table: string) {
        if (table === "user_profiles") {
          return {
            select: () => ({
              in: async () => ({ data: [{ user_id: storedRow.user_id, github_login: "alice", avatar_url: "" }], error: null }),
            }),
          };
        }
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...storedRow }, error: null }) }) }),
          update: () => ({
            eq: () => ({
              is: (col: string, val: unknown) => {
                isGuardArgs = [col, val];
                return {
                  select: () => ({
                    maybeSingle: async () => {
                      // Simulate another isolate linking #300 before our update ran.
                      storedRow.github_issue_repo = "evolocal/inferyard";
                      storedRow.github_issue_number = 300;
                      storedRow.github_issue_url = "https://github.com/evolocal/inferyard/issues/300";
                      return { data: null, error: null };
                    },
                  }),
                };
              },
            }),
          }),
        };
      },
      rpc: async () => ({ data: null, error: null }),
    };

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await handleFeedbackAction(
        racingDb,
        { githubLogin: "admin1" },
        "feedback.create_github_issue",
        { id: 422, repo: "evolocal/inferyard" },
        { GITHUB_ISSUES_TOKEN: "ghp_tok" },
        async () =>
          new Response(
            JSON.stringify({ number: 301, html_url: "https://github.com/evolocal/inferyard/issues/301" }),
            { status: 201, headers: { "Content-Type": "application/json" } },
          ),
      );

      expect(isGuardArgs).toEqual(["github_issue_url", null]);
      expect(res?.status).toBe(409);
      expect(res?.body).toMatchObject({
        conflict: true,
        github_issue_repo: "evolocal/inferyard",
        github_issue_number: 301,
        github_issue_url: "https://github.com/evolocal/inferyard/issues/301",
        ticket: {
          github_issue_number: 300,
          github_issue_url: "https://github.com/evolocal/inferyard/issues/300",
        },
      });
      expect(errSpy).toHaveBeenCalledTimes(1);
    } finally {
      errSpy.mockRestore();
    }
  });

  it("validates UTF-8, root JSON object shape, action, and plain-object payload in admin-api request parsing", async () => {
    const adminIndexPath = "../supabase/functions/admin-api/index.ts";
    const { parseAdminActionBody } = (await import(/* @vite-ignore */ adminIndexPath)) as {
      parseAdminActionBody: (rawBytes: Uint8Array) =>
        | { ok: true; action: string; payload: Record<string, unknown> }
        | { ok: false; error: string; event: string };
    };
    const enc = (text: string) => new TextEncoder().encode(text);

    expect(parseAdminActionBody(new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]))).toMatchObject({
      ok: false,
      error: "invalid_utf8",
    });

    for (const badRoot of ["null", "[]", '"hello"', "123", "true", "{bad"]) {
      expect(parseAdminActionBody(enc(badRoot))).toMatchObject({
        ok: false,
        error: "invalid_json",
      });
    }

    for (const missingAction of ["{}", '{"action":""}', '{"action":"   "}', '{"action":123}']) {
      expect(parseAdminActionBody(enc(missingAction))).toMatchObject({
        ok: false,
        error: "missing_action",
      });
    }

    for (const badPayload of [
      '{"action":"me","payload":null}',
      '{"action":"me","payload":[]}',
      '{"action":"me","payload":"oops"}',
      '{"action":"me","payload":42}',
      '{"action":"me","payload":false}',
    ]) {
      expect(parseAdminActionBody(enc(badPayload))).toMatchObject({
        ok: false,
        error: "invalid_payload",
      });
    }

    expect(parseAdminActionBody(enc('{"action":" me "}'))).toEqual({
      ok: true,
      action: "me",
      payload: {},
    });
    expect(parseAdminActionBody(enc('{"action":"feedback.list","payload":{"status":"open"}}'))).toEqual({
      ok: true,
      action: "feedback.list",
      payload: { status: "open" },
    });
  });

  it("prevents duplicate GitHub POST across separate isolates via atomic DB claim, supports stale takeover, releases on failure, and guards manual edits", async () => {
    type Filter = { op: "eq" | "is"; column: string; value: unknown };

    const createPostgrestFeedbackDb = (row: FeedbackTicketRow) => {
      let updateCalls = 0;

      const matchesFilters = (filters: Filter[]) =>
        filters.every(({ op, column, value }) => {
          const actual = (row as unknown as Record<string, unknown>)[column];
          return op === "is" ? actual === value : actual === value;
        });

      const makeChain = (mode: "select" | "update", patch?: Record<string, unknown>) => {
        const filters: Filter[] = [];
        let executed = false;

        const run = (): { data: FeedbackTicketRow | null; error: null } => {
          if (executed) return { data: null, error: null };
          executed = true;
          if (mode === "select") {
            return { data: matchesFilters(filters) ? { ...row } : null, error: null };
          }
          updateCalls += 1;
          if (!matchesFilters(filters)) {
            return { data: null, error: null };
          }
          Object.assign(row, patch);
          return { data: { ...row }, error: null };
        };

        const chain = {
          eq(column: string, value: unknown) {
            filters.push({ op: "eq", column, value });
            return chain;
          },
          is(column: string, value: unknown) {
            filters.push({ op: "is", column, value });
            return chain;
          },
          select() {
            return chain;
          },
          async maybeSingle() {
            await Promise.resolve();
            return run();
          },
          async single() {
            await Promise.resolve();
            return run();
          },
          then<TResult1 = { data: FeedbackTicketRow[] | null; error: null }>(
            onfulfilled?: ((value: { data: FeedbackTicketRow[] | null; error: null }) => TResult1 | PromiseLike<TResult1>) | null,
          ) {
            const res = run();
            return Promise.resolve({ data: res.data ? [res.data] : [], error: null }).then(onfulfilled);
          },
        };
        return chain;
      };

      const db = {
        from(table: string) {
          if (table === "user_profiles") {
            return {
              select: () => ({
                in: async () => ({
                  data: [{ user_id: row.user_id, github_login: "alice", avatar_url: "" }],
                  error: null,
                }),
              }),
            };
          }
          if (table === "feedback_tickets") {
            return {
              select: () => makeChain("select"),
              update: (patch: Record<string, unknown>) => makeChain("update", patch),
            };
          }
          throw new Error(`unexpected table ${table}`);
        },
        rpc: async () => ({ data: null, error: null }),
      };

      return { db, getUpdateCalls: () => updateCalls };
    };

    // Load two completely separate module instances (no shared inFlightIssueCreations Map).
    vi.resetModules();
    const isolateA = await import("../supabase/functions/admin-api/handlers-feedback");
    vi.resetModules();
    const isolateB = await import("../supabase/functions/admin-api/handlers-feedback");
    expect(isolateA.handleFeedbackAction).not.toBe(isolateB.handleFeedbackAction);

    // 1. Two separate isolates race concurrently on the same ticket -> only ONE GitHub POST, loser gets 409.
    const row1: FeedbackTicketRow = { ...makeTicket({ id: 501 }) };
    const pg1 = createPostgrestFeedbackDb(row1);
    let posts = 0;
    let releaseGitHub!: () => void;
    const ghStarted = new Promise<void>((resolve) => {
      releaseGitHub = resolve;
    });
    let allowGhFinish!: () => void;
    const ghFinishGate = new Promise<void>((resolve) => {
      allowGhFinish = resolve;
    });
    const controlledFetch: typeof fetch = async () => {
      posts += 1;
      releaseGitHub();
      await ghFinishGate;
      return new Response(
        JSON.stringify({ number: 501, html_url: "https://github.com/evolocal/inferyard/issues/501" }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      );
    };

    const reqA = isolateA.handleFeedbackAction(
      pg1.db,
      { githubLogin: "admin-a" },
      "feedback.create_github_issue",
      { id: 501, repo: "evolocal/inferyard" },
      { GITHUB_ISSUES_TOKEN: "ghp_tok" },
      controlledFetch,
    );
    const reqB = isolateB.handleFeedbackAction(
      pg1.db,
      { githubLogin: "admin-b" },
      "feedback.create_github_issue",
      { id: 501, repo: "evolocal/inferyard" },
      { GITHUB_ISSUES_TOKEN: "ghp_tok" },
      controlledFetch,
    );

    await ghStarted;
    // While isolate A's claim is active, manual githubIssueUrl update is rejected with 409,
    // while status/reply-only update succeeds.
    const manualLinkDuringClaim = await isolateB.handleFeedbackAction(
      pg1.db,
      { githubLogin: "admin-b" },
      "feedback.update",
      { id: 501, githubIssueUrl: "https://github.com/evolocal/inferyard/issues/999" },
      {},
    );
    expect(manualLinkDuringClaim?.status).toBe(409);
    expect(manualLinkDuringClaim?.body).toMatchObject({ conflict: true, inProgress: true });

    const replyOnlyDuringClaim = await isolateB.handleFeedbackAction(
      pg1.db,
      { githubLogin: "admin-b" },
      "feedback.update",
      { id: 501, status: "investigating", adminReply: "正在创建 Issue" },
      {},
    );
    expect(replyOnlyDuringClaim?.status).toBe(200);

    allowGhFinish();
    const [resA, resB] = await Promise.all([reqA, reqB]);
    expect(posts).toBe(1);
    const statuses = [resA?.status, resB?.status].sort();
    expect(statuses).toEqual([200, 409]);
    const winner = resA?.status === 200 ? resA : resB;
    const loser = resA?.status === 409 ? resA : resB;
    expect(winner?.body).toMatchObject({
      ok: true,
      created: true,
      ticket: { github_issue_number: 501, github_issue_url: "https://github.com/evolocal/inferyard/issues/501" },
    });
    expect(loser?.body).toMatchObject({ conflict: true, inProgress: true });

    // 2. Subsequent call after completion returns alreadyLinked: true without hitting GitHub.
    const afterDone = await isolateB.handleFeedbackAction(
      pg1.db,
      { githubLogin: "admin-b" },
      "feedback.create_github_issue",
      { id: 501, repo: "evolocal/inferyard" },
      { GITHUB_ISSUES_TOKEN: "ghp_tok" },
      controlledFetch,
    );
    expect(afterDone?.status).toBe(200);
    expect(afterDone?.body).toMatchObject({ ok: true, created: false, alreadyLinked: true });
    expect(posts).toBe(1);

    // 3. Stale pending claim (>= 60s old) allows exactly one competing isolate to take over atomically.
    const staleRow: FeedbackTicketRow = {
      ...makeTicket({
        id: 502,
        github_issue_repo: `pending:dead-isolate:${Date.now() - 65_000}`,
        github_issue_url: null,
      }),
    };
    const pgStale = createPostgrestFeedbackDb(staleRow);
    let stalePosts = 0;
    const staleFetch: typeof fetch = async () => {
      await new Promise((r) => setTimeout(r, 15));
      stalePosts += 1;
      return new Response(
        JSON.stringify({ number: 502, html_url: "https://github.com/evolocal/inferyard/issues/502" }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      );
    };
    const [staleA, staleB] = await Promise.all([
      isolateA.handleFeedbackAction(
        pgStale.db,
        { githubLogin: "admin-a" },
        "feedback.create_github_issue",
        { id: 502, repo: "evolocal/inferyard" },
        { GITHUB_ISSUES_TOKEN: "ghp_tok" },
        staleFetch,
      ),
      isolateB.handleFeedbackAction(
        pgStale.db,
        { githubLogin: "admin-b" },
        "feedback.create_github_issue",
        { id: 502, repo: "evolocal/inferyard" },
        { GITHUB_ISSUES_TOKEN: "ghp_tok" },
        staleFetch,
      ),
    ]);
    expect(stalePosts).toBe(1);
    expect([staleA?.status, staleB?.status].sort()).toEqual([200, 409]);

    // 4. GitHub API failure releases the claim so a retry succeeds cleanly.
    const failRow: FeedbackTicketRow = { ...makeTicket({ id: 503 }) };
    const pgFail = createPostgrestFeedbackDb(failRow);
    const failedRes = await isolateA.handleFeedbackAction(
      pgFail.db,
      { githubLogin: "admin-a" },
      "feedback.create_github_issue",
      { id: 503, repo: "evolocal/inferyard" },
      { GITHUB_ISSUES_TOKEN: "ghp_tok" },
      async () => new Response("upstream error", { status: 502 }),
    );
    expect(failedRes?.status).toBe(502);
    expect(failRow.github_issue_repo).toBeNull();

    const retryRes = await isolateB.handleFeedbackAction(
      pgFail.db,
      { githubLogin: "admin-b" },
      "feedback.create_github_issue",
      { id: 503, repo: "evolocal/inferyard" },
      { GITHUB_ISSUES_TOKEN: "ghp_tok" },
      async () =>
        new Response(
          JSON.stringify({ number: 503, html_url: "https://github.com/evolocal/inferyard/issues/503" }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        ),
    );
    expect(retryRes?.status).toBe(200);
    expect(retryRes?.body).toMatchObject({ ok: true, created: true, ticket: { github_issue_number: 503 } });

    // 5. Unconfigured GITHUB_ISSUES_TOKEN returns fallbackUrl with ZERO DB updates.
    const noTokenRow: FeedbackTicketRow = { ...makeTicket({ id: 504 }) };
    const pgNoToken = createPostgrestFeedbackDb(noTokenRow);
    const fallbackRes = await isolateA.handleFeedbackAction(
      pgNoToken.db,
      { githubLogin: "admin-a" },
      "feedback.create_github_issue",
      { id: 504, repo: "evolocal/inferyard" },
      {},
      async () => {
        throw new Error("fetch should not be called without token");
      },
    );
    expect(fallbackRes?.status).toBe(200);
    expect(fallbackRes?.body).toMatchObject({ ok: true, created: false, fallbackUrl: expect.stringContaining("/issues/new?") });
    expect(pgNoToken.getUpdateCalls()).toBe(0);
    expect(noTokenRow.github_issue_repo).toBeNull();
  });

  it("blocks TOCTOU manual issue link overwrite when another isolate claims creation after read, while preserving normal manual link/unlink/reply", async () => {
    type Filter = { op: "eq" | "is"; column: string; value: unknown };

    const createRaceDb = (row: FeedbackTicketRow, onAfterFirstSelect?: () => Promise<void>) => {
      let selectCount = 0;
      const matchesFilters = (filters: Filter[]) =>
        filters.every(({ op, column, value }) => {
          const actual = (row as unknown as Record<string, unknown>)[column];
          return op === "is" ? actual === value : value !== null && actual === value;
        });

      const makeChain = (mode: "select" | "update", patch?: Record<string, unknown>) => {
        const filters: Filter[] = [];
        let executed = false;
        const run = (): { data: FeedbackTicketRow | null; error: null } => {
          if (executed) return { data: null, error: null };
          executed = true;
          if (mode === "select") {
            return { data: matchesFilters(filters) ? { ...row } : null, error: null };
          }
          if (!matchesFilters(filters)) {
            return { data: null, error: null };
          }
          Object.assign(row, patch);
          return { data: { ...row }, error: null };
        };

        const chain = {
          eq(column: string, value: unknown) {
            filters.push({ op: "eq", column, value });
            return chain;
          },
          is(column: string, value: unknown) {
            filters.push({ op: "is", column, value });
            return chain;
          },
          select() {
            return chain;
          },
          async maybeSingle() {
            const res = run();
            if (mode === "select") {
              selectCount += 1;
              if (selectCount === 1 && onAfterFirstSelect) {
                await onAfterFirstSelect();
              }
            }
            return res;
          },
          async single() {
            const res = run();
            if (mode === "select") {
              selectCount += 1;
              if (selectCount === 1 && onAfterFirstSelect) {
                await onAfterFirstSelect();
              }
            }
            return res;
          },
        };
        return chain;
      };

      return {
        from(table: string) {
          if (table === "user_profiles") {
            return {
              select: () => ({
                in: async () => ({
                  data: [{ user_id: row.user_id, github_login: "alice", avatar_url: "" }],
                  error: null,
                }),
              }),
            };
          }
          if (table === "feedback_tickets") {
            return {
              select: () => makeChain("select"),
              update: (patch: Record<string, unknown>) => makeChain("update", patch),
            };
          }
          throw new Error(`unexpected table ${table}`);
        },
        rpc: async () => ({ data: null, error: null }),
      };
    };

    vi.resetModules();
    const isolateA = await import("../supabase/functions/admin-api/handlers-feedback");
    vi.resetModules();
    const isolateB = await import("../supabase/functions/admin-api/handlers-feedback");

    // 1. Admin A reads unlinked ticket; before A executes UPDATE, Admin B claims & starts GitHub POST.
    //    A's CAS UPDATE must return 409 and NOT overwrite B's claim; B must persist #505 with 200.
    const raceRow: FeedbackTicketRow = { ...makeTicket({ id: 505 }) };
    let posts = 0;
    let ghStartedResolve!: () => void;
    const ghStarted = new Promise<void>((resolve) => {
      ghStartedResolve = resolve;
    });
    let allowGhFinish!: () => void;
    const ghFinishGate = new Promise<void>((resolve) => {
      allowGhFinish = resolve;
    });
    const dbB = createRaceDb(raceRow);
    let createPromise!: ReturnType<typeof isolateB.handleFeedbackAction>;

    const dbA = createRaceDb(raceRow, async () => {
      createPromise = isolateB.handleFeedbackAction(
        dbB,
        { githubLogin: "admin-b" },
        "feedback.create_github_issue",
        { id: 505, repo: "evolocal/inferyard" },
        { GITHUB_ISSUES_TOKEN: "ghp_tok" },
        async () => {
          posts += 1;
          ghStartedResolve();
          await ghFinishGate;
          return new Response(
            JSON.stringify({ number: 505, html_url: "https://github.com/evolocal/inferyard/issues/505" }),
            { status: 201, headers: { "Content-Type": "application/json" } },
          );
        },
      );
      await ghStarted;
    });

    const manualRes = await isolateA.handleFeedbackAction(
      dbA,
      { githubLogin: "admin-a" },
      "feedback.update",
      { id: 505, githubIssueUrl: "https://github.com/evolocal/inferyard/issues/99" },
      {},
    );
    allowGhFinish();
    const createRes = await createPromise;

    expect(posts).toBe(1);
    expect(manualRes?.status).toBe(409);
    expect(manualRes?.body).toMatchObject({ conflict: true });
    expect(createRes?.status).toBe(200);
    expect(createRes?.body).toMatchObject({
      ok: true,
      created: true,
      ticket: { github_issue_number: 505, github_issue_url: "https://github.com/evolocal/inferyard/issues/505" },
    });
    expect(raceRow.github_issue_number).toBe(505);

    // 2. Normal manual link, relink, unlink, and status/reply-only update all keep working.
    const normalRow: FeedbackTicketRow = { ...makeTicket({ id: 506 }) };
    const normalDb = createRaceDb(normalRow);

    const linked = await isolateA.handleFeedbackAction(
      normalDb,
      { githubLogin: "admin-a" },
      "feedback.update",
      { id: 506, githubIssueUrl: "https://github.com/evolocal/inferyard/issues/77" },
      {},
    );
    expect(linked?.status).toBe(200);
    expect(normalRow.github_issue_number).toBe(77);
    expect(normalRow.github_issue_repo).toBe("evolocal/inferyard");

    const relinked = await isolateA.handleFeedbackAction(
      normalDb,
      { githubLogin: "admin-a" },
      "feedback.update",
      { id: 506, githubIssueUrl: "https://github.com/evolocal/website/issues/78" },
      {},
    );
    expect(relinked?.status).toBe(200);
    expect(normalRow.github_issue_number).toBe(78);
    expect(normalRow.github_issue_repo).toBe("evolocal/website");

    const unlinked = await isolateA.handleFeedbackAction(
      normalDb,
      { githubLogin: "admin-a" },
      "feedback.update",
      { id: 506, githubIssueUrl: "" },
      {},
    );
    expect(unlinked?.status).toBe(200);
    expect(normalRow.github_issue_url).toBeNull();
    expect(normalRow.github_issue_repo).toBeNull();
    expect(normalRow.github_issue_number).toBeNull();

    const statusOnly = await isolateA.handleFeedbackAction(
      normalDb,
      { githubLogin: "admin-a" },
      "feedback.update",
      { id: 506, status: "resolved", adminReply: "已处理" },
      {},
    );
    expect(statusOnly?.status).toBe(200);
    expect(normalRow.status).toBe("resolved");
    expect(normalRow.admin_reply).toBe("已处理");
  });
});

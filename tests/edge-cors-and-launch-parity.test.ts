import { afterEach, describe, expect, it, vi } from "vitest";

const { createClientMock } = vi.hoisted(() => ({ createClientMock: vi.fn() }));
vi.mock("jsr:@supabase/supabase-js@2", () => ({
  createClient: createClientMock,
}));

import { buildAgentSkillsBundle } from "@/modules/agent-ready/skills";
import { formatLaunchCommand } from "@/modules/community/launch-config";
import {
  buildPrivilegedCorsHeaders,
  evaluatePrivilegedOrigin,
  isAllowedPrivilegedOrigin,
} from "../supabase/functions/_shared/cors";
import {
  extractOwnedAttachmentPaths,
  validateScreenshotFiles,
} from "../supabase/functions/inferyard-feedback/attachments";
import {
  handleFeedbackRequest,
  type FeedbackAdminClient,
} from "../supabase/functions/inferyard-feedback/handler";
import { parseFeedbackTicket } from "../supabase/functions/inferyard-feedback/validate";
import {
  handleSubmitRequest,
  type SubmitAdminClient,
} from "../supabase/functions/inferyard-submit/handler";
import { handlePublicBenchmarksRequest } from "../supabase/functions/public-benchmarks/handler";

const adminIndexPath = "../supabase/functions/admin-api/index.ts";
const { handleAdminRequest } = (await import(adminIndexPath)) as {
  handleAdminRequest: (req: Request, options?: { siteUrl?: string }) => Promise<Response>;
};

function stubDenoEnv(envMap: Record<string, string | undefined>) {
  (globalThis as unknown as { Deno?: { env: { get: (k: string) => string | undefined } } }).Deno = {
    env: { get: (k: string) => envMap[k] },
  };
}

describe("privileged Edge Function CORS allowlist", () => {
  afterEach(() => {
    createClientMock.mockReset();
    stubDenoEnv({});
    vi.restoreAllMocks();
  });

  it("allows evolocal.ai, *.evolocal.ai, localhost, 127.0.0.1, and SITE_URL while rejecting untrusted origins", () => {
    for (const allowed of [
      "https://evolocal.ai",
      "https://www.evolocal.ai",
      "https://preview.evolocal.ai",
      "https://pr-42.website.evolocal.ai",
      "http://localhost",
      "http://localhost:3000",
      "http://127.0.0.1",
      "http://127.0.0.1:8787",
    ]) {
      expect(isAllowedPrivilegedOrigin(allowed), allowed).toBe(true);
    }

    expect(
      isAllowedPrivilegedOrigin("https://staging.example.test", "https://staging.example.test/app"),
    ).toBe(true);
    expect(isAllowedPrivilegedOrigin("https://staging.example.test")).toBe(false);

    for (const rejected of [
      "",
      "null",
      "https://evil.example",
      "https://evil-evolocal.ai",
      "https://evolocal.ai.evil.com",
      "http://evolocal.ai",
      "http://preview.evolocal.ai",
      "https://evolocal.ai:8443",
      "https://.evolocal.ai",
      "https://a..evolocal.ai",
      "https://-bad.evolocal.ai",
      "https://evolocal.ai/",
      "https://user@evolocal.ai",
      "http://localhost.evil.com:3000",
      "http://127.0.0.1.evil.com:3000",
      "javascript:alert(1)",
    ]) {
      expect(isAllowedPrivilegedOrigin(rejected, "https://evolocal.ai"), rejected).toBe(false);
    }

    const noOrigin = evaluatePrivilegedOrigin(new Request("https://edge.test/fn"));
    expect(noOrigin).toEqual({ allowed: true, origin: null });
    const noOriginHeaders = buildPrivilegedCorsHeaders(noOrigin.origin, "POST, OPTIONS");
    expect(noOriginHeaders["Access-Control-Allow-Origin"]).toBeUndefined();
    expect(noOriginHeaders.Vary).toBe("Origin");
  });

  it("enforces dynamic Origin allowlist on admin-api for allowed, malicious, SITE_URL, and missing Origin", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const allowedOpt = await handleAdminRequest(
        new Request("https://edge.test/functions/v1/admin-api", {
          method: "OPTIONS",
          headers: { Origin: "https://preview.evolocal.ai", "x-request-id": "adm-ok-1" },
        }),
      );
      expect(allowedOpt.status).toBe(200);
      expect(allowedOpt.headers.get("Access-Control-Allow-Origin")).toBe("https://preview.evolocal.ai");
      expect(allowedOpt.headers.get("Vary")).toBe("Origin");
      expect(allowedOpt.headers.get("Access-Control-Allow-Methods")).toBe("POST, OPTIONS");
      expect(allowedOpt.headers.get("X-Request-Id")).toBe("adm-ok-1");

      const siteUrlOpt = await handleAdminRequest(
        new Request("https://edge.test/functions/v1/admin-api", {
          method: "OPTIONS",
          headers: { Origin: "https://staging.custom.test" },
        }),
        { siteUrl: "https://staging.custom.test/admin" },
      );
      expect(siteUrlOpt.status).toBe(200);
      expect(siteUrlOpt.headers.get("Access-Control-Allow-Origin")).toBe("https://staging.custom.test");
      expect(siteUrlOpt.headers.get("Vary")).toBe("Origin");

      for (const method of ["OPTIONS", "POST"] as const) {
        const evilRes = await handleAdminRequest(
          new Request("https://edge.test/functions/v1/admin-api", {
            method,
            headers: {
              Origin: "https://evil.example",
              Authorization: "Bearer valid-jwt",
              "x-request-id": `adm-evil-${method}`,
            },
          }),
        );
        expect(evilRes.status).toBe(403);
        expect(evilRes.headers.get("Access-Control-Allow-Origin")).toBeNull();
        expect(evilRes.headers.get("Vary")).toBe("Origin");
        expect(evilRes.headers.get("Cache-Control")).toBe("no-store, max-age=0");
        expect(evilRes.headers.get("X-Request-Id")).toBe(`adm-evil-${method}`);
        expect(await evilRes.json()).toEqual({ error: "origin_not_allowed" });
      }
      expect(createClientMock).not.toHaveBeenCalled();

      stubDenoEnv({
        SUPABASE_URL: "https://proj.supabase.test",
        SUPABASE_SERVICE_ROLE_KEY: "service-role-test",
      });
      createClientMock.mockReturnValue({
        auth: { getUser: async () => ({ data: { user: null }, error: { message: "bad" } }) },
      });

      const noOriginRes = await handleAdminRequest(
        new Request("https://edge.test/functions/v1/admin-api", {
          method: "POST",
          headers: { Authorization: "Bearer expired" },
        }),
      );
      expect(noOriginRes.status).toBe(401);
      expect(noOriginRes.headers.get("Access-Control-Allow-Origin")).toBeNull();
      expect(noOriginRes.headers.get("Vary")).toBe("Origin");
      expect(await noOriginRes.json()).toEqual({ error: "invalid_or_expired_token" });

      const localhostRes = await handleAdminRequest(
        new Request("https://edge.test/functions/v1/admin-api", {
          method: "POST",
          headers: {
            Origin: "http://localhost:3000",
            Authorization: "Bearer expired",
          },
        }),
      );
      expect(localhostRes.status).toBe(401);
      expect(localhostRes.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:3000");
      expect(localhostRes.headers.get("Vary")).toBe("Origin");
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("enforces dynamic Origin allowlist on inferyard-submit and inferyard-feedback while keeping native non-Origin clients working", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      let submitAuthCalled = false;
      const submitClient: SubmitAdminClient = {
        auth: {
          async getUser() {
            submitAuthCalled = true;
            return { data: { user: null }, error: { message: "bad" } };
          },
        },
        async rpc() {
          return { data: null, error: null };
        },
      };

      const submitAllowedOpt = await handleSubmitRequest(
        new Request("https://edge.test/functions/v1/inferyard-submit", {
          method: "OPTIONS",
          headers: { Origin: "https://evolocal.ai" },
        }),
        { adminClient: submitClient },
      );
      expect(submitAllowedOpt.status).toBe(200);
      expect(submitAllowedOpt.headers.get("Access-Control-Allow-Origin")).toBe("https://evolocal.ai");
      expect(submitAllowedOpt.headers.get("Vary")).toBe("Origin");

      const submitEvilPost = await handleSubmitRequest(
        new Request("https://edge.test/functions/v1/inferyard-submit", {
          method: "POST",
          headers: { Origin: "https://evil-evolocal.ai", Authorization: "Bearer tok" },
          body: "{}",
        }),
        { adminClient: submitClient },
      );
      expect(submitEvilPost.status).toBe(403);
      expect(submitEvilPost.headers.get("Access-Control-Allow-Origin")).toBeNull();
      expect(submitEvilPost.headers.get("Vary")).toBe("Origin");
      expect(await submitEvilPost.json()).toEqual({ error: "origin_not_allowed" });
      expect(submitAuthCalled).toBe(false);

      const submitNative = await handleSubmitRequest(
        new Request("https://edge.test/functions/v1/inferyard-submit", {
          method: "POST",
          headers: { Authorization: "Bearer tok" },
          body: "{}",
        }),
        { adminClient: submitClient },
      );
      expect(submitNative.status).toBe(401);
      expect(submitNative.headers.get("Access-Control-Allow-Origin")).toBeNull();
      expect(submitNative.headers.get("Vary")).toBe("Origin");
      expect(submitAuthCalled).toBe(true);

      let feedbackAuthCalled = false;
      const feedbackClient: FeedbackAdminClient = {
        auth: {
          async getUser() {
            feedbackAuthCalled = true;
            return { data: { user: null }, error: { message: "bad" } };
          },
        },
        from() {
          throw new Error("unused");
        },
        async rpc() {
          return { data: null, error: null };
        },
        storage: {
          from() {
            throw new Error("unused");
          },
        },
      };
      const fbDeps = {
        adminClient: feedbackClient,
        parseTicket: parseFeedbackTicket,
        validateScreenshots: validateScreenshotFiles,
        extractOwnedPaths: extractOwnedAttachmentPaths,
        siteUrl: "https://preview-custom.example.test",
      };

      const fbAllowedOpt = await handleFeedbackRequest(
        new Request("https://edge.test/functions/v1/inferyard-feedback", {
          method: "OPTIONS",
          headers: { Origin: "https://preview-custom.example.test" },
        }),
        fbDeps,
      );
      expect(fbAllowedOpt.status).toBe(200);
      expect(fbAllowedOpt.headers.get("Access-Control-Allow-Origin")).toBe(
        "https://preview-custom.example.test",
      );
      expect(fbAllowedOpt.headers.get("Vary")).toBe("Origin");
      expect(fbAllowedOpt.headers.get("Access-Control-Allow-Methods")).toBe("POST, DELETE, OPTIONS");

      const fbEvilDelete = await handleFeedbackRequest(
        new Request("https://edge.test/functions/v1/inferyard-feedback?id=1", {
          method: "DELETE",
          headers: { Origin: "https://attacker.test", Authorization: "Bearer tok" },
        }),
        fbDeps,
      );
      expect(fbEvilDelete.status).toBe(403);
      expect(fbEvilDelete.headers.get("Access-Control-Allow-Origin")).toBeNull();
      expect(fbEvilDelete.headers.get("Vary")).toBe("Origin");
      expect(await fbEvilDelete.json()).toEqual({ error: "origin_not_allowed" });
      expect(feedbackAuthCalled).toBe(false);

      const fbNativePost = await handleFeedbackRequest(
        new Request("https://edge.test/functions/v1/inferyard-feedback", {
          method: "POST",
          headers: { Authorization: "Bearer tok" },
          body: "{}",
        }),
        fbDeps,
      );
      expect(fbNativePost.status).toBe(401);
      expect(fbNativePost.headers.get("Access-Control-Allow-Origin")).toBeNull();
      expect(fbNativePost.headers.get("Vary")).toBe("Origin");
      expect(feedbackAuthCalled).toBe(true);
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }
  });
});

describe("cross-repo launch-config, skills, and legacy aggregate order parity", () => {
  it("formats ninfer launch commands with --max-context and deduplicates existing context flags", () => {
    expect(
      formatLaunchCommand(
        { context_size: 32768, startup_args: ["--kv-dtype", "int8"] },
        { engine: "ninfer" },
      ),
    ).toBe("ninfer-serve <model> --max-context 32768 --kv-dtype int8");

    expect(
      formatLaunchCommand(
        { startup_args: ["--max-context", "16384", "--kv-dtype", "int8"] },
        { engine: "ninfer", contextSize: 32768 },
      ),
    ).toBe("ninfer-serve <model> --max-context 16384 --kv-dtype int8");

    expect(
      formatLaunchCommand(
        { startup_args: ["--max-ctx", "16384", "--kv-dtype", "int8"] },
        { engine: "ninfer", contextSize: 32768 },
      ),
    ).toBe("ninfer-serve <model> --max-ctx 16384 --kv-dtype int8");
  });

  it("advertises 128K–256K range for agent-interaction in benchmark-and-submit-model skill", () => {
    const bundle = buildAgentSkillsBundle("https://evolocal.ai");
    const submitSkill = bundle.artifacts.find((a) => a.name === "benchmark-and-submit-model");
    expect(submitSkill?.content).toContain("128K–256K");
    expect(submitSkill?.content).not.toContain("128K–200K");
  });

  it("drops agent_id.asc from ORDER BY when falling back to pre-0017 aggregate projections", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const seenOrders: string[] = [];
    try {
      const fetchImpl: typeof fetch = (async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("public_community_aggregates")) {
          const select = url.searchParams.get("select") ?? "";
          const order = url.searchParams.get("order") ?? "";
          seenOrders.push(order);
          if (select.includes("agent_id") || order.includes("agent_id")) {
            return Response.json(
              { code: "42703", message: "column public_community_aggregates.agent_id does not exist" },
              { status: 400 },
            );
          }
          return Response.json([], { status: 200, headers: { "Content-Range": "*/0" } });
        }
        return Response.json([], { status: 200, headers: { "Content-Range": "*/0" } });
      }) as typeof fetch;

      const res = await handlePublicBenchmarksRequest(
        new Request("https://supabase.example.test/functions/v1/public-benchmarks"),
        { supabaseUrl: "https://supabase.example.test", supabaseAnonKey: "anon-key", fetchImpl },
      );
      expect(res.status).toBe(200);
      expect(seenOrders).toEqual([
        "sample_count.desc,artifact_id.asc,hardware_class.asc,engine.asc,backend.asc,suite.asc,bundle_version.asc,reasoning_mode.asc,speed_metric.asc,agent_id.asc,context_tier.asc,scorer_version.asc",
        "sample_count.desc,artifact_id.asc,hardware_class.asc,engine.asc,backend.asc,suite.asc,bundle_version.asc,reasoning_mode.asc,speed_metric.asc,agent_id.asc,scorer_version.asc",
        "sample_count.desc,artifact_id.asc,hardware_class.asc,engine.asc,backend.asc,suite.asc,bundle_version.asc,reasoning_mode.asc,speed_metric.asc,scorer_version.asc",
      ]);
    } finally {
      warnSpy.mockRestore();
    }
  });
});

import { describe, expect, it, vi } from "vitest";

import {
  authenticateGitHubUser,
  readBoundedBytes,
  type GitHubAuthClient,
} from "../supabase/functions/_shared/edge-auth";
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

const USER_ID = "11111111-1111-1111-1111-111111111111";

const VALID_SUBMISSION = {
  schema_version: "community-submission.v1",
  source_manifest_sha256: "a".repeat(64),
  artifact_id: "model-qwen3-8b-q4",
  engine: " Llama-CPP ",
  backend: " Metal,  CPU ",
  suite: "zh-core",
  bundle_version: "3.1.0",
  scorer_version: "phase2.v3",
  reasoning_mode: "off",
  speed_metric: "decode_tps",
  speed_tps: 62.5,
  decode_tps: 62.5,
  passed: 110,
  total: 120,
  pass_rate: 0.9167,
  peak_mem_bytes: 6_200_000_000,
  hardware_label: "Apple M4 Max 64GB",
  hardware_class: "Apple-M4-Max-64G",
};

function createAuthClient(mode: "github" | "email" | "invalid" = "github"): GitHubAuthClient {
  return {
    auth: {
      async getUser(token: string) {
        if (mode === "invalid" || token !== "valid-jwt") {
          return { data: { user: null }, error: { message: "bad token" } };
        }
        return {
          data: {
            user: {
              id: USER_ID,
              identities: [{ provider: mode === "github" ? "github" : "email" }],
            },
          },
          error: null,
        };
      },
    },
  };
}

describe("shared edge-auth helpers", () => {
  it("authenticates GitHub Bearer tokens and rejects missing, empty, invalid, or non-GitHub identities", async () => {
    const githubClient = createAuthClient("github");

    expect(
      await authenticateGitHubUser(new Request("https://example.com/fn", { method: "POST" }), githubClient),
    ).toEqual({ ok: false, status: 401, error: "missing_bearer_token" });

    expect(
      await authenticateGitHubUser(
        new Request("https://example.com/fn", {
          method: "POST",
          headers: { Authorization: "Bearer   " },
        }),
        githubClient,
      ),
    ).toEqual({ ok: false, status: 401, error: "empty_bearer_token" });

    expect(
      await authenticateGitHubUser(
        new Request("https://example.com/fn", {
          method: "POST",
          headers: { Authorization: "Bearer expired" },
        }),
        githubClient,
      ),
    ).toEqual({ ok: false, status: 401, error: "invalid_or_expired_token" });

    expect(
      await authenticateGitHubUser(
        new Request("https://example.com/fn", {
          method: "POST",
          headers: { Authorization: "Bearer valid-jwt" },
        }),
        createAuthClient("email"),
      ),
    ).toEqual({ ok: false, status: 403, error: "github_identity_required" });

    expect(
      await authenticateGitHubUser(
        new Request("https://example.com/fn", {
          method: "POST",
          headers: { Authorization: "Bearer valid-jwt" },
        }),
        githubClient,
      ),
    ).toEqual({ ok: true, userId: USER_ID });
  });

  it("enforces strict byte bounds for Content-Length and streaming request bodies", async () => {
    const headerTooBig = new Request("https://example.com/fn", {
      method: "POST",
      headers: { "content-length": "999" },
      body: "hi",
    });
    expect(await readBoundedBytes(headerTooBig, 16)).toBeNull();

    const chunkedStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2, 3, 4]));
        controller.enqueue(new Uint8Array([5, 6, 7, 8]));
        controller.close();
      },
    });
    const streamTooBig = new Request("https://example.com/fn", {
      method: "POST",
      body: chunkedStream,
      duplex: "half",
    } as RequestInit);
    expect(await readBoundedBytes(streamTooBig, 6)).toBeNull();

    const okReq = new Request("https://example.com/fn", {
      method: "POST",
      body: "hello",
    });
    const bytes = await readBoundedBytes(okReq, 10);
    expect(new TextDecoder().decode(bytes ?? new Uint8Array())).toBe("hello");
  });
});

describe("inferyard-submit & inferyard-feedback handlers: auth, validation, and safe error responses", () => {
  it("normalizes valid submissions and forwards them to ingest_benchmark_submission", async () => {
    let capturedPayload: Record<string, unknown> | undefined;
    const adminClient: SubmitAdminClient = {
      ...createAuthClient("github"),
      async rpc(fn, params) {
        if (fn === "sync_profile_from_github_identity") return { data: {}, error: null };
        if (fn === "ingest_benchmark_submission") {
          capturedPayload = params?.p_payload as Record<string, unknown>;
          return {
            data: { outcome: "created", submission_id: 99, status: "pending", http_status: 201 },
            error: null,
          };
        }
        return { data: null, error: null };
      },
    };

    const res = await handleSubmitRequest(
      new Request("https://example.com/functions/v1/inferyard-submit", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-jwt",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(VALID_SUBMISSION),
      }),
      { adminClient, catalogBundleUrl: "off" },
    );

    expect(res.status).toBe(201);
    expect(res.headers.get("Cache-Control")).toBe("no-store, max-age=0");
    expect(await res.json()).toEqual({ outcome: "created", submission_id: 99, status: "pending" });
    expect(capturedPayload).toMatchObject({
      engine: "llama-cpp",
      backend: "metal, cpu",
      hardware_class: "apple-m4-max-64g",
    });
  });

  it("maps malformed JSON to invalid_payload and logs without leaking raw DB errors on ingest_failed", async () => {
    const dbErrorMsg = 'duplicate key value violates unique constraint "benchmark_submissions_pkey"';
    const submitClient: SubmitAdminClient = {
      ...createAuthClient("github"),
      async rpc(fn) {
        if (fn === "sync_profile_from_github_identity") return { data: {}, error: null };
        if (fn === "ingest_benchmark_submission") {
          return { data: null, error: { message: dbErrorMsg } };
        }
        return { data: null, error: null };
      },
    };

    const badJsonRes = await handleSubmitRequest(
      new Request("https://example.com/functions/v1/inferyard-submit", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt" },
        body: "{not-json",
      }),
      { adminClient: submitClient, catalogBundleUrl: "off" },
    );
    expect(badJsonRes.status).toBe(400);
    expect(await badJsonRes.json()).toEqual({ error: "invalid_payload" });

    const feedbackClient: FeedbackAdminClient = {
      ...createAuthClient("github"),
      from() {
        throw new Error("unexpected table access");
      },
      async rpc(fn) {
        if (fn === "sync_profile_from_github_identity") return { data: {}, error: null };
        if (fn === "ingest_feedback_ticket") {
          return { data: null, error: { message: "relation secret_internal_table does not exist" } };
        }
        return { data: null, error: null };
      },
      storage: {
        from() {
          throw new Error("unexpected storage access");
        },
      },
    };

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const submitErrRes = await handleSubmitRequest(
        new Request("https://example.com/functions/v1/inferyard-submit", {
          method: "POST",
          headers: {
            Authorization: "Bearer valid-jwt",
            "x-request-id": "sub-err-1",
          },
          body: JSON.stringify(VALID_SUBMISSION),
        }),
        { adminClient: submitClient, catalogBundleUrl: "off" },
      );
      expect(submitErrRes.status).toBe(500);
      expect(submitErrRes.headers.get("X-Request-Id")).toBe("sub-err-1");
      const submitErrBody = await submitErrRes.json();
      expect(submitErrBody).toEqual({ error: "ingest_failed" });
      expect(JSON.stringify(submitErrBody)).not.toContain("benchmark_submissions_pkey");

      const feedbackErrRes = await handleFeedbackRequest(
        new Request("https://example.com/functions/v1/inferyard-feedback", {
          method: "POST",
          headers: {
            Authorization: "Bearer valid-jwt",
            "Content-Type": "application/json",
            "cf-ray": "ray-fb-err-1",
          },
          body: JSON.stringify({
            schema_version: "feedback-ticket.v1",
            source: "web",
            category: "bug",
            title: "Crash on startup",
            description: "Details",
          }),
        }),
        {
          adminClient: feedbackClient,
          parseTicket: parseFeedbackTicket,
          validateScreenshots: validateScreenshotFiles,
          extractOwnedPaths: extractOwnedAttachmentPaths,
        },
      );
      expect(feedbackErrRes.status).toBe(500);
      expect(feedbackErrRes.headers.get("X-Request-Id")).toBe("ray-fb-err-1");
      const feedbackErrBody = await feedbackErrRes.json();
      expect(feedbackErrBody).toEqual({ error: "ingest_failed" });
      expect(JSON.stringify(feedbackErrBody)).not.toContain("secret_internal_table");

      expect(errSpy).toHaveBeenCalledTimes(2);
      const submitLog = JSON.parse(String(errSpy.mock.calls[0]![0]));
      expect(submitLog).toMatchObject({
        level: "error",
        component: "edge:inferyard-submit",
        event: "inferyard_submit_ingest_failed",
        request_id: "sub-err-1",
        userId: USER_ID,
        error: { message: dbErrorMsg },
      });
      expect(typeof submitLog.elapsed_ms).toBe("number");

      const feedbackLog = JSON.parse(String(errSpy.mock.calls[1]![0]));
      expect(feedbackLog).toMatchObject({
        level: "error",
        component: "edge:inferyard-feedback",
        event: "inferyard_feedback_ingest_failed",
        request_id: "ray-fb-err-1",
        userId: USER_ID,
        error: { message: "relation secret_internal_table does not exist" },
      });
      expect(typeof feedbackLog.elapsed_ms).toBe("number");
    } finally {
      errSpy.mockRestore();
    }
  });

  it("rejects invalid UTF-8 bytes in submit requests with 400 invalid_utf8 before calling RPC", async () => {
    let rpcCalled = false;
    const adminClient: SubmitAdminClient = {
      ...createAuthClient("github"),
      async rpc() {
        rpcCalled = true;
        return { data: null, error: null };
      },
    };

    const baseBytes = new TextEncoder().encode(JSON.stringify({ ...VALID_SUBMISSION, note: "PLACEHOLDER" }));
    const badBytes = new Uint8Array(baseBytes);
    badBytes.set([0xff, 0xfe, 0x80, 0x81, 0xc0], new TextDecoder().decode(baseBytes).indexOf("PLACE"));

    const res = await handleSubmitRequest(
      new Request("https://example.com/functions/v1/inferyard-submit", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt", "Content-Type": "application/json" },
        body: badBytes,
      }),
      { adminClient, catalogBundleUrl: "off" },
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_utf8" });
    expect(rpcCalled).toBe(false);
  });

  it("fails closed with 500 on array or malformed http_status RPC results instead of returning 200", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const badResults: unknown[] = [
        [],
        "ok",
        { outcome: "created", submission_id: 1 },
        { outcome: "created", submission_id: 1, http_status: "201" },
        { outcome: "created", submission_id: 1, http_status: Number.NaN },
        { outcome: "created", submission_id: 1, http_status: Number.POSITIVE_INFINITY },
        { outcome: "created", submission_id: 1, http_status: 199 },
        { outcome: "created", submission_id: 1, http_status: 600 },
        { outcome: "created", submission_id: 1, http_status: 201.5 },
      ];

      for (const rpcData of badResults) {
        const adminClient: SubmitAdminClient = {
          ...createAuthClient("github"),
          async rpc(fn) {
            if (fn === "sync_profile_from_github_identity") return { data: {}, error: null };
            return { data: rpcData, error: null };
          },
        };

        const res = await handleSubmitRequest(
          new Request("https://example.com/functions/v1/inferyard-submit", {
            method: "POST",
            headers: { Authorization: "Bearer valid-jwt" },
            body: JSON.stringify(VALID_SUBMISSION),
          }),
          { adminClient, catalogBundleUrl: "off" },
        );

        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({ error: "ingest_failed" });
      }
    } finally {
      errSpy.mockRestore();
    }
  });

  it("fails closed with 503 security_policy_unavailable on security bundle timeout without calling RPC", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    let rpcCalled = false;
    try {
      const adminClient: SubmitAdminClient = {
        ...createAuthClient("github"),
        async rpc() {
          rpcCalled = true;
          return { data: null, error: null };
        },
      };
      const timeoutFetch: typeof fetch = async () => {
        const abortErr = new Error("timed out");
        abortErr.name = "AbortError";
        throw abortErr;
      };
      const res = await handleSubmitRequest(
        new Request("https://example.com/functions/v1/inferyard-submit", {
          method: "POST",
          headers: { Authorization: "Bearer valid-jwt", "Content-Type": "application/json" },
          body: JSON.stringify(VALID_SUBMISSION),
        }),
        {
          adminClient,
          catalogBundleUrl: "https://updates.example.invalid/timeout-bundle.json",
          fetchImpl: timeoutFetch,
        },
      );
      expect(res.status).toBe(503);
      expect(res.headers.get("Retry-After")).toBe("30");
      expect(await res.json()).toEqual({ error: "security_policy_unavailable", retryable: true });
      expect(rpcCalled).toBe(false);
    } finally {
      warnSpy.mockRestore();
      errSpy.mockRestore();
    }
  });
});

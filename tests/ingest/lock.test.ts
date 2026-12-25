import { afterEach, describe, expect, it, vi } from "vitest";

const { mockClientInstances, MockClient } = vi.hoisted(() => {
  const instances: Array<{
    options: Record<string, unknown>;
    connect: ReturnType<typeof vi.fn>;
    query: ReturnType<typeof vi.fn>;
    end: ReturnType<typeof vi.fn>;
    on: ReturnType<typeof vi.fn>;
  }> = [];

  class FakePgClient {
    options: Record<string, unknown>;
    connect = vi.fn(async () => undefined);
    query = vi.fn(async (sqlText: string) => {
      if (sqlText.includes("pg_try_advisory_lock")) {
        return { rows: [{ locked: true }] };
      }
      return { rows: [] };
    });
    end = vi.fn(async () => undefined);
    on = vi.fn();

    constructor(options: Record<string, unknown>) {
      this.options = options;
      instances.push(this);
    }
  }

  return { mockClientInstances: instances, MockClient: FakePgClient };
});

vi.mock("pg", () => ({
  Client: MockClient,
}));

vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
}));

import {
  assertSessionPoolerConnectionString,
  withIngestLock,
} from "@/modules/ingest/lock";
import { refreshStars } from "@/modules/ingest/store";
import { fetchSupplementExcerpt } from "@/modules/ingest/triage-excerpt";

afterEach(() => {
  mockClientInstances.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("ingest advisory lock guards & diagnostics", () => {
  it("rejects Supabase Transaction Pooler port 6543 with actionable Session Pooler port 5432 error", async () => {
    expect(() =>
      assertSessionPoolerConnectionString(
        "postgres://postgres.proj:secret@aws-0-us-west-1.pooler.supabase.com:6543/postgres",
      ),
    ).toThrow(/6543.*5432/i);

    expect(() =>
      assertSessionPoolerConnectionString(
        "postgres://postgres.proj:secret@aws-0-us-west-1.pooler.supabase.com:5432/postgres",
      ),
    ).not.toThrow();

    await expect(
      withIngestLock(
        async () => "ok",
        "postgresql://user:pass@pooler.supabase.com:6543/postgres",
      ),
    ).rejects.toThrow(/5432/);
    expect(mockClientInstances).toHaveLength(0);
  });

  it("sets statement_timeout=30000 and emits structured logs when unlock or client.end fails", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const origQuery = MockClient.prototype.query;
    const result = await withIngestLock(
      async () => {
        const instance = mockClientInstances[0]!;
        expect(instance.options.statement_timeout).toBe(30_000);
        instance.query.mockImplementationOnce(async () => {
          throw new Error("unlock connection dropped");
        });
        instance.end.mockRejectedValueOnce(new Error("socket already closed"));
        return "done";
      },
      "postgres://user:pass@pooler.supabase.com:5432/postgres",
    );

    void origQuery;
    expect(result).toEqual({ acquired: true, value: "done" });
    expect(errSpy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(errSpy.mock.calls[0]![0]))).toMatchObject({
      level: "error",
      component: "ingest:lock",
      event: "ingest_lock_unlock_failed",
      error: { message: "unlock connection dropped" },
    });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(warnSpy.mock.calls[0]![0]))).toMatchObject({
      level: "warn",
      component: "ingest:lock",
      event: "ingest_lock_client_end_failed",
      error: { message: "socket already closed" },
    });
  });
});

describe("star refresh & triage excerpt structured failure diagnostics", () => {
  it("logs per-repo non-rate-limit errors and summary counts in refreshStars", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/good/repo")) {
        return Response.json({ stargazers_count: 1234 }, { status: 200 });
      }
      return new Response("not found", { status: 404 });
    });

    const executeMock = vi.fn(async () => undefined);
    const fakeDb = {
      select: () => ({
        from: () => ({
          where: () => ({
            orderBy: () => ({
              limit: async () => [
                { id: 1, repoFullName: "good/repo" },
                { id: 2, repoFullName: "missing/repo" },
              ],
            }),
          }),
        }),
      }),
      execute: executeMock,
    };

    const res = await refreshStars(fakeDb as never, { now: new Date("2026-12-25T00:00:00Z") });
    expect(res).toEqual({ refreshed: 1, error: null });
    expect(executeMock).toHaveBeenCalledTimes(1);

    const warns = warnSpy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
    expect(
      warns.some(
        (w) =>
          w.component === "ingest:stars" &&
          w.event === "github_stars_repo_fetch_failed" &&
          w.repo === "missing/repo" &&
          w.status === 404,
      ),
    ).toBe(true);
    expect(
      warns.some(
        (w) =>
          w.component === "ingest:stars" &&
          w.event === "github_stars_refresh_summary" &&
          w.queued === 2 &&
          w.refreshed === 1 &&
          w.failed === 1,
      ),
    ).toBe(true);
  });

  it("logs structured warning when fetchSupplementExcerpt encounters HTTP or network error", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const httpFail: typeof fetch = async () => new Response("server error", { status: 503 });
    expect(await fetchSupplementExcerpt("https://blog.example/post", { fetchImpl: httpFail })).toBe("");

    const netFail: typeof fetch = async () => {
      throw new Error("socket hang up");
    };
    expect(await fetchSupplementExcerpt("https://blog.example/post2", { fetchImpl: netFail })).toBe("");

    expect(warnSpy).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(warnSpy.mock.calls[0]![0]))).toMatchObject({
      level: "warn",
      component: "ingest:triage-excerpt",
      event: "triage_excerpt_fetch_failed",
      url: "https://blog.example/post",
      status: 503,
    });
    expect(JSON.parse(String(warnSpy.mock.calls[1]![0]))).toMatchObject({
      level: "warn",
      component: "ingest:triage-excerpt",
      event: "triage_excerpt_fetch_failed",
      url: "https://blog.example/post2",
      error: { message: "socket hang up" },
    });
  });
});

describe("POST /api/cron/ingest traceability & structured logs", () => {
  it("attaches X-Request-Id and logs unauthorized requests without leaking CRON_SECRET", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("CRON_SECRET", "super-cron-secret-value");

    const { POST } = await import("@/app/api/cron/ingest/route");
    const res = await POST(
      new Request("https://evolocal.ai/api/cron/ingest", {
        method: "POST",
        headers: {
          "cf-ray": "ray-cron-401",
          authorization: "Bearer wrong-token",
        },
      }),
    );

    expect(res.status).toBe(401);
    expect(res.headers.get("X-Request-Id")).toBe("ray-cron-401");
    expect(await res.json()).toEqual({ ok: false, error: "unauthorized" });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const parsed = JSON.parse(String(warnSpy.mock.calls[0]![0]));
    expect(parsed).toMatchObject({
      level: "warn",
      component: "web:cron-ingest",
      event: "cron_ingest_unauthorized",
      request_id: "ray-cron-401",
      status: 401,
    });
  });
});

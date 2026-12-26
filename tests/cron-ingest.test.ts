import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
}));
vi.mock("@/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/db")>();
  return { ...actual, getDatabase: vi.fn(() => ({})) };
});
vi.mock("@/modules/ingest/lock", () => ({
  withIngestLock: vi.fn(async (fn: (signal: AbortSignal) => Promise<unknown>) => ({
    acquired: true,
    value: await fn(new AbortController().signal),
  })),
}));
vi.mock("@/modules/ingest/run", () => ({
  runIngest: vi.fn(),
}));

import { POST as cronIngestPost } from "@/app/api/cron/ingest/route";
import { withIngestLock } from "@/modules/ingest/lock";
import { runIngest } from "@/modules/ingest/run";

function makeRequest(authHeader?: string) {
  return new Request("https://evolocal.ai/api/cron/ingest", {
    method: "POST",
    headers: authHeader ? { Authorization: authHeader } : {},
  });
}

describe("POST /api/cron/ingest status semantics", () => {
  const prevSecret = process.env.CRON_SECRET;

  afterEach(() => {
    if (prevSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevSecret;
    vi.restoreAllMocks();
  });

  it("returns HTTP 502 with ok:false when 100% of enabled sources fail", async () => {
    process.env.CRON_SECRET = "super-cron-secret";
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(runIngest).mockResolvedValueOnce({
      runId: 99,
      sourceCount: 5,
      sourcesOk: 0,
      fetched: 0,
      inserted: 0,
      duplicates: 0,
      pending: 0,
      autoApproved: 0,
      rejected: 0,
      starsRefreshed: 0,
      errors: [
        { source: "src1", message: "timeout" },
        { source: "src2", message: "503" },
        { source: "src3", message: "DNS error" },
        { source: "src4", message: "TLS reset" },
        { source: "src5", message: "ECONNRESET" },
      ],
    } as never);

    const res = await cronIngestPost(makeRequest("Bearer super-cron-secret"));
    expect(res.status).toBe(502);
    const body = (await res.json()) as {
      ok: boolean;
      error?: string;
      sources: { ok: number; total: number };
      errors: unknown[];
    };
    expect(body.ok).toBe(false);
    expect(body.error).toBe("all_sources_failed");
    expect(body.sources).toEqual({ ok: 0, total: 5 });
    expect(body.errors).toHaveLength(5);
    expect(errSpy).toHaveBeenCalledTimes(1);
  });

  it("returns HTTP 200 with ok:true on partial success, full success, or zero configured sources", async () => {
    process.env.CRON_SECRET = "super-cron-secret";
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});

    vi.mocked(runIngest).mockResolvedValueOnce({
      runId: 100,
      sourceCount: 5,
      sourcesOk: 3,
      fetched: 12,
      inserted: 2,
      duplicates: 10,
      pending: 2,
      autoApproved: 0,
      rejected: 0,
      starsRefreshed: 0,
      errors: [{ source: "src4", message: "timeout" }, { source: "src5", message: "503" }],
    } as never);
    const partialRes = await cronIngestPost(makeRequest("Bearer super-cron-secret"));
    expect(partialRes.status).toBe(200);
    expect(await partialRes.json()).toMatchObject({ ok: true, sources: { ok: 3, total: 5 } });

    vi.mocked(runIngest).mockResolvedValueOnce({
      runId: 101,
      sourceCount: 0,
      sourcesOk: 0,
      fetched: 0,
      inserted: 0,
      duplicates: 0,
      pending: 0,
      autoApproved: 0,
      rejected: 0,
      starsRefreshed: 0,
      errors: [],
    } as never);
    const emptyRes = await cronIngestPost(makeRequest("Bearer super-cron-secret"));
    expect(emptyRes.status).toBe(200);
    expect(await emptyRes.json()).toMatchObject({ ok: true, sources: { ok: 0, total: 0 } });
  });

  it("returns 401 for unauthorized callers and 202 when another ingest run holds the lock", async () => {
    process.env.CRON_SECRET = "super-cron-secret";
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const unauth = await cronIngestPost(makeRequest("Bearer wrong-secret"));
    expect(unauth.status).toBe(401);

    vi.mocked(withIngestLock).mockResolvedValueOnce({ acquired: false } as never);
    const locked = await cronIngestPost(makeRequest("Bearer super-cron-secret"));
    expect(locked.status).toBe(202);
    expect(await locked.json()).toEqual({ ok: true, skipped: "already running" });
  });

  it("forwards the advisory lock AbortSignal into runIngest", async () => {
    process.env.CRON_SECRET = "super-cron-secret";
    vi.spyOn(console, "log").mockImplementation(() => {});
    const lockController = new AbortController();
    vi.mocked(withIngestLock).mockImplementationOnce(async (fn) => ({
      acquired: true,
      value: await fn(lockController.signal),
    }));
    vi.mocked(runIngest).mockResolvedValueOnce({
      runId: 102,
      sourceCount: 1,
      sourcesOk: 1,
      fetched: 0,
      inserted: 0,
      duplicates: 0,
      pending: 0,
      autoApproved: 0,
      rejected: 0,
      starsRefreshed: 0,
      errors: [],
    } as never);

    const res = await cronIngestPost(makeRequest("Bearer super-cron-secret"));
    expect(res.status).toBe(200);
    expect(runIngest).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ trigger: "cron", signal: lockController.signal }),
    );
  });
});

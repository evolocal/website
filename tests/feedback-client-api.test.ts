import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Socket } from "node:net";

import { afterEach, describe, expect, it, vi } from "vitest";

import * as supabaseBrowser from "@/lib/supabase-browser";
import { FEEDBACK_TICKET_SCHEMA_VERSION } from "@/modules/community/feedback-contracts";
import { deleteMyFeedbackTicket, submitFeedbackTicket } from "@/modules/community/feedback-client-api";

async function startLocalServer(handler: http.RequestListener) {
  const sockets = new Set<Socket>();
  const server = http.createServer(handler);
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

function stubFeedbackAuth(baseUrl: string) {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", baseUrl);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");
  vi.spyOn(supabaseBrowser, "getSupabaseBrowserClient").mockReturnValue({
    auth: {
      getSession: async () => ({
        data: { session: { access_token: "tok_real_http_test" } },
      }),
    },
  } as unknown as ReturnType<typeof supabaseBrowser.getSupabaseBrowserClient>);
}

const VALID_SUBMIT_INPUT = {
  schema_version: FEEDBACK_TICKET_SCHEMA_VERSION,
  source: "web" as const,
  category: "bug" as const,
  title: "Body stall timeout regression test",
};

describe("feedback-client-api real HTTP body-read timeout & response semantics", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("aborts POST submitFeedbackTicket and DELETE deleteMyFeedbackTicket promptly when headers arrive immediately but body stalls past timeoutMs", async () => {
    const server = await startLocalServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.searchParams.get("mode") === "stall-500") {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.flushHeaders();
        res.write('{"error":"interrupted');
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.flushHeaders();
      res.write('{"outcome":"');
      // Intentionally stall without calling res.end().
    });
    cleanups.push(server.close);
    stubFeedbackAuth(server.baseUrl);

    const postStart = Date.now();
    await expect(
      submitFeedbackTicket(VALID_SUBMIT_INPUT, "en", { timeoutMs: 80 }),
    ).rejects.toThrow(/Network request failed/i);
    expect(Date.now() - postStart).toBeLessThan(1500);

    const deleteStart = Date.now();
    await expect(
      deleteMyFeedbackTicket(42, "en", { timeoutMs: 80 }),
    ).rejects.toThrow(/Network request failed/i);
    expect(Date.now() - deleteStart).toBeLessThan(1500);

    // Also verify stalled error-status body is NOT swallowed by JSON fallback into generic status error.
    const stall500Server = await startLocalServer((_req, res) => {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.flushHeaders();
      res.write('{"error":');
    });
    cleanups.push(stall500Server.close);
    stubFeedbackAuth(stall500Server.baseUrl);

    const deleteErrStart = Date.now();
    await expect(
      deleteMyFeedbackTicket(42, "en", { timeoutMs: 80 }),
    ).rejects.toThrow(/Network request failed/i);
    expect(Date.now() - deleteErrStart).toBeLessThan(1500);
  });

  it("preserves 204 No Content, non-JSON error status mapping, and valid JSON responses over real HTTP", async () => {
    let mode: "post-ok" | "post-502-html" | "delete-204" | "delete-404-html" = "post-ok";
    const server = await startLocalServer((req, res) => {
      if (req.method === "POST" && mode === "post-ok") {
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            outcome: "created",
            ticket_id: 77,
            status: "open",
            workspace_url: "/me#feedback-77",
          }),
        );
        return;
      }
      if (req.method === "POST" && mode === "post-502-html") {
        res.writeHead(502, { "Content-Type": "text/html" });
        res.end("<html><body>502 Bad Gateway</body></html>");
        return;
      }
      if (req.method === "DELETE" && mode === "delete-204") {
        res.writeHead(204);
        res.end();
        return;
      }
      res.writeHead(404, { "Content-Type": "text/html" });
      res.end("<html><body>Not Found</body></html>");
    });
    cleanups.push(server.close);
    stubFeedbackAuth(server.baseUrl);

    const created = await submitFeedbackTicket(VALID_SUBMIT_INPUT, "en", { timeoutMs: 2000 });
    expect(created).toEqual({
      outcome: "created",
      ticket_id: 77,
      status: "open",
      workspace_url: "/me#feedback-77",
    });

    mode = "post-502-html";
    await expect(
      submitFeedbackTicket(VALID_SUBMIT_INPUT, "en", { timeoutMs: 2000 }),
    ).rejects.toThrow(/502/);

    mode = "delete-204";
    await expect(deleteMyFeedbackTicket(77, "en", { timeoutMs: 2000 })).resolves.toBeUndefined();

    mode = "delete-404-html";
    await expect(deleteMyFeedbackTicket(77, "en", { timeoutMs: 2000 })).rejects.toThrow(
      /not found|no longer exists|找不到|不存在/i,
    );
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createLogger,
  redactString,
  redactValue,
  resolveRequestId,
  safeUrlForLog,
  serializeError,
  withRequestId,
} from "@/lib/logger";

import {
  createLogger as createEdgeLogger,
  redactString as edgeRedactString,
  redactValue as edgeRedactValue,
  resolveRequestId as edgeResolveRequestId,
  serializeError as edgeSerializeError,
  withRequestId as edgeWithRequestId,
} from "../../supabase/functions/_shared/logger";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("structured logger", () => {
  it("emits single-line JSON with ts, level, component, event, and child fields without allowing field clobbering", () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});

    const logger = createLogger("worker:edge", { request_id: "req-1" });
    logger.info("request_ok", { status: 200, level: "fake", component: "other" });
    logger.child({ route: "/mcp" }).warn("slow_request", { elapsed_ms: 1450 });
    logger.error("boom", { authorization: "Bearer super-secret-jwt" });
    logger.debug("trace_step", { step: 1 });

    expect(logSpy).toHaveBeenCalledTimes(1);
    const infoLine = String(logSpy.mock.calls[0]![0]);
    expect(infoLine).not.toContain("\n");
    const infoParsed = JSON.parse(infoLine);
    expect(infoParsed).toMatchObject({
      level: "info",
      component: "worker:edge",
      event: "request_ok",
      request_id: "req-1",
      status: 200,
    });
    expect(Date.parse(infoParsed.ts)).not.toBeNaN();

    const warnParsed = JSON.parse(String(warnSpy.mock.calls[0]![0]));
    expect(warnParsed).toMatchObject({
      level: "warn",
      component: "worker:edge",
      event: "slow_request",
      request_id: "req-1",
      route: "/mcp",
      elapsed_ms: 1450,
    });

    const errParsed = JSON.parse(String(errSpy.mock.calls[0]![0]));
    expect(errParsed.authorization).toBe("[REDACTED]");

    const debugParsed = JSON.parse(String(debugSpy.mock.calls[0]![0]));
    expect(debugParsed).toMatchObject({ level: "debug", event: "trace_step", step: 1 });
  });

  it("resolves request ID with precedence cf-ray -> x-request-id -> generated UUID and rejects unsafe header chars", () => {
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const both = new Headers({
      "cf-ray": "91234abcd-SJC",
      "x-request-id": "client-req-1",
    });
    expect(resolveRequestId(both)).toBe("91234abcd-SJC");

    for (const badHeader of [
      "  trace-42\r\nEvil: 1  ",
      "req-测试-123",
      "req\x1b[31m-ansi\x0b-vtab",
      "a".repeat(129),
    ]) {
      const webId = resolveRequestId({ "x-request-id": badHeader });
      const edgeId = edgeResolveRequestId({ "x-request-id": badHeader });
      expect(webId).toMatch(uuidRe);
      expect(edgeId).toMatch(uuidRe);
      expect(withRequestId(new Response("ok"), webId).headers.get("X-Request-Id")).toBe(webId);
      expect(edgeWithRequestId(new Response("ok"), edgeId).headers.get("X-Request-Id")).toBe(edgeId);
    }

    const safeWebRes = withRequestId(new Response("ok"), "req-测试-123");
    expect(safeWebRes.headers.get("X-Request-Id")).toMatch(uuidRe);
    const safeEdgeRes = edgeWithRequestId(new Response("ok"), "req-测试-123");
    expect(safeEdgeRes.headers.get("X-Request-Id")).toMatch(uuidRe);

    expect(resolveRequestId(new Headers({ "X-Request-Id": "header-id-9" }))).toBe("header-id-9");

    const generated = resolveRequestId(new Headers());
    expect(generated).toMatch(uuidRe);
  });

  it("attaches X-Request-Id cleanly while preserving status, headers, body, and 204/304 empty bodies", async () => {
    const original = new Response(JSON.stringify({ ok: true }), {
      status: 201,
      headers: { "Content-Type": "application/json", ETag: '"abc"' },
    });
    const tagged = withRequestId(original, "ray-123");
    expect(tagged.status).toBe(201);
    expect(tagged.headers.get("X-Request-Id")).toBe("ray-123");
    expect(tagged.headers.get("ETag")).toBe('"abc"');
    expect(await tagged.json()).toEqual({ ok: true });

    const notModified = withRequestId(new Response(null, { status: 304, headers: { ETag: '"abc"' } }), "ray-304");
    expect(notModified.status).toBe(304);
    expect(notModified.headers.get("X-Request-Id")).toBe("ray-304");
    expect(await notModified.text()).toBe("");
  });

  it("serializes errors with code, status, nested cause, and bounded redacted stack", () => {
    const rootCause = Object.assign(
      new Error("connect postgres://admin:s3cr3tPass@db.internal:5432/app failed"),
      { code: "ECONNREFUSED", status: 503 },
    );
    const wrapped = new Error("upstream failed with Bearer eyJhbGciOi.eyJzdWIiOi.sig123456", {
      cause: rootCause,
    });
    const serialized = serializeError(wrapped);

    expect(serialized.name).toBe("Error");
    expect(serialized.message).toBe("upstream failed with Bearer [REDACTED]");
    expect(serialized.stack).toEqual(expect.any(String));
    expect(serialized.stack!.split("\n").length).toBeLessThanOrEqual(8);
    expect(serialized.cause).toMatchObject({
      name: "Error",
      message: "connect postgres://admin:[REDACTED]@db.internal:5432/app failed",
      code: "ECONNREFUSED",
      status: 503,
    });

    expect(serializeError({ message: "db error", code: "42703", status: 400 })).toEqual({
      name: "Error",
      message: "db error",
      code: "42703",
      status: 400,
    });
    expect(serializeError("raw failure sk-proj-1234567890abcdef")).toEqual({
      name: "Error",
      message: "raw failure [REDACTED]",
    });
    expect(
      serializeError(
        "trailing hyphen tokens eyJhbGciOi.eyJzdWIiOi.sig12--- sk-proj-abc--- sb_secret_ab-- end",
      ),
    ).toEqual({
      name: "Error",
      message: "trailing hyphen tokens [REDACTED] [REDACTED] [REDACTED] end",
    });

    const nullProto: Record<string, unknown> = Object.create(null);
    nullProto.self = nullProto;
    nullProto.api_key = "sk-proj-secret123456";
    for (const serialize of [serializeError, edgeSerializeError]) {
      const direct = serialize(nullProto);
      expect(direct.name).toBe("Error");
      expect(direct.message).toContain("[Circular]");
      expect(direct.message).not.toContain("sk-proj-secret123456");

      const asCause = serialize(new Error("outer", { cause: nullProto }));
      expect(asCause.cause).toContain("[Circular]");
      expect(String(asCause.cause)).not.toContain("sk-proj-secret123456");
    }
  });

  it("redacts path-embedded secrets in safeUrlForLog for both valid and malformed URLs", () => {
    expect(safeUrlForLog("https://api.example.com/v1/sk-proj-supersecret999/items?key=abc")).toBe(
      "https://api.example.com/v1/[REDACTED]/items",
    );
    expect(safeUrlForLog("https://user:hunter2@api.example.com/v1/ghp_1234567890ab/runs#frag")).toBe(
      "https://api.example.com/v1/[REDACTED]/runs",
    );
    expect(safeUrlForLog("not-a-url/hf_abcdef123456?token=secret")).toBe("not-a-url/[REDACTED]");
  });

  it("redacts secret keys and inline secret patterns while preserving benign diagnostic metrics", () => {
    const raw =
      "Bearer abc12345 postgres://u:p@h/db sk-proj-abcdef123456 ghp_1234567890ab github_pat_11ABCDEF_xyz hf_abcdef123456 apikey=topsecret";
    const redacted = redactString(raw);
    expect(redacted).not.toContain("abc12345");
    expect(redacted).not.toContain(":p@");
    expect(redacted).not.toContain("sk-proj-");
    expect(redacted).not.toContain("ghp_");
    expect(redacted).not.toContain("github_pat_");
    expect(redacted).not.toContain("hf_");
    expect(redacted).not.toContain("topsecret");
    expect(redacted).toContain("Bearer [REDACTED]");
    expect(redacted).toContain("postgres://u:[REDACTED]@h/db");

    const circular: Record<string, unknown> = {
      authorization: "Bearer xyz123",
      apikey: "k1",
      api_key: "k2",
      apiKey: "k3",
      token: "t1",
      githubToken: "t2",
      secret: "s1",
      password: "p1",
      cookie: "sid=1",
      service_role: "sr1",
      serviceRoleKey: "sr2",
      x_markdown_tokens: 420,
      token_count: 12,
      nested: {
        url: "https://user:hunter2@example.com/path?api_key=abc123",
      },
    };
    circular.self = circular;

    const cleaned = redactValue(circular) as Record<string, unknown>;
    for (const secretKey of [
      "authorization",
      "apikey",
      "api_key",
      "apiKey",
      "token",
      "githubToken",
      "secret",
      "password",
      "cookie",
      "service_role",
      "serviceRoleKey",
    ]) {
      expect(cleaned[secretKey], secretKey).toBe("[REDACTED]");
    }
    expect(cleaned.x_markdown_tokens).toBe(420);
    expect(cleaned.token_count).toBe(12);
    expect(cleaned.self).toBe("[Circular]");
    expect((cleaned.nested as Record<string, unknown>).url).toBe(
      "https://user:[REDACTED]@example.com/path?api_key=[REDACTED]",
    );
  });

  it("keeps supabase/functions/_shared/logger.ts in strict parity with src/lib/logger.ts", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const sample =
      "Bearer secret123 ghp_99999999 hf_88888888 sk-12345678 eyJhbGciOi.eyJzdWIiOi.sig12--- sk-proj-abc--- sb_secret_ab--";
    expect(edgeRedactString(sample)).toBe(redactString(sample));
    expect(edgeRedactString(sample)).toBe(
      "Bearer [REDACTED] [REDACTED] [REDACTED] [REDACTED] [REDACTED] [REDACTED] [REDACTED]",
    );
    expect(edgeResolveRequestId(new Headers({ "cf-ray": "ray-9" }))).toBe(
      resolveRequestId(new Headers({ "cf-ray": "ray-9" })),
    );
    expect(edgeSerializeError(new Error("fail hf_abcd1234")).message).toBe(
      serializeError(new Error("fail hf_abcd1234")).message,
    );
    expect(edgeRedactValue({ service_role: "x", count: 3 })).toEqual(
      redactValue({ service_role: "x", count: 3 }),
    );

    const res = edgeWithRequestId(new Response("ok", { status: 200 }), "req-edge");
    expect(res.headers.get("X-Request-Id")).toBe("req-edge");

    createEdgeLogger("edge:test").error("edge_evt", { token: "hidden", ok: false });
    const parsed = JSON.parse(String(errSpy.mock.calls[0]![0]));
    expect(parsed).toMatchObject({
      level: "error",
      component: "edge:test",
      event: "edge_evt",
      token: "[REDACTED]",
      ok: false,
    });
  });
});

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BenchmarkQuickLaunchActions } from "@/components/site/benchmarks-launch-bar";
import { buildHardwareIndex, submissionToRow } from "@/modules/community/benchmark-rows";
import { parseModelSecurityPolicy } from "@/modules/community/model-security";
import { handleSubmitRequest } from "../supabase/functions/inferyard-submit/handler.ts";
import {
  resetSecurityPolicyCacheForTests,
  SECURITY_POLICY_CACHE_TTL_MS,
  SECURITY_POLICY_STALE_TTL_MS,
} from "../supabase/functions/inferyard-submit/security.ts";
import { submission } from "./benchmark-test-fixtures";

const POLICY = {
  schema_version: 1,
  definition: "model-security-policy.v1",
  advisories: [
    {
      id: "EVO-SEC-2026-0001",
      status: "active",
      severity: "block",
      scope: "repo",
      platform: "huggingface",
      repo: "AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF",
      summary: "Poisoned chat template.",
      added_at: "2026-12-25",
    },
  ],
};

const BASE_SUBMIT = {
  schema_version: "community-submission.v1",
  source_manifest_sha256: "b".repeat(64),
  artifact_id: "Qwen4-35B-A3B-Uncensored-GGUF",
  model_source_ref: "Qwen4-35B-A3B-Uncensored-GGUF",
  model_title: "Qwen4-35B-A3B-Uncensored-GGUF",
  model_publisher: "AmbreAi",
  binding_confidence: "unmatched_local",
  engine: "llama-cpp",
  backend: "metal",
  suite: "zh-core",
  bundle_version: "3.1.0",
  scorer_version: "phase2.v3",
  reasoning_mode: "off",
  speed_metric: "decode_tps",
  speed_tps: 62.5,
  passed: 110,
  total: 120,
  pass_rate: 0.9167,
  peak_mem_bytes: 6200000000,
  hardware_label: "Apple M4 Max 64GB",
  hardware_class: "apple-m4-max-64g",
};

function makeClient() {
  const rpcCalls: string[] = [];
  const client = {
    auth: {
      async getUser() {
        return { data: { user: { id: "11111111-1111-1111-1111-111111111111", identities: [{ provider: "github" }] } }, error: null };
      },
    },
    async rpc(fn: string) {
      rpcCalls.push(fn);
      return { data: { http_status: 201, outcome: "created" }, error: null };
    },
  };
  return { client, rpcCalls };
}

afterEach(() => {
  resetSecurityPolicyCacheForTests();
  vi.restoreAllMocks();
});

describe("ModelGuard R1 regression guards", () => {
  it("blocks split publisher + repo name in both submit handler and quick launch while keeping safe publishers allowed", async () => {
    const fetchBundle = vi.fn(async () => Response.json({ catalog: { models: [] }, evidence: {}, security: POLICY })) as unknown as typeof fetch;
    const { client, rpcCalls } = makeClient();
    const blockedRes = await handleSubmitRequest(
      new Request("https://example.invalid/functions/v1/inferyard-submit", {
        method: "POST",
        headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
        body: JSON.stringify(BASE_SUBMIT),
      }),
      { adminClient: client, fetchImpl: fetchBundle, catalogBundleUrl: "https://example.invalid/split.json" },
    );
    expect(blockedRes.status).toBe(400);
    expect((await blockedRes.json()).error).toBe("blocked_model_security");
    expect(rpcCalls).toEqual([]);

    const { client: okClient } = makeClient();
    const okRes = await handleSubmitRequest(
      new Request("https://example.invalid/functions/v1/inferyard-submit", {
        method: "POST",
        headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
        body: JSON.stringify({ ...BASE_SUBMIT, model_publisher: "AtomicChat" }),
      }),
      { adminClient: okClient, fetchImpl: fetchBundle, catalogBundleUrl: "https://example.invalid/split.json" },
    );
    expect(okRes.status).toBe(201);

    const parsed = parseModelSecurityPolicy(POLICY);
    const blockedSub = submission({
      artifact_id: BASE_SUBMIT.artifact_id,
      model_title: BASE_SUBMIT.model_title,
      model_publisher: "AmbreAi",
      launch_config: { startup_args: ["-fa", "on"] },
    });
    const blockedRow = submissionToRow(blockedSub, undefined, buildHardwareIndex([], [blockedSub], []));
    expect(renderToStaticMarkup(createElement(BenchmarkQuickLaunchActions, { row: blockedRow, securityPolicy: parsed, locale: "en" }))).toBe("");

    const safeSub = submission({ ...blockedSub, model_publisher: "AtomicChat" });
    const safeRow = submissionToRow(safeSub, undefined, buildHardwareIndex([], [safeSub], []));
    expect(renderToStaticMarkup(createElement(BenchmarkQuickLaunchActions, { row: safeRow, securityPolicy: parsed, locale: "en" }))).toContain("inferyard://");
  });

  it("redacts signed URLs, returns retryable 503 without ingest on cold outage/malformed policy, and enforces bounded stale snapshots during transient failures", async () => {
    const warns: string[] = [];
    const errors: string[] = [];
    vi.spyOn(console, "warn").mockImplementation((line) => warns.push(String(line)));
    vi.spyOn(console, "error").mockImplementation((line) => errors.push(String(line)));

    const { client: netClient, rpcCalls: netRpc } = makeClient();
    const netRes = await handleSubmitRequest(
      new Request("https://example.invalid/functions/v1/inferyard-submit", {
        method: "POST",
        headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
        body: JSON.stringify(BASE_SUBMIT),
      }),
      {
        adminClient: netClient,
        catalogBundleUrl: "https://example.invalid/net.json?X-Amz-Signature=secret_sig_marker",
        fetchImpl: (async (url: string | URL | Request) => {
          throw new TypeError(`error sending request for url (${String(url)}): reset`);
        }) as unknown as typeof fetch,
      },
    );
    expect(netRes.status).toBe(503);
    expect(netRes.headers.get("Retry-After")).toBe("30");
    expect(await netRes.json()).toEqual({ error: "security_policy_unavailable", retryable: true });
    expect(netRpc).toEqual([]);
    expect(warns.join("\n")).toContain("inferyard_submit_security_policy_fetch_failed");
    expect(warns.join("\n")).not.toContain("secret_sig_marker");
    expect(errors.join("\n")).toContain("inferyard_submit_security_policy_unavailable");

    warns.length = 0;
    let fetches = 0;
    const malformedFetch = (async () => {
      fetches += 1;
      return Response.json({ catalog: { models: [] }, evidence: {}, security: { ...POLICY, advisories: {} } });
    }) as unknown as typeof fetch;
    for (let i = 0; i < 2; i += 1) {
      const { client: malClient, rpcCalls: malRpc } = makeClient();
      const malRes = await handleSubmitRequest(
        new Request("https://example.invalid/functions/v1/inferyard-submit", {
          method: "POST",
          headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
          body: JSON.stringify(BASE_SUBMIT),
        }),
        { adminClient: malClient, fetchImpl: malformedFetch, catalogBundleUrl: "https://example.invalid/mal.json" },
      );
      expect(malRes.status).toBe(503);
      expect(malRes.headers.get("Retry-After")).toBe("30");
      expect(await malRes.json()).toEqual({ error: "security_policy_unavailable", retryable: true });
      expect(malRpc).toEqual([]);
    }
    expect(fetches).toBe(2);
    expect(warns.join("\n")).toContain("inferyard_submit_security_policy_malformed");

    warns.length = 0;
    let nowMs = 1_700_000_000_000;
    let phase: "ok" | "timeout" | "malformed" = "ok";
    const transientFetch = (async () => {
      if (phase === "ok") {
        return Response.json({ catalog: { models: [] }, evidence: {}, security: POLICY });
      }
      if (phase === "malformed") {
        return Response.json({ catalog: { models: [] }, evidence: {}, security: { ...POLICY, advisories: {} } });
      }
      const err = new Error("aborted");
      err.name = "AbortError";
      throw err;
    }) as unknown as typeof fetch;
    const staleUrl = "https://example.invalid/stale.json";

    const { client: warmClient } = makeClient();
    const warmRes = await handleSubmitRequest(
      new Request("https://example.invalid/functions/v1/inferyard-submit", {
        method: "POST",
        headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
        body: JSON.stringify({ ...BASE_SUBMIT, model_publisher: "AtomicChat" }),
      }),
      { adminClient: warmClient, fetchImpl: transientFetch, catalogBundleUrl: staleUrl, now: () => nowMs },
    );
    expect(warmRes.status).toBe(201);

    nowMs += SECURITY_POLICY_CACHE_TTL_MS + 1;
    phase = "timeout";
    const { client: staleBlockedClient, rpcCalls: staleBlockedRpc } = makeClient();
    const staleBlockedRes = await handleSubmitRequest(
      new Request("https://example.invalid/functions/v1/inferyard-submit", {
        method: "POST",
        headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
        body: JSON.stringify(BASE_SUBMIT),
      }),
      { adminClient: staleBlockedClient, fetchImpl: transientFetch, catalogBundleUrl: staleUrl, now: () => nowMs },
    );
    expect(staleBlockedRes.status).toBe(400);
    expect((await staleBlockedRes.json()).error).toBe("blocked_model_security");
    expect(staleBlockedRpc).toEqual([]);
    expect(warns.join("\n")).toContain("inferyard_submit_security_policy_stale_fallback");

    phase = "malformed";
    const { client: staleOkClient, rpcCalls: staleOkRpc } = makeClient();
    const staleOkRes = await handleSubmitRequest(
      new Request("https://example.invalid/functions/v1/inferyard-submit", {
        method: "POST",
        headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
        body: JSON.stringify({ ...BASE_SUBMIT, model_publisher: "AtomicChat" }),
      }),
      { adminClient: staleOkClient, fetchImpl: transientFetch, catalogBundleUrl: staleUrl, now: () => nowMs },
    );
    expect(staleOkRes.status).toBe(201);
    expect(staleOkRpc).toContain("ingest_benchmark_submission");

    nowMs += SECURITY_POLICY_STALE_TTL_MS;
    phase = "timeout";
    const { client: expiredClient, rpcCalls: expiredRpc } = makeClient();
    const expiredRes = await handleSubmitRequest(
      new Request("https://example.invalid/functions/v1/inferyard-submit", {
        method: "POST",
        headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
        body: JSON.stringify({ ...BASE_SUBMIT, model_publisher: "AtomicChat" }),
      }),
      { adminClient: expiredClient, fetchImpl: transientFetch, catalogBundleUrl: staleUrl, now: () => nowMs },
    );
    expect(expiredRes.status).toBe(503);
    expect(expiredRpc).toEqual([]);
  });

  it("deduplicates concurrent R2 bundle loads and still re-reads policyCache when an independent sibling fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    let releaseShared!: () => void;
    const sharedFetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          releaseShared = () =>
            resolve(Response.json({ catalog: { models: [] }, evidence: {}, security: POLICY }));
        }),
    ) as unknown as typeof fetch;

    const dedupUrl = "https://example.invalid/dedup.json";
    const { client: d1, rpcCalls: dr1 } = makeClient();
    const { client: d2, rpcCalls: dr2 } = makeClient();
    const dp1 = handleSubmitRequest(
      new Request("https://example.invalid/functions/v1/inferyard-submit", {
        method: "POST",
        headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
        body: JSON.stringify(BASE_SUBMIT),
      }),
      { adminClient: d1, fetchImpl: sharedFetch, catalogBundleUrl: dedupUrl },
    );
    const dp2 = handleSubmitRequest(
      new Request("https://example.invalid/functions/v1/inferyard-submit", {
        method: "POST",
        headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
        body: JSON.stringify(BASE_SUBMIT),
      }),
      { adminClient: d2, fetchImpl: sharedFetch, catalogBundleUrl: dedupUrl },
    );
    await new Promise((r) => setTimeout(r, 10));
    expect(sharedFetch).toHaveBeenCalledTimes(1);
    releaseShared();
    const [dRes1, dRes2] = await Promise.all([dp1, dp2]);
    expect(dRes1.status).toBe(400);
    expect(dRes2.status).toBe(400);
    expect(dr1).toEqual([]);
    expect(dr2).toEqual([]);

    let releaseFirst!: () => void;
    let releaseSecond!: () => void;
    const firstFetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          releaseFirst = () =>
            resolve(Response.json({ catalog: { models: [] }, evidence: {}, security: POLICY }));
        }),
    ) as unknown as typeof fetch;
    const secondFetch = vi.fn(
      () =>
        new Promise<Response>((_, reject) => {
          releaseSecond = () => {
            const err = new Error("aborted");
            err.name = "AbortError";
            reject(err);
          };
        }),
    ) as unknown as typeof fetch;

    const raceUrl = "https://example.invalid/race.json";
    const { client: c1, rpcCalls: r1 } = makeClient();
    const { client: c2, rpcCalls: r2 } = makeClient();
    const p1 = handleSubmitRequest(
      new Request("https://example.invalid/functions/v1/inferyard-submit", {
        method: "POST",
        headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
        body: JSON.stringify(BASE_SUBMIT),
      }),
      { adminClient: c1, fetchImpl: firstFetch, catalogBundleUrl: raceUrl },
    );
    const p2 = handleSubmitRequest(
      new Request("https://example.invalid/functions/v1/inferyard-submit", {
        method: "POST",
        headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
        body: JSON.stringify(BASE_SUBMIT),
      }),
      { adminClient: c2, fetchImpl: secondFetch, catalogBundleUrl: raceUrl },
    );

    await new Promise((r) => setTimeout(r, 10));
    releaseFirst();
    const res1 = await p1;
    releaseSecond();
    const res2 = await p2;

    expect(res1.status).toBe(400);
    expect(res2.status).toBe(400);
    expect((await res2.json()).error).toBe("blocked_model_security");
    expect(r1).toEqual([]);
    expect(r2).toEqual([]);
  });

  it("enforces platform, catalog revision, and template_sha256 advisories without matching source_manifest_sha256 as file_sha256", async () => {
    const revBad = "1".repeat(40);
    const revGood = "2".repeat(40);
    const fileSha = "c".repeat(64);
    const tmplSha = "d".repeat(64);
    const extendedPolicy = {
      schema_version: 1,
      definition: "model-security-policy.v1",
      advisories: [
        {
          id: "EVO-SEC-2026-0101",
          status: "active",
          severity: "block",
          scope: "repo",
          platform: "huggingface",
          repo: "DualHost/ScopedModel",
          summary: "Blocked only on HuggingFace.",
        },
        {
          id: "EVO-SEC-2026-0102",
          status: "active",
          severity: "block",
          scope: "revision",
          platform: "huggingface",
          repo: "MixedOrg/PinnedModel",
          revision: revBad,
          summary: "Bad revision.",
        },
        {
          id: "EVO-SEC-2026-0103",
          status: "active",
          severity: "block",
          scope: "sha256",
          sha256: [fileSha],
          summary: "Bad weight hash.",
        },
        {
          id: "EVO-SEC-2026-0104",
          status: "active",
          severity: "block",
          scope: "template_sha256",
          template_sha256: [tmplSha],
          summary: "Poisoned template hash.",
        },
      ],
    };
    const fetchBundle = vi.fn(async () =>
      Response.json({
        catalog: {
          models: [
            {
              title: "Pinned Model",
              publisher: "MixedOrg",
              artifacts: [
                { id: "pinned-bad-rev", sources: { hf: { repo: "MixedOrg/PinnedModel", revision: revBad } } },
                { id: "pinned-good-rev", sources: { hf: { repo: "MixedOrg/PinnedModel", revision: revGood } } },
                { id: "dual-ms-only", sources: { modelscope: { repo: "DualHost/ScopedModel" } } },
              ],
            },
          ],
        },
        security: extendedPolicy,
      }),
    ) as unknown as typeof fetch;

    const send = (patch: Record<string, unknown>) => {
      const { client, rpcCalls } = makeClient();
      return handleSubmitRequest(
        new Request("https://example.invalid/functions/v1/inferyard-submit", {
          method: "POST",
          headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
          body: JSON.stringify({
            ...BASE_SUBMIT,
            artifact_id: "clean-artifact",
            model_source_ref: "",
            model_title: "Clean Model",
            model_publisher: "CleanOrg",
            ...patch,
          }),
        }),
        { adminClient: client, fetchImpl: fetchBundle, catalogBundleUrl: "https://example.invalid/ext.json" },
      ).then(async (res) => ({ status: res.status, body: await res.json(), rpcCalls }));
    };

    expect(await send({ model_source_ref: "https://huggingface.co/DualHost/ScopedModel" })).toMatchObject({
      status: 400,
      body: { error: "blocked_model_security", advisory_id: "EVO-SEC-2026-0101" },
      rpcCalls: [],
    });
    expect(await send({ model_source_ref: "https://modelscope.cn/models/DualHost/ScopedModel" })).toMatchObject({
      status: 201,
    });
    expect(await send({ artifact_id: "dual-ms-only" })).toMatchObject({ status: 201 });

    expect(await send({ artifact_id: "pinned-bad-rev" })).toMatchObject({
      status: 400,
      body: { error: "blocked_model_security", advisory_id: "EVO-SEC-2026-0102" },
      rpcCalls: [],
    });
    expect(await send({ artifact_id: "pinned-good-rev" })).toMatchObject({ status: 201 });

    expect(await send({ source_manifest_sha256: fileSha })).toMatchObject({ status: 201 });
    expect(await send({ file_sha256: fileSha })).toMatchObject({
      status: 400,
      body: { error: "blocked_model_security", advisory_id: "EVO-SEC-2026-0103" },
      rpcCalls: [],
    });
    expect(await send({ template_sha256: tmplSha, platform: "modelscope" })).toMatchObject({
      status: 400,
      body: { error: "blocked_model_security", advisory_id: "EVO-SEC-2026-0104" },
      rpcCalls: [],
    });
  });
});

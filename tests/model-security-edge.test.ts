import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BenchmarkQuickLaunchActions } from "@/components/site/benchmarks-launch-bar";
import { buildHardwareIndex, submissionToRow } from "@/modules/community/benchmark-rows";
import { parseModelSecurityPolicy } from "@/modules/community/model-security";
import { handleSubmitRequest } from "../supabase/functions/inferyard-submit/handler.ts";
import { resetSecurityPolicyCacheForTests } from "../supabase/functions/inferyard-submit/security.ts";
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

  it("redacts signed URLs from network fetch errors and warns without caching malformed security objects", async () => {
    const warns: string[] = [];
    vi.spyOn(console, "warn").mockImplementation((line) => warns.push(String(line)));

    const { client: netClient } = makeClient();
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
    expect(netRes.status).toBe(201);
    expect(warns.join("\n")).toContain("inferyard_submit_security_policy_fetch_failed");
    expect(warns.join("\n")).not.toContain("secret_sig_marker");

    warns.length = 0;
    let fetches = 0;
    const malformedFetch = (async () => {
      fetches += 1;
      return Response.json({ catalog: { models: [] }, evidence: {}, security: { ...POLICY, advisories: {} } });
    }) as unknown as typeof fetch;
    for (let i = 0; i < 2; i += 1) {
      const { client: malClient } = makeClient();
      const malRes = await handleSubmitRequest(
        new Request("https://example.invalid/functions/v1/inferyard-submit", {
          method: "POST",
          headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
          body: JSON.stringify(BASE_SUBMIT),
        }),
        { adminClient: malClient, fetchImpl: malformedFetch, catalogBundleUrl: "https://example.invalid/mal.json" },
      );
      expect(malRes.status).toBe(201);
    }
    expect(fetches).toBe(2);
    expect(warns.join("\n")).toContain("inferyard_submit_security_policy_malformed");
  });
});

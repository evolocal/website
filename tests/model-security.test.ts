import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));

const mockUseBenchmarkData = vi.fn();
const mockTrackStatePatch = vi.fn<() => Partial<TrackViewState>>(() => ({}));

vi.mock("@/components/site/use-benchmark-data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/site/use-benchmark-data")>();
  return { ...actual, useBenchmarkData: (...args: unknown[]) => mockUseBenchmarkData(...args) };
});

vi.mock("@/modules/community/benchmark-track-url", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/modules/community/benchmark-track-url")>();
  return {
    ...actual,
    defaultTrackViewState: (track: Parameters<typeof actual.defaultTrackViewState>[0]) => ({
      ...actual.defaultTrackViewState(track),
      ...mockTrackStatePatch(),
    }),
  };
});

import { BenchmarkLaunchBar, BenchmarkQuickLaunchActions } from "@/components/site/benchmarks-launch-bar";
import { BenchmarkRowDetail } from "@/components/site/benchmarks-row-detail";
import { BenchmarksSubmissionsView } from "@/components/site/benchmarks-submissions-view";
import { BenchmarksTrackWorkspace } from "@/components/site/benchmarks-track-workspace";
import { buildHardwareIndex, officialToRow, submissionToRow } from "@/modules/community/benchmark-rows";
import type { TrackViewState } from "@/modules/community/benchmark-track-url";
import { communitySubmissionInputSchema } from "@/modules/community/contracts";
import { buildInferYardDeepLink } from "@/modules/community/launch-config";
import { isBlockedBySecurityPolicy, matchBlockedModelAdvisory, parseModelSecurityPolicy } from "@/modules/community/model-security";
import { fetchOfficialCatalogBrowser, fetchOfficialCatalogData, parseOfficialCatalogData } from "@/modules/community/official-catalog";

import type { GitHubAuthClient } from "../supabase/functions/_shared/edge-auth";
import { handleSubmitRequest, type SubmitAdminClient } from "../supabase/functions/inferyard-submit/handler";
import { resetSecurityPolicyCacheForTests } from "../supabase/functions/inferyard-submit/security";
import { parseCommunitySubmission } from "../supabase/functions/inferyard-submit/validate";
import { aggregate, official, submission } from "./benchmark-test-fixtures";

const FILE_SHA = "b".repeat(64);
const TEMPLATE_SHA = "c".repeat(64);
const BAD_REV = "1".repeat(40);
const GOOD_REV = "2".repeat(40);
const ADVISORY_URL = "https://jfrog.com/blog/ambreai-qwen4-gguf-chat-template-prompt-injection/";

const INFERYARD_CANONICAL_POLICY_RAW = {
  schema_version: 1,
  definition: "model-security-policy.v1",
  advisories: [
    { id: "EVO-SEC-2026-0001", status: "active", severity: "block", scope: "repo", platform: "huggingface", repo: "AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF", vector: "chat_template_injection", summary: "GGUF chat_template injects prompt payload dropping malware.", evidence_urls: [ADVISORY_URL], added_at: "2026-12-25" },
    { id: "EVO-SEC-2026-0002", status: "revoked", severity: "block", scope: "repo", repo: "RestoredOrg/Safe-Model-GGUF", summary: "Previously blocked repo restored.", added_at: "2026-12-25", revoked_reason: "False positive resolved." },
    { id: "EVO-SEC-2026-0003", status: "active", severity: "warn", scope: "repo", repo: "WarnOnlyOrg/Custom-MLX", vector: "custom_python_code", summary: "Model includes custom tokenizer python scripts.", added_at: "2026-12-25" },
    { id: "EVO-SEC-2026-0004", status: "active", severity: "block", scope: "publisher", publisher: "MaliciousOrg", summary: "Confirmed malicious publisher.", evidence_urls: [ADVISORY_URL], added_at: "2026-12-25" },
    { id: "EVO-SEC-2026-0005", status: "active", severity: "block", scope: "sha256", sha256: [FILE_SHA], summary: "Poisoned weight file digest.", evidence_urls: [ADVISORY_URL], added_at: "2026-12-25" },
    { id: "EVO-SEC-2026-0006", status: "active", severity: "block", scope: "template_sha256", template_sha256: [TEMPLATE_SHA], summary: "Poisoned chat template digest.", added_at: "2026-12-25" },
    { id: "EVO-SEC-2026-0007", status: "active", severity: "block", scope: "revision", repo: "MixedOrg/Model-GGUF", revision: BAD_REV, summary: "Compromised commit revision only.", added_at: "2026-12-25" },
  ],
  trusted_chat_templates: {
    qwen3: [{ sha256: "57f1fd00f0013a2be96aa79b857391f27e23df5b5f847072b524c897e24d0361", origin: "Qwen/Qwen3", bytes: 4100 }],
  },
};

const SAMPLE_POLICY_RAW = INFERYARD_CANONICAL_POLICY_RAW;

const VALID_SUBMIT_BASE = {
  schema_version: "community-submission.v1" as const,
  source_manifest_sha256: "a".repeat(64),
  artifact_id: "model-qwen3-8b-q4",
  engine: "llama-cpp",
  backend: "metal",
  suite: "zh-core",
  bundle_version: "3.1.0",
  scorer_version: "phase2.v3",
  reasoning_mode: "off" as const,
  speed_metric: "decode_tps" as const,
  speed_tps: 62.5,
  passed: 110,
  total: 120,
  pass_rate: 0.9167,
  peak_mem_bytes: 6_200_000_000,
  hardware_label: "Apple M4 Max 64GB",
  hardware_class: "apple-m4-max-64g",
};

function makeSubmitClient(): { client: SubmitAdminClient; rpcCalls: string[] } {
  const rpcCalls: string[] = [];
  const authClient: GitHubAuthClient = {
    auth: {
      async getUser(token: string) {
        if (token !== "valid-jwt") return { data: { user: null }, error: { message: "bad" } };
        return {
          data: { user: { id: "11111111-1111-1111-1111-111111111111", identities: [{ provider: "github" }] } },
          error: null,
        };
      },
    },
  };
  const client: SubmitAdminClient = {
    ...authClient,
    async rpc(fn: string) {
      rpcCalls.push(fn);
      if (fn === "sync_profile_from_github_identity") return { data: {}, error: null };
      return { data: { outcome: "created", submission_id: 7, status: "pending", http_status: 201 }, error: null };
    },
  };
  return { client, rpcCalls };
}

beforeEach(() => {
  resetSecurityPolicyCacheForTests();
  mockUseBenchmarkData.mockReset();
  mockTrackStatePatch.mockReset();
  mockTrackStatePatch.mockReturnValue({});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("parseModelSecurityPolicy and matchBlockedModelAdvisory", () => {
  it("parses valid canonical and flat InferYard policies, handles absence, and warns on malformed input", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(parseModelSecurityPolicy(undefined)).toBeNull();
    expect(parseModelSecurityPolicy(null)).toBeNull();
    expect(warnSpy).not.toHaveBeenCalled();

    const parsed = parseModelSecurityPolicy(SAMPLE_POLICY_RAW);
    expect(parsed?.definition).toBe("model-security-policy.v1");
    expect(parsed?.policy_version).toBe("model-security-policy.v1");
    expect(parsed?.advisories).toHaveLength(7);
    expect(parsed?.advisories[0]?.reference_url).toBe(ADVISORY_URL);
    expect(parsed?.advisories[0]?.evidence_urls).toEqual([ADVISORY_URL]);

    const nestedParsed = parseModelSecurityPolicy({
      schema_version: 1,
      policy_version: "2026.12.26.1",
      advisories: [
        {
          id: "EVO-SEC-NESTED-1",
          status: "active",
          severity: "critical",
          action: "block",
          reason_code: "chat_template_injection",
          summary: "Nested match format advisory.",
          reference_url: ADVISORY_URL,
          match: { repos: ["AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF"] },
        },
      ],
    });
    expect(nestedParsed?.policy_version).toBe("2026.12.26.1");
    expect(nestedParsed?.advisories[0]).toMatchObject({
      id: "EVO-SEC-NESTED-1",
      action: "block",
      reason_code: "chat_template_injection",
      reference_url: ADVISORY_URL,
      match: { repos: ["ambreai/qwen4-35b-a3b-uncensored-gguf"] },
    });

    expect(parseModelSecurityPolicy("bad-shape")).toBeNull();
    expect(parseModelSecurityPolicy({ schema_version: 0, advisories: "nope" })).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(warnSpy.mock.calls[0]![0]))).toMatchObject({
      level: "warn",
      component: "community:model-security",
      event: "model_security_policy_malformed",
    });
  });

  it("matches repos, HF/ModelScope URLs, publishers, and SHA-256 hashes while ignoring revoked and warn advisories", () => {
    const policy = parseModelSecurityPolicy(SAMPLE_POLICY_RAW)!;
    const repoCases = [
      "AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF",
      "ambreai/qwen4-35b-a3b-uncensored-gguf",
      "https://huggingface.co/AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF/resolve/main/q4.gguf?download=true",
      "hf.co/AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF:Q4_K_M",
      "https://hf-mirror.com/AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF",
      "models--AmbreAi--Qwen4-35B-A3B-Uncensored-GGUF",
    ];
    for (const ref of repoCases) {
      expect(matchBlockedModelAdvisory(policy, { modelSourceRef: ref })?.id, ref).toBe("EVO-SEC-2026-0001");
    }
    expect(
      matchBlockedModelAdvisory(policy, {
        modelSourceRef: "https://modelscope.cn/models/AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF/summary",
      }),
    ).toBeNull();
    const msPolicy = parseModelSecurityPolicy({
      schema_version: 1,
      policy_version: "2026.12.26.ms",
      advisories: [
        {
          id: "EVO-SEC-MS-1",
          status: "active",
          severity: "block",
          scope: "repo",
          platform: "modelscope",
          repo: "AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF",
          summary: "Blocked on ModelScope only.",
        },
      ],
    })!;
    expect(
      matchBlockedModelAdvisory(msPolicy, {
        modelSourceRef: "https://modelscope.cn/models/AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF/summary",
      })?.id,
    ).toBe("EVO-SEC-MS-1");
    expect(
      matchBlockedModelAdvisory(msPolicy, {
        modelSourceRef: "https://huggingface.co/AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF",
      }),
    ).toBeNull();

    expect(isBlockedBySecurityPolicy(policy, { modelPublisher: "maliciousorg" })).toBe(true);
    expect(isBlockedBySecurityPolicy(policy, { modelSourceRef: "hf.co/MaliciousOrg/Another-Model" })).toBe(true);
    expect(matchBlockedModelAdvisory(policy, { artifactSha256: `sha256:${FILE_SHA.toUpperCase()}` })?.id).toBe("EVO-SEC-2026-0005");
    expect(matchBlockedModelAdvisory(policy, { sourceManifestSha256: FILE_SHA })?.id).toBe("EVO-SEC-2026-0005");
    expect(matchBlockedModelAdvisory(policy, { templateSha256: TEMPLATE_SHA })?.id).toBe("EVO-SEC-2026-0006");
    expect(matchBlockedModelAdvisory(policy, { modelSourceRef: `https://huggingface.co/MixedOrg/Model-GGUF/resolve/${BAD_REV}/a.gguf` })?.id).toBe("EVO-SEC-2026-0007");
    expect(matchBlockedModelAdvisory(policy, { modelSourceRef: `https://huggingface.co/MixedOrg/Model-GGUF/resolve/${GOOD_REV}/a.gguf` })).toBeNull();
    expect(matchBlockedModelAdvisory(policy, { modelSourceRef: "MixedOrg/Model-GGUF" })).toBeNull();
    expect(matchBlockedModelAdvisory(policy, { modelSourceRef: "RestoredOrg/Safe-Model-GGUF" })).toBeNull();
    expect(matchBlockedModelAdvisory(policy, { modelSourceRef: "WarnOnlyOrg/Custom-MLX" })).toBeNull();
    expect(matchBlockedModelAdvisory(policy, { modelSourceRef: "unsloth/Qwen4-35B-A3B-GGUF" })).toBeNull();
  });
});

describe("official catalog parsing, deep-link blocking, and benchmark UI defense", () => {
  const bundleWithSecurity = {
    catalog: {
      models: [
        { id: "qwen4-safe", title: "Qwen4 Safe", publisher: "Qwen", artifacts: [{ id: "model-qwen4-safe-q4", quantization: "Q4_K_M", publisher: "Unsloth", sources: { hf: { repo: "unsloth/Qwen4-35B-A3B-GGUF" } } }] },
        { id: "ambreai-poison", title: "Qwen4 Uncensored", publisher: "AmbreAi", artifacts: [{ id: "model-ambreai-qwen4-q4", quantization: "Q4_K_M", publisher: "AmbreAi", sources: { hf: { repo: "AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF" } } }] },
        { id: "mixed-rev", title: "Mixed Rev", publisher: "MixedOrg", artifacts: [
          { id: "model-mixed-bad", quantization: "Q4_K_M", publisher: "MixedOrg", sources: { hf: { repo: "MixedOrg/Model-GGUF", revision: BAD_REV } } },
          { id: "model-mixed-good", quantization: "Q4_K_M", publisher: "MixedOrg", sources: { hf: { repo: "MixedOrg/Model-GGUF", revision: GOOD_REV } } },
        ] },
      ],
    },
    evidence: {
      "model-qwen4-safe-q4": [{ engine: "llama-cpp", backends: ["metal"], suite: "zh-core", passed: 100, total: 120, speed_tps: 55, hardware_label: "Apple M4 Max" }],
      "model-ambreai-qwen4-q4": [{ engine: "llama-cpp", backends: ["metal"], suite: "zh-core", passed: 110, total: 120, speed_tps: 60, hardware_label: "Apple M4 Max" }],
      "model-mixed-bad": [{ engine: "llama-cpp", backends: ["metal"], suite: "zh-core", passed: 100, total: 120, speed_tps: 55, hardware_label: "Apple M4 Max" }],
      "model-mixed-good": [{ engine: "llama-cpp", backends: ["metal"], suite: "zh-core", passed: 100, total: 120, speed_tps: 55, hardware_label: "Apple M4 Max" }],
    },
    security: SAMPLE_POLICY_RAW,
  };

  it("parses securityPolicy, hides blocked official catalog benchmarks including revision-scoped entries, and annotates blocked artifactMeta", async () => {
    const parsed = parseOfficialCatalogData(bundleWithSecurity);
    expect(parsed.securityPolicy?.policy_version).toBe("model-security-policy.v1");
    expect(parsed.benchmarks.map((b) => b.artifact_id).sort()).toEqual(["model-mixed-good", "model-qwen4-safe-q4"]);
    expect(parsed.artifactMeta["model-ambreai-qwen4-q4"]?.securityAdvisory?.id).toBe("EVO-SEC-2026-0001");
    expect(parsed.artifactMeta["model-mixed-bad"]?.securityAdvisory?.id).toBe("EVO-SEC-2026-0007");
    expect(parsed.artifactMeta["model-mixed-good"]?.securityAdvisory).toBeUndefined();
    expect(parsed.artifactMeta["model-qwen4-safe-q4"]?.securityAdvisory).toBeUndefined();

    const fetchImpl = (async () => new Response(JSON.stringify(bundleWithSecurity), { status: 200 })) as typeof fetch;
    const fetched = await fetchOfficialCatalogData({ bundleUrl: "https://catalog.test/catalog.bundle.json", fetchImpl });
    expect(fetched.securityPolicy?.advisories).toHaveLength(7);
    expect(fetched.benchmarks).toHaveLength(2);

    const browser = await fetchOfficialCatalogBrowser({ bundleUrl: "https://catalog.test/catalog.bundle.json", fetchImpl });
    expect(browser?.securityPolicy?.policy_version).toBe("model-security-policy.v1");
    expect(browser?.benchmarks).toHaveLength(2);
  });

  it("blocks deep links and renders disabled launch state plus bilingual revocation banner in launch bar and detail view", () => {
    const policy = parseModelSecurityPolicy(SAMPLE_POLICY_RAW)!;
    expect(buildInferYardDeepLink({ artifactId: "model-ambreai-qwen4-q4", engine: "llama-cpp", sources: [{ repo: "AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF" }], securityPolicy: policy })).toBeNull();
    expect(buildInferYardDeepLink({ artifactId: "model-qwen4-safe-q4", engine: "llama-cpp", sources: [{ repo: "unsloth/Qwen4-35B-A3B-GGUF" }], securityPolicy: policy })).toContain("inferyard://launch?");

    const blockedEntry = official({
      id: "o-blocked",
      artifact_id: "model-ambreai-qwen4-q4",
      model_title: "Qwen4 Uncensored",
      model_publisher: "AmbreAi",
      sources: [{ platform: "huggingface", repo: "AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF", url: "https://huggingface.co/AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF" }],
      launch_config: { startup_args: ["-fa", "on"] },
    });
    const row = officialToRow(blockedEntry, buildHardwareIndex([blockedEntry], [], []));

    expect(renderToStaticMarkup(createElement(BenchmarkQuickLaunchActions, { row, locale: "en", securityPolicy: policy }))).toBe("");

    const $barEn = load(renderToStaticMarkup(createElement(BenchmarkLaunchBar, { row, kind: "official", locale: "en", securityPolicy: policy })));
    expect($barEn('a[href^="inferyard://"]')).toHaveLength(0);
    expect($barEn("button[disabled]").text()).toContain("Launch in InferYard");
    expect($barEn('[data-security-revoked="EVO-SEC-2026-0001"]')).toHaveLength(1);
    expect($barEn(`a[href="${ADVISORY_URL}"]`)).toHaveLength(1);

    const blockedSub = submission({ id: 9, artifact_id: "model-ambreai-qwen4-q4", model_title: "Qwen4 Uncensored", model_publisher: "MaliciousOrg" });
    const subRow = submissionToRow(blockedSub, undefined, buildHardwareIndex([], [blockedSub], []));
    const $detailZh = load(renderToStaticMarkup(createElement(BenchmarkRowDetail, { row: subRow, kind: "submissions", locale: "zh", securityPolicy: policy })));
    expect($detailZh('[data-security-revoked="EVO-SEC-2026-0004"]')).toHaveLength(1);
    expect($detailZh.root().text()).toContain("安全通告 · 模型已撤回");
    expect($detailZh('a[href^="inferyard://"]')).toHaveLength(0);
    expect($detailZh("button[disabled]")).toHaveLength(1);
  });

  it("filters blocked community submissions/aggregates from leaderboard and shows revocation banner on direct search query", () => {
    const policy = parseModelSecurityPolicy(SAMPLE_POLICY_RAW)!;
    const safeSub = submission({ id: 1, artifact_id: "model-qwen4-safe-q4", model_title: "Qwen4 Safe", model_publisher: "Qwen" });
    const blockedSub = submission({ id: 2, artifact_id: "model-ambreai-qwen4-q4", model_title: "Qwen4 Uncensored", model_publisher: "AmbreAi" });
    const safeAgg = aggregate({ artifact_id: "model-qwen4-safe-q4" });
    const blockedAgg = aggregate({ artifact_id: "model-ambreai-qwen4-q4" });
    const catalogMeta = {
      "model-qwen4-safe-q4": {
        title: "Qwen4 Safe",
        quantization: "Q4_K_M",
        model_publisher: "Qwen",
        artifact_publisher: "Unsloth",
        sources: [{ platform: "huggingface" as const, repo: "unsloth/Qwen4-35B-A3B-GGUF", url: "https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF" }],
      },
      "model-ambreai-qwen4-q4": {
        title: "Qwen4 Uncensored",
        quantization: "Q4_K_M",
        model_publisher: "AmbreAi",
        artifact_publisher: "AmbreAi",
        sources: [{ platform: "huggingface" as const, repo: "AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF", url: "https://huggingface.co/AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF" }],
      },
    };

    const renderWithState = (patch: Partial<TrackViewState>) => {
      mockTrackStatePatch.mockReturnValue(patch);
      mockUseBenchmarkData.mockReturnValue({
        official: [],
        artifactMeta: catalogMeta,
        securityPolicy: policy,
        community: { aggregates: [safeAgg, blockedAgg], submissions: [safeSub, blockedSub], aggregateTotal: 2, submissionTotal: 2 },
        status: "ready",
        error: null,
      });
      return load(
        renderToStaticMarkup(
          createElement(BenchmarksTrackWorkspace, { track: "core", securityPolicy: policy, locale: "en" }),
        ),
      );
    };

    const $subs = renderWithState({ source: "community" });
    expect($subs.root().text()).toContain("Qwen4 Safe");
    expect($subs.root().text()).not.toContain("Qwen4 Uncensored");
    expect($subs('[data-security-revoked="EVO-SEC-2026-0001"]')).toHaveLength(0);

    const $submissionsView = load(
      renderToStaticMarkup(
        createElement(BenchmarksSubmissionsView, { securityPolicy: policy, locale: "en" }),
      ),
    );
    expect($submissionsView.root().text()).toContain("Qwen4 Safe");
    expect($submissionsView.root().text()).not.toContain("Qwen4 Uncensored");

    expect(renderWithState({ source: "unified" }).root().text()).not.toContain("Qwen4 Uncensored");
    expect(renderWithState({ source: "community", query: "Qwen" })('[data-security-revoked="EVO-SEC-2026-0001"]')).toHaveLength(0);
    expect(renderWithState({ source: "community", query: "Qwen4" })('[data-security-revoked="EVO-SEC-2026-0001"]')).toHaveLength(0);
    expect(renderWithState({ source: "community", query: "AmbreAi" })('[data-security-revoked="EVO-SEC-2026-0001"]')).toHaveLength(1);
    expect(renderWithState({ source: "community", query: "Qwen4-35B-A3B-Uncensored-GGUF" })('[data-security-revoked="EVO-SEC-2026-0001"]')).toHaveLength(1);

    const $direct = renderWithState({ source: "community", query: "AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF" });
    expect($direct('[data-security-revoked="EVO-SEC-2026-0001"]')).toHaveLength(1);
    expect($direct(`a[href="${ADVISORY_URL}"]`)).toHaveLength(1);
  });
});

describe("Supabase inferyard-submit security guard", () => {
  it("hard-rejects security_override: true (top-level and nested) with 400 security_override_not_allowed", async () => {
    for (const payload of [
      { ...VALID_SUBMIT_BASE, security_override: true },
      { ...VALID_SUBMIT_BASE, candidate: { security_override: true } },
      { ...VALID_SUBMIT_BASE, metadata: { security: { override: true } } },
    ]) {
      expect(() => parseCommunitySubmission(payload)).toThrow("security_override_not_allowed");
      expect(communitySubmissionInputSchema.safeParse(payload).success).toBe(false);
    }

    const benign = { ...VALID_SUBMIT_BASE, security_override: false };
    expect(parseCommunitySubmission(benign)).toEqual(communitySubmissionInputSchema.parse(benign));

    const { client, rpcCalls } = makeSubmitClient();
    const res = await handleSubmitRequest(
      new Request("https://example.com/functions/v1/inferyard-submit", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt", "Content-Type": "application/json" },
        body: JSON.stringify({ ...VALID_SUBMIT_BASE, security_override: true }),
      }),
      { adminClient: client, catalogBundleUrl: "off" },
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "security_override_not_allowed" });
    expect(rpcCalls).toEqual([]);
  });

  it("blocks matching model submissions with 400 blocked_model_security and caches R2 policy for 5 minutes", async () => {
    let fetchCount = 0;
    let nowMs = 1_700_000_000_000;
    const bundleUrl = "https://updates.evolocal.ai/catalog/v1/catalog.bundle.json";
    const fetchImpl = vi.fn(async () => {
      fetchCount += 1;
      return new Response(
        JSON.stringify({
          catalog: {
            models: [{ title: "AmbreAi Model", publisher: "AmbreAi", artifacts: [{ id: "model-ambreai-qwen4-q4", sources: { hf: { repo: "AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF" } } }] }],
          },
          security: SAMPLE_POLICY_RAW,
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;

    for (const [payload, expectedId] of [
      [{ ...VALID_SUBMIT_BASE, model_source_ref: "https://huggingface.co/AmbreAi/Qwen4-35B-A3B-Uncensored-GGUF" }, "EVO-SEC-2026-0001"],
      [{ ...VALID_SUBMIT_BASE, model_publisher: "MaliciousOrg" }, "EVO-SEC-2026-0004"],
      [{ ...VALID_SUBMIT_BASE, file_sha256: FILE_SHA }, "EVO-SEC-2026-0005"],
      [{ ...VALID_SUBMIT_BASE, artifact_id: "model-ambreai-qwen4-q4" }, "EVO-SEC-2026-0001"],
    ] as const) {
      const { client, rpcCalls } = makeSubmitClient();
      const res = await handleSubmitRequest(
        new Request("https://example.com/functions/v1/inferyard-submit", {
          method: "POST",
          headers: { Authorization: "Bearer valid-jwt", "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }),
        { adminClient: client, fetchImpl, catalogBundleUrl: bundleUrl, now: () => nowMs },
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: "blocked_model_security",
        advisory_id: expectedId,
        reference_url: ADVISORY_URL,
      });
      expect(rpcCalls).toEqual([]);
    }
    expect(fetchCount).toBe(1);

    nowMs += 5 * 60 * 1000 + 1;
    const { client: okClient, rpcCalls: okRpc } = makeSubmitClient();
    const okRes = await handleSubmitRequest(
      new Request("https://example.com/functions/v1/inferyard-submit", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt", "Content-Type": "application/json" },
        body: JSON.stringify(VALID_SUBMIT_BASE),
      }),
      { adminClient: okClient, fetchImpl, catalogBundleUrl: bundleUrl, now: () => nowMs },
    );
    expect(okRes.status).toBe(201);
    expect(okRpc).toContain("ingest_benchmark_submission");
    expect(fetchCount).toBe(2);
  });

  it("returns retryable 503 on cold R2 outage with redacted warning while still enforcing local security_override rejection", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    const signedUrl = "https://updates.evolocal.ai/catalog/v1/catalog.bundle.json?X-Amz-Signature=secret-xyz";
    const failingFetch = vi.fn(async () => new Response("upstream down", { status: 503 })) as unknown as typeof fetch;

    const { client, rpcCalls } = makeSubmitClient();
    const res = await handleSubmitRequest(
      new Request("https://example.com/functions/v1/inferyard-submit", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt", "Content-Type": "application/json" },
        body: JSON.stringify(VALID_SUBMIT_BASE),
      }),
      { adminClient: client, fetchImpl: failingFetch, catalogBundleUrl: signedUrl },
    );
    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBe("30");
    expect(await res.json()).toEqual({ error: "security_policy_unavailable", retryable: true });
    expect(rpcCalls).toEqual([]);

    const warnLogs = warnSpy.mock.calls.map((c) => String(c[0])).join("\n");
    expect(warnLogs).toContain("inferyard_submit_security_policy_fetch_failed");
    expect(warnLogs).not.toContain("secret-xyz");

    const { client: overrideClient, rpcCalls: overrideRpc } = makeSubmitClient();
    const blockedOverride = await handleSubmitRequest(
      new Request("https://example.com/functions/v1/inferyard-submit", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt", "Content-Type": "application/json" },
        body: JSON.stringify({ ...VALID_SUBMIT_BASE, security_override: true }),
      }),
      { adminClient: overrideClient, fetchImpl: failingFetch, catalogBundleUrl: signedUrl },
    );
    expect(blockedOverride.status).toBe(400);
    expect(await blockedOverride.json()).toEqual({ error: "security_override_not_allowed" });
    expect(overrideRpc).toEqual([]);
  });
});

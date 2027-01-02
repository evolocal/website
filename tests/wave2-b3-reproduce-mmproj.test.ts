import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const launchMockState = vi.hoisted(() => ({
  fallbackOpen: false,
  mounted: false,
}));

vi.mock("@/lib/mounted", () => ({
  useMounted: () => launchMockState.mounted,
}));

vi.mock("@/modules/community/use-inferyard-launch", () => ({
  useInferYardLaunch: () => ({
    fallbackOpen: launchMockState.fallbackOpen,
    triggerLaunch: vi.fn(),
    dismissFallback: vi.fn(),
  }),
}));

import {
  BenchmarkLaunchBar,
  BenchmarkQuickLaunchActions,
} from "@/components/site/benchmarks-launch-bar";
import { INFERYARD_DOWNLOAD_URL } from "@/lib/site";
import {
  buildInferYardBenchmarkDeepLink,
  formatBenchmarkReproduceCommand,
} from "@/modules/community/benchmark-reproduce";
import { buildHardwareIndex, officialToRow } from "@/modules/community/benchmark-rows";
import {
  fetchInferYardReleaseBrowser,
  resetInferYardReleaseCache,
} from "@/modules/community/inferyard-release";
import {
  buildInferYardDeepLink,
  formatLaunchCommand,
  parseLaunchConfig,
  parseStrictLaunchConfig,
} from "@/modules/community/launch-config";
import { parseModelSecurityPolicy } from "@/modules/community/model-security";
import { parseCommunitySubmission } from "../supabase/functions/inferyard-submit/validate";

import { official } from "./benchmark-test-fixtures";

function baseSubmission(overrides: Record<string, unknown> = {}) {
  return {
    schema_version: "community-submission.v1",
    source_manifest_sha256: "a".repeat(64),
    artifact_id: "qwen25-vl-7b-q4-k-m",
    engine: "llama-cpp",
    backend: "metal",
    suite: "zh-vision",
    bundle_version: "1.0.0",
    scorer_version: "phase2.v3",
    reasoning_mode: "off",
    speed_metric: "decode_tps",
    speed_tps: 55.2,
    passed: 18,
    total: 20,
    pass_rate: 0.9,
    peak_mem_bytes: 8_000_000_000,
    hardware_label: "Apple M4 Max · 64GB",
    hardware_class: "apple-m4-max-64gb",
    ...overrides,
  };
}

describe("Wave 2 B3: --mmproj <mmproj> placeholder preservation", () => {
  it("preserves <mmproj> across web, strict, and edge parsers, formats unquoted, and rejects real paths", () => {
    const raw = {
      command: ["llama-server", "-m", "<model>", "--mmproj", "<mmproj>", "--ctx-size", "8192"],
      startup_args: ["--mmproj", "<mmproj>", "-fa", "on"],
      context_size: 8192,
    };
    const expected = {
      command: ["llama-server", "-m", "<model>", "--mmproj", "<mmproj>", "--ctx-size", "8192"],
      startup_args: ["--mmproj", "<mmproj>", "-fa", "on"],
      context_size: 8192,
    };

    expect(parseLaunchConfig(raw)).toEqual(expected);
    expect(parseStrictLaunchConfig(raw)).toEqual(expected);
    expect(parseCommunitySubmission(baseSubmission({ launch_config: raw })).launch_config).toEqual(
      expected,
    );

    const formatted = formatLaunchCommand(expected, { engine: "llama-cpp" });
    expect(formatted).toBe("llama-server -m <model> --mmproj <mmproj> --ctx-size 8192");
    expect(formatted).not.toContain("'<mmproj>'");

    const fromStartupArgs = formatLaunchCommand(
      { startup_args: ["--mmproj", "<mmproj>", "-fa", "on"], context_size: 8192 },
      { engine: "llama-cpp" },
    );
    expect(fromStartupArgs).toBe("llama-server -m <model> --ctx-size 8192 --mmproj <mmproj> -fa on");

    const link = buildInferYardDeepLink({
      artifactId: "qwen25-vl-7b-q4-k-m",
      engine: "llama-cpp",
      launchConfig: expected,
    });
    expect(link).toMatch(/^inferyard:\/\/launch\?/);
    expect(new URL(link!).searchParams.getAll("arg")).toEqual(["--mmproj", "<mmproj>", "-fa", "on"]);

    expect(() =>
      parseStrictLaunchConfig({ startup_args: ["--mmproj", "/Users/dev/mmproj-f16.gguf"] }),
    ).toThrow("invalid_launch_config");
    expect(
      parseLaunchConfig({ startup_args: ["--mmproj", "/Users/dev/mmproj-f16.gguf"] }),
    ).toEqual({ startup_args: ["--mmproj"] });
  });
});

describe("Wave 2 B3: buildInferYardBenchmarkDeepLink and formatBenchmarkReproduceCommand", () => {
  const blockPolicy = parseModelSecurityPolicy({
    schema_version: 1,
    policy_version: "2026.12.1",
    advisories: [
      {
        id: "EVO-SEC-2026-0001",
        status: "active",
        action: "block",
        severity: "critical",
        reason_code: "malicious_weights",
        summary: "Blocked model",
        reference_url: "https://evolocal.ai/security",
        match: { repos: ["evil/model"] },
      },
    ],
  })!;

  it("builds inferyard://benchmark deep links with optional fields and enforces security blocks", () => {
    const link = buildInferYardBenchmarkDeepLink({
      artifactId: "qwen3-32b-q4-k-m",
      modelTitle: "Qwen3 32B",
      engine: "LLAMA-CPP",
      suite: "zh-core",
      reasoningMode: "on",
      contextSize: 16384,
      launchConfig: { memory_override: true },
    });
    expect(link).toMatch(/^inferyard:\/\/benchmark\?/);
    const parsed = new URL(link!);
    expect(parsed.searchParams.get("artifact_id")).toBe("qwen3-32b-q4-k-m");
    expect(parsed.searchParams.get("title")).toBe("Qwen3 32B");
    expect(parsed.searchParams.get("engine")).toBe("llama-cpp");
    expect(parsed.searchParams.get("suite")).toBe("zh-core");
    expect(parsed.searchParams.get("reasoning_mode")).toBe("on");
    expect(parsed.searchParams.get("context_size")).toBe("16384");
    expect(parsed.searchParams.get("memory_override")).toBe("1");

    const minimal = buildInferYardBenchmarkDeepLink({
      artifactId: "minimal-id",
      engine: "unknown",
      contextSize: -1,
    });
    const minUrl = new URL(minimal!);
    expect(minUrl.searchParams.get("artifact_id")).toBe("minimal-id");
    expect(minUrl.searchParams.has("engine")).toBe(false);
    expect(minUrl.searchParams.has("context_size")).toBe(false);
    expect(minUrl.searchParams.has("memory_override")).toBe(false);

    expect(buildInferYardBenchmarkDeepLink({ artifactId: "   " })).toBeNull();
    expect(
      buildInferYardBenchmarkDeepLink({
        artifactId: "evil-model",
        sources: [{ repo: "evil/model", url: "https://huggingface.co/evil/model" }],
        securityPolicy: blockPolicy,
      }),
    ).toBeNull();
  });

  it("formats POSIX-quoted inferyard eval CLI commands with exact variant selectors and rejects unsafe or missing URLs", () => {
    expect(
      formatBenchmarkReproduceCommand({
        sources: [
          {
            platform: "huggingface",
            repo: "unsloth/Qwen4-35B-A3B-GGUF",
            url: "https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF",
            path: "Q8_0/Qwen4-35B-A3B-Q8_0-00001-of-00002.gguf",
          },
        ],
        quantization: "Q8_0",
        suite: "zh-core",
        engine: "llama-cpp",
        contextSize: 8192,
      }),
    ).toBe(
      "inferyard eval https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF --variant Q8_0/Qwen4-35B-A3B-Q8_0-00001-of-00002.gguf --suite zh-core --engine llama-cpp --context 8192",
    );

    const q8Cmd = formatBenchmarkReproduceCommand({
      sources: [
        {
          platform: "huggingface",
          repo: "unsloth/Qwen4-35B-A3B-GGUF",
          url: "https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF",
          path: "Q8_0/Qwen4-35B-A3B-Q8_0-00001-of-00002.gguf",
        },
      ],
      quantization: "Q8_0",
      suite: "zh-core",
      engine: "llama-cpp",
      contextSize: 8192,
    });
    const iq4Cmd = formatBenchmarkReproduceCommand({
      sources: [
        {
          platform: "huggingface",
          repo: "unsloth/Qwen4-35B-A3B-GGUF",
          url: "https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF",
          path: "UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf",
        },
      ],
      quantization: "UD-IQ4_XS",
      suite: "zh-core",
      engine: "llama-cpp",
      contextSize: 8192,
    });
    expect(q8Cmd).not.toBe(iq4Cmd);

    expect(
      formatBenchmarkReproduceCommand({
        sources: [
          {
            platform: "huggingface",
            repo: "Qwen/Qwen3-32B-GGUF",
            url: "https://huggingface.co/Qwen/Qwen3-32B-GGUF",
          },
        ],
        quantization: "Q4_K_M",
        suite: "zh-core",
        engine: "llama-cpp",
        contextSize: 8192,
      }),
    ).toBe(
      "inferyard eval https://huggingface.co/Qwen/Qwen3-32B-GGUF --variant Q4_K_M --suite zh-core --engine llama-cpp --context 8192",
    );

    expect(
      formatBenchmarkReproduceCommand({
        sources: [
          {
            platform: "huggingface",
            repo: "mlx-community/gemma-4-31b-it-4bit",
            url: "https://huggingface.co/mlx-community/gemma-4-31b-it-4bit",
          },
        ],
        quantization: "4-bit",
        suite: "zh-core",
        engine: "mlx-lm",
        contextSize: 8192,
      }),
    ).toBe(
      "inferyard eval https://huggingface.co/mlx-community/gemma-4-31b-it-4bit --suite zh-core --engine mlx-lm --context 8192",
    );

    expect(
      formatBenchmarkReproduceCommand({
        sourceUrl:
          "https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/blob/main/Q8_0/Qwen4-35B-A3B-Q8_0-00001-of-00002.gguf",
        quantization: "Q8_0",
        suite: "zh-core",
        engine: "llama-cpp",
      }),
    ).toBe(
      "inferyard eval https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/blob/main/Q8_0/Qwen4-35B-A3B-Q8_0-00001-of-00002.gguf --suite zh-core --engine llama-cpp",
    );

    expect(
      formatBenchmarkReproduceCommand({
        sourceUrl: "https://example.com/model?rev=a&b=1",
        suite: "zh-vision",
        engine: "unknown",
        contextSize: null,
      }),
    ).toBe("inferyard eval 'https://example.com/model?rev=a&b=1' --suite zh-vision");

    expect(
      formatBenchmarkReproduceCommand({
        sourceUrl: "http://insecure.example.com/model",
        suite: "zh-core",
      }),
    ).toBeNull();
    expect(
      formatBenchmarkReproduceCommand({
        sourceUrl: "https://user:pass@example.com/model",
        suite: "zh-core",
      }),
    ).toBeNull();
    expect(
      formatBenchmarkReproduceCommand({
        sources: [],
        suite: "zh-core",
      }),
    ).toBeNull();
    expect(
      formatBenchmarkReproduceCommand({
        sourceUrl: "https://huggingface.co/Qwen/Qwen3-32B-GGUF",
        suite: "",
      }),
    ).toBeNull();
    expect(
      formatBenchmarkReproduceCommand({
        artifactId: "evil-model",
        sources: [{ repo: "evil/model", url: "https://huggingface.co/evil/model" }],
        suite: "zh-core",
        securityPolicy: blockPolicy,
      }),
    ).toBeNull();
  });
});

describe("Wave 2 B3: BenchmarkLaunchBar reproduce actions, <mmproj> hint, and InferYardDownloadLink fallback", () => {
  beforeEach(() => {
    launchMockState.fallbackOpen = false;
    launchMockState.mounted = false;
    resetInferYardReleaseCache();
  });

  it("renders Reproduce deep link, CLI eval snippet, and <mmproj> placeholder hint in EN and ZH", () => {
    const entry = official({
      id: "o-vision-1",
      artifact_id: "qwen25-vl-7b-q4",
      model_title: "Qwen2.5-VL-7B",
      engine: "llama-cpp",
      suite: "zh-vision",
      reasoning_mode: "off",
      context_size: 8192,
      sources: [
        {
          platform: "huggingface",
          repo: "Qwen/Qwen2.5-VL-7B-GGUF",
          url: "https://huggingface.co/Qwen/Qwen2.5-VL-7B-GGUF",
        },
      ],
      launch_config: {
        startup_args: ["--mmproj", "<mmproj>", "-fa", "on"],
        context_size: 8192,
      },
    });
    const row = officialToRow(entry, buildHardwareIndex([entry], [], []));

    const $en = load(
      renderToStaticMarkup(createElement(BenchmarkLaunchBar, { row, kind: "official", locale: "en" })),
    );
    const benchLinkEn = $en('a[href^="inferyard://benchmark?"]');
    expect(benchLinkEn).toHaveLength(1);
    expect(benchLinkEn.text()).toContain("Reproduce");
    const benchUrl = new URL(benchLinkEn.attr("href")!);
    expect(benchUrl.searchParams.get("artifact_id")).toBe("qwen25-vl-7b-q4");
    expect(benchUrl.searchParams.get("suite")).toBe("zh-vision");
    expect($en("pre code").text()).toBe(
      "llama-server -m <model> --ctx-size 8192 --mmproj <mmproj> -fa on",
    );
    expect($en('[data-reproduce-command="true"]').text()).toBe(
      "inferyard eval https://huggingface.co/Qwen/Qwen2.5-VL-7B-GGUF --variant Q4_K_M --suite zh-vision --engine llama-cpp --context 8192",
    );
    expect($en.root().text()).toContain("<mmproj>");

    const $zh = load(
      renderToStaticMarkup(createElement(BenchmarkLaunchBar, { row, kind: "official", locale: "zh" })),
    );
    expect($zh('a[href^="inferyard://benchmark?"]').text()).toContain("复现此测评");
    expect($zh('[data-reproduce-command="true"]').text()).toContain("inferyard eval");
    expect($zh.root().text()).toContain("多模态投影器");
  });

  it("omits reproduce actions and CLI command for security-blocked models", () => {
    const policy = parseModelSecurityPolicy({
      schema_version: 1,
      policy_version: "2026.12.1",
      advisories: [
        {
          id: "EVO-SEC-2026-0009",
          status: "active",
          action: "block",
          severity: "critical",
          reason_code: "malicious_weights",
          summary: "Revoked",
          reference_url: "https://evolocal.ai/security",
          match: { repos: ["evil/model"] },
        },
      ],
    })!;
    const entry = official({
      id: "o-revoked",
      artifact_id: "evil-model",
      sources: [{ platform: "huggingface", repo: "evil/model", url: "https://huggingface.co/evil/model" }],
      launch_config: { startup_args: ["-fa", "on"] },
    });
    const row = officialToRow(entry, buildHardwareIndex([entry], [], []));

    const $ = load(
      renderToStaticMarkup(
        createElement(BenchmarkLaunchBar, { row, kind: "official", locale: "en", securityPolicy: policy }),
      ),
    );
    expect($('a[href^="inferyard://"]')).toHaveLength(0);
    expect($('[data-reproduce-command="true"]')).toHaveLength(0);
    expect($("button[disabled]")).toHaveLength(1);
  });

  it("uses InferYardDownloadLink in the launch fallback banner and resolves direct platform asset when mounted", async () => {
    const entry = official({
      id: "o-fb",
      artifact_id: "qwen3-8b",
      launch_config: { startup_args: ["-fa", "on"] },
    });
    const row = officialToRow(entry, buildHardwareIndex([entry], [], []));
    launchMockState.fallbackOpen = true;

    launchMockState.mounted = false;
    const $ssr = load(
      renderToStaticMarkup(createElement(BenchmarkLaunchBar, { row, kind: "official", locale: "en" })),
    );
    expect($ssr(`div[role="status"] a[href="${INFERYARD_DOWNLOAD_URL}"]`)).toHaveLength(1);

    const macDmgUrl =
      "https://updates.evolocal.ai/releases/v0.11.0/inferyard-studio-v0.11.0-darwin-arm64.dmg";
    await fetchInferYardReleaseBrowser({
      fetchImpl: vi.fn(async () =>
        new Response(
          JSON.stringify({
            tag_name: "v0.11.0",
            html_url: "https://github.com/evolocal/inferyard/releases/tag/v0.11.0",
            assets: [
              {
                name: "inferyard-studio-v0.11.0-darwin-arm64.dmg",
                browser_download_url: macDmgUrl,
                size: 100,
              },
            ],
          }),
          { status: 200 },
        ),
      ) as unknown as typeof fetch,
    });

    vi.stubGlobal("navigator", {
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      platform: "MacIntel",
    });
    launchMockState.mounted = true;

    const $mounted = load(
      renderToStaticMarkup(createElement(BenchmarkLaunchBar, { row, kind: "official", locale: "en" })),
    );
    expect($mounted(`div[role="status"] a[href="${macDmgUrl}"]`)).toHaveLength(1);

    const $quickMounted = load(
      renderToStaticMarkup(createElement(BenchmarkQuickLaunchActions, { row, locale: "en" })),
    );
    expect($quickMounted(`span[role="status"] a[href="${macDmgUrl}"]`)).toHaveLength(1);
    vi.unstubAllGlobals();
  });
});

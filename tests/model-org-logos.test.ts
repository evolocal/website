import { existsSync } from "node:fs";
import path from "node:path";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ModelIdentity } from "@/components/site/benchmarks-model-cells";
import { BenchmarkRowDetail } from "@/components/site/benchmarks-row-detail";
import {
  buildHardwareIndex,
  officialToRow,
} from "@/modules/community/benchmark-rows";
import {
  formatOrgMonogram,
  resolveBaseModelLogo,
  resolveModelPublishingIdentity,
  resolveOrgLogo,
} from "@/modules/community/model-org-logos";
import orgAvatarsManifest from "@/modules/community/org-avatars-manifest.json";
import {
  matchesArtifactSearch,
  parseOfficialCatalogBundle,
  parseOfficialCatalogMeta,
  type OfficialBenchmarkEntry,
} from "@/modules/community/official-catalog";

describe("model publishing org logos and derived-from resolution", () => {
  it("uses third-party quantization org as logo and original model as derived base", () => {
    const id = resolveModelPublishingIdentity({
      title: "Qwen4-35B-A3B",
      modelPublisher: "Qwen",
      artifactPublisher: "Unsloth",
      sources: [
        {
          platform: "huggingface",
          repo: "unsloth/Qwen4-35B-A3B-GGUF",
          url: "https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF",
        },
      ],
    });
    expect(id.org).toBe("Unsloth");
    expect(id.derived).toEqual({ modelName: "Qwen4-35B-A3B", publisher: "Qwen" });
    expect(resolveOrgLogo(id.org)?.src).toBe("/images/orgs/unsloth-color.svg");
    expect(resolveBaseModelLogo(id.derived!)?.src).toBe("/images/orgs/qwen-color.svg");
  });

  it("omits derived origin for first-party official releases", () => {
    const id = resolveModelPublishingIdentity({
      title: "Qwen3-8B",
      modelPublisher: "Qwen",
      artifactPublisher: "Qwen",
    });
    expect(id.org).toBe("Qwen");
    expect(id.derived).toBeNull();
    expect(resolveOrgLogo(id.org)?.src).toBe("/images/orgs/qwen-color.svg");
  });

  it("shows derivative publisher monogram instead of base model logo", () => {
    const id = resolveModelPublishingIdentity({
      title: "GLM-5.3-Flash-152E",
      modelPublisher: "lapadatbogdan",
      artifactPublisher: "lapadatbogdan",
      baseModel: "GLM-5.3-Flash",
    });
    expect(id.org).toBe("lapadatbogdan");
    expect(id.derived).toEqual({ modelName: "GLM-5.3-Flash", publisher: "" });
    expect(resolveOrgLogo(id.org)).toBeNull();
    expect(formatOrgMonogram(id.org)).toBe("LA");
    expect(resolveBaseModelLogo(id.derived!)?.src).toBe("/images/orgs/zai.svg");
  });

  it("shows synced static org avatars for derivative publishers while preserving base icon", () => {
    const id = resolveModelPublishingIdentity({
      title: "Qwen4-27B-A3B-Heretic-REAP",
      modelPublisher: "Yanauto",
      artifactPublisher: "Yanauto",
      baseModel: "Qwen4-35B-A3B",
    });
    expect(id.org).toBe("Yanauto");
    expect(id.derived).toEqual({ modelName: "Qwen4-35B-A3B", publisher: "" });
    expect(resolveOrgLogo(id.org)).toEqual({
      src: "/images/orgs/avatars/yanauto.png",
      monochrome: false,
      avatar: true,
    });
    expect(resolveBaseModelLogo(id.derived!)?.src).toBe("/images/orgs/qwen-color.svg");
  });

  it("keeps Google org logo distinct from Gemma model icon", () => {
    const googleLogo = resolveOrgLogo("Google");
    const gemmaBase = resolveBaseModelLogo({ modelName: "Gemma-4-31B", publisher: "Google" });
    expect(googleLogo?.src).toBe("/images/orgs/google-color.svg");
    expect(gemmaBase?.src).toBe("/images/orgs/gemma-color.svg");
    expect(resolveOrgLogo("Gemma-4-31B")).toBeNull();
    expect(resolveBaseModelLogo({ modelName: "Inkling-2-Mini", publisher: "" })).toBeNull();
    expect(
      resolveBaseModelLogo({ modelName: "Inkling-2-Mini", publisher: "Thinking Machines Lab" })?.src,
    ).toBe("/images/orgs/avatars/thinking-machines-lab.png");
  });

  it("resolves community derivative org from artifact publisher and keeps explicit base model", () => {
    const id = resolveModelPublishingIdentity({
      title: "Qwen4-35B-A3B-Uncensored",
      modelPublisher: "Community",
      artifactPublisher: "AtomicChat",
      baseModel: "Qwen4-35B-A3B",
    });
    expect(id.org).toBe("AtomicChat");
    expect(formatOrgMonogram(id.org)).toBe("AC");
    expect(id.derived?.modelName).toBe("Qwen4-35B-A3B");
  });

  it("does not substring-match community handles against official org logos", () => {
    expect(resolveOrgLogo("LiquidYurii")).toBeNull();
    expect(formatOrgMonogram("LiquidYurii")).toBe("LY");
    expect(resolveOrgLogo("qwen-fan")).toBeNull();
    expect(resolveOrgLogo("unsloth-mirror")).toBeNull();
    expect(resolveOrgLogo("LiquidAI")?.src).toBe("/images/orgs/liquid.svg");
    expect(resolveBaseModelLogo({ modelName: "LFM2.5-350M", publisher: "" })?.src).toBe(
      "/images/orgs/liquid.svg",
    );
  });

  it("normalizes lowercase unsloth publisher or repo owner to Unsloth", () => {
    const id = resolveModelPublishingIdentity({
      title: "Inkling-2-Mini",
      modelPublisher: "Thinking Machines Lab",
      artifactPublisher: "unsloth",
      sources: [{ platform: "huggingface", repo: "unsloth/Inkling-2-Mini-GGUF", url: "https://huggingface.co/unsloth/Inkling-2-Mini-GGUF" }],
    });
    expect(id.org).toBe("Unsloth");
    expect(id.derived).toEqual({ modelName: "Inkling-2-Mini", publisher: "Thinking Machines Lab" });
  });

  it("generates crisp monograms for multi-word and CamelCase orgs", () => {
    expect(formatOrgMonogram("PrismML")).toBe("PM");
    expect(formatOrgMonogram("Thinking Machines Lab")).toBe("TM");
    expect(formatOrgMonogram("ISTA-DASLab")).toBe("ID");
    expect(formatOrgMonogram("banyohavlusu23")).toBe("BA");
  });

  it("ensures all known org and base-model SVGs exist in public/images/orgs", () => {
    const orgs = [
      "Unsloth",
      "Google",
      "Qwen",
      "Meta",
      "OpenAI",
      "Zhipu",
      "LiquidAI",
      "HuggingFaceTB",
      "PolyStrata",
      "mlx-community",
      "ggml-org",
      "lmstudio-community",
      "DeepSeek",
      "NVIDIA",
      "Microsoft",
      "Mistral",
      "Anthropic",
      "xAI",
    ];
    for (const org of orgs) {
      const asset = resolveOrgLogo(org);
      expect(asset, `missing logo mapping for ${org}`).not.toBeNull();
      const abs = path.join(process.cwd(), "public", asset!.src.replace(/^\//, ""));
      expect(existsSync(abs), `missing SVG file ${abs}`).toBe(true);
    }
    const gemmaAbs = path.join(process.cwd(), "public/images/orgs/gemma-color.svg");
    expect(existsSync(gemmaAbs)).toBe(true);
    for (const [alias, file] of Object.entries(orgAvatarsManifest.aliases)) {
      const asset = resolveOrgLogo(alias);
      expect(asset?.avatar, `expected avatar flag for ${alias}`).toBe(true);
      expect(asset?.src).toBe(`/images/orgs/avatars/${file}`);
      const abs = path.join(process.cwd(), "public/images/orgs/avatars", file);
      expect(existsSync(abs), `missing avatar file ${abs}`).toBe(true);
    }
  });

  it("parses and searches base_model from official catalog bundles", () => {
    const bundle = {
      catalog: {
        models: [
          {
            id: "bonsai-2.5-27b",
            title: "Ternary-Bonsai-2.5-27B",
            publisher: "PrismML",
            base_model: "Qwen3.8-27B",
            artifacts: [
              {
                id: "model-bonsai-2.5-27b-ptq1",
                quantization: "PTQ1_0",
                publisher: "PrismML",
                sources: { hf: { repo: "prism-ml/Ternary-Bonsai-2.5-27B-GGUF" } },
              },
            ],
          },
        ],
      },
      evidence: {
        "model-bonsai-2.5-27b-ptq1": [
          {
            engine: "llama-cpp",
            backends: ["metal"],
            suite: "zh-core",
            passed: 79,
            total: 120,
            speed_tps: 27.6,
            hardware_label: "Apple M5 Pro 64GB",
          },
        ],
      },
    };
    const meta = parseOfficialCatalogMeta(bundle);
    expect(meta["model-bonsai-2.5-27b-ptq1"]?.base_model).toBe("Qwen3.8-27B");
    expect(matchesArtifactSearch("qwen3.8-27b", "model-bonsai-2.5-27b-ptq1", meta["model-bonsai-2.5-27b-ptq1"])).toBe(true);
    const rows = parseOfficialCatalogBundle(bundle);
    expect(rows[0]?.base_model).toBe("Qwen3.8-27B");
  });

  it("renders publishing org logo and derived-from origin in ModelIdentity and BenchmarkRowDetail", () => {
    const html = renderToStaticMarkup(
      createElement(ModelIdentity, {
        artifactId: "model-qwen4-27b-a3b-heretic-reap-iq4xs",
        title: "Qwen4-27B-A3B-Heretic-REAP",
        quantization: "IQ4_XS",
        modelPublisher: "Yanauto",
        artifactPublisher: "Yanauto",
        baseModel: "Qwen4-35B-A3B",
        locale: "zh",
      }),
    );
    const $ = load(html);
    expect($(".model-org-logo").attr("data-avatar")).toBe("true");
    expect($(".model-org-logo img").attr("src")).toBe("/images/orgs/avatars/yanauto.png");
    expect(html).toContain("基于 Qwen4-35B-A3B");
    expect($("img.model-base-icon").attr("src")).toBe("/images/orgs/qwen-color.svg");

    const monogramHtml = renderToStaticMarkup(
      createElement(ModelIdentity, {
        artifactId: "model-glm-53-flash-152e",
        title: "GLM-5.3-Flash-152E",
        quantization: "IQ2_XXS",
        modelPublisher: "lapadatbogdan",
        artifactPublisher: "lapadatbogdan",
        baseModel: "GLM-5.3-Flash",
        locale: "zh",
      }),
    );
    expect(load(monogramHtml)(".model-org-logo__monogram").text()).toBe("LA");

    const officialEntry: OfficialBenchmarkEntry = {
      id: "o-unsloth-1",
      artifact_id: "model-muse-glimmer-1.5-30b-ud-q4kxl",
      model_title: "Muse-Glimmer-1.5-30B",
      quantization: "UD-Q4_K_XL",
      model_publisher: "Meta",
      artifact_publisher: "Unsloth",
      sources: [],
      hardware_label: "Apple M4 Max 64GB",
      engine: "splash",
      backend: "metal",
      suite: "zh-core",
      bundle_version: "3.1.0",
      scorer_version: "phase2.v3",
      reasoning_mode: "on",
      speed_metric: "decode_tps",
      speed_tps: 100.3,
      passed: 120,
      total: 120,
      pass_rate: 1,
      peak_mem_bytes: null,
      peak_gpu_mem_bytes: null,
      decode_tps: 100.3,
      output_tps: null,
      latency_p50_ms: null,
      latency_p95_ms: null,
      context_size: 8192,
      measured_at: "2026-12-20",
    };
    const hw = buildHardwareIndex([officialEntry], [], []);
    const row = officialToRow(officialEntry, hw);
    const detailHtml = renderToStaticMarkup(
      createElement(BenchmarkRowDetail, { row, kind: "official", locale: "en" }),
    );
    expect(detailHtml).toContain("Publisher");
    expect(detailHtml).toContain("Unsloth");
    expect(detailHtml).toContain("/images/orgs/unsloth-color.svg");
    expect(detailHtml).toContain("Derived From");
    expect(detailHtml).toContain("Muse-Glimmer-1.5-30B");
    expect(detailHtml).toContain("/images/orgs/meta-color.svg");
  });
});

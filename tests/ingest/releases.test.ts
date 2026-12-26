import { describe, expect, it } from "vitest";

import { isEmptyPatchRelease, isStableRelease } from "@/modules/ingest/adapters/rss";

describe("isStableRelease", () => {
  it("候选版本、每夜构建、开发构建和合并提交都不算发布", () => {
    for (const title of [
      "v0.40.18-rc0: inkling2: faster Metal decode",
      "0.34.1rc0: [Perf] Add skinny GEMM plans",
      "v1.0.0-beta.2",
      "v3.1.0-alpha",
      "v2.0.0-nightly",
      "b5907",
      "dev-master: fix(openresponses): honour tool_choice",
    ]) {
      expect(isStableRelease(title), title).toBe(false);
    }
  });

  it("标题去掉后缀但 release tag URL 带预发布标记时同样拦截", () => {
    expect(isStableRelease("Ollama v0.40.22", "https://github.com/ollama/ollama/releases/tag/v0.40.22-rc0")).toBe(
      false,
    );
    expect(isStableRelease("Ollama v0.40.21", "https://github.com/ollama/ollama/releases/tag/v0.40.21")).toBe(true);
  });
});

describe("isEmptyPatchRelease", () => {
  it("仅过滤正文为空或仅重复版本号的 patch 版本，保留大版本和有实质更新说明的补丁", () => {
    expect(
      isEmptyPatchRelease("ComfyUI v0.47.3", "ComfyUI v0.47.3", "https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.47.3"),
    ).toBe(true);
    expect(
      isEmptyPatchRelease("ComfyUI v0.47.2", "   ", "https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.47.2"),
    ).toBe(true);
    expect(
      isEmptyPatchRelease("ComfyUI v0.47.0", "ComfyUI v0.47.0", "https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.47.0"),
    ).toBe(false);
    expect(
      isEmptyPatchRelease("SGLang v1.0.0", "Bump v1.0", "https://github.com/sgl-project/sglang/releases/tag/v1.0.0"),
    ).toBe(false);
    expect(
      isEmptyPatchRelease(
        "koboldcpp-1.126.1",
        "Added support for Qwen4-35B-A3B and Ergo.",
        "https://github.com/LostRuins/koboldcpp/releases/tag/v1.126.1",
      ),
    ).toBe(false);
    expect(
      isEmptyPatchRelease(
        "v1.2.3",
        "<script> tag XSS vulnerability patched in Ollama local web UI; upgrades llama.cpp to b5200.",
        "https://github.com/org/repo/releases/tag/v1.2.3",
      ),
    ).toBe(false);
    expect(
      isEmptyPatchRelease(
        "v1.2.4",
        "<https://github.com/org/repo/compare/v1.2.3...v1.2.4>",
        "https://github.com/org/repo/releases/tag/v1.2.4",
      ),
    ).toBe(false);
  });
});

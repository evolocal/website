import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  EngineInline,
  EngineLogo,
  type EngineInlineTone,
} from "@/components/site/benchmarks-engine-logo";
import {
  ENGINE_LOGO_ASSETS,
  resolveEngineLogo,
} from "@/modules/community/engine-logos";

const PUBLIC_DIR = path.join(process.cwd(), "public");

describe("engine logo resolution", () => {
  it("resolves all supported engine aliases case-insensitively with trimmed input", () => {
    const cases: ReadonlyArray<readonly [string, string, boolean, boolean?, string?, boolean?]> = [
      ["polystrata", "/images/orgs/polystrata-color.svg", false],
      ["  PolyStrata  ", "/images/orgs/polystrata-color.svg", false],
      ["strata-poly", "/images/orgs/polystrata-color.svg", false],
      ["Strata-Poly", "/images/orgs/polystrata-color.svg", false],
      ["strata", "/images/engines/strata-light.svg", false, undefined, "/images/engines/strata-dark.svg"],
      ["Strata", "/images/engines/strata-light.svg", false, undefined, "/images/engines/strata-dark.svg"],
      ["vllm", "/images/engines/vllm-color.svg", false],
      ["vLLM", "/images/engines/vllm-color.svg", false],
      ["splash", "/images/engines/splash.svg", false],
      ["Splash", "/images/engines/splash.svg", false],
      ["ollama", "/images/orgs/ollama.svg", true],
      ["Ollama", "/images/orgs/ollama.svg", true],
      ["omlx", "/images/engines/omlx.svg", true],
      ["oMLX", "/images/engines/omlx.svg", true],
      ["mlx", "/images/engines/mlx.svg", true, undefined, undefined, true],
      ["mlx-lm", "/images/engines/mlx.svg", true, undefined, undefined, true],
      ["MLX_VLM", "/images/engines/mlx.svg", true, undefined, undefined, true],
      ["llamafile", "/images/tools/llamafile.png", false],
      ["Llamafile", "/images/tools/llamafile.png", false],
      ["llama", "/images/orgs/llamacpp.svg", true],
      ["llama.cpp", "/images/orgs/llamacpp.svg", true],
      ["llama-cpp", "/images/orgs/llamacpp.svg", true],
      ["llama-server", "/images/orgs/llamacpp.svg", true],
      ["lmstudio", "/images/orgs/lmstudio.svg", true],
      ["lm-studio", "/images/orgs/lmstudio.svg", true],
      ["LM Studio", "/images/orgs/lmstudio.svg", true],
      ["sglang", "/images/tools/sglang.png", false],
      ["SGLang", "/images/tools/sglang.png", false],
      ["koboldcpp", "/images/tools/koboldcpp.png", false],
      ["kobold", "/images/tools/koboldcpp.png", false],
      ["localai", "/images/tools/localai.svg", false],
      ["local-ai", "/images/tools/localai.svg", false],
      ["mlc-llm", "/images/tools/mlc-llm.svg", false, true],
      ["mlc_llm", "/images/tools/mlc-llm.svg", false, true],
      ["mlc", "/images/tools/mlc-llm.svg", false, true],
      ["mlc/metal", "/images/tools/mlc-llm.svg", false, true],
      ["onnx-runtime", "/images/tools/onnx-runtime.svg", false],
      ["onnxruntime", "/images/tools/onnx-runtime.svg", false],
      ["onnx", "/images/tools/onnx-runtime.svg", false],
      ["onnx-genai", "/images/tools/onnx-runtime.svg", false],
      ["exo", "/images/tools/exo.png", false],
      ["exo-0.2", "/images/tools/exo.png", false],
    ];

    for (const [input, expectedSrc, expectedMono, expectedDeepColor, expectedDarkSrc, expectedWide] of cases) {
      const asset = resolveEngineLogo(input);
      expect(asset, `expected logo for ${input}`).not.toBeNull();
      expect(asset?.src).toBe(expectedSrc);
      expect(asset?.monochrome).toBe(expectedMono);
      expect(asset?.deepColor).toBe(expectedDeepColor);
      expect(asset?.darkSrc).toBe(expectedDarkSrc);
      expect(asset?.wide).toBe(expectedWide);
    }
  });

  it("enforces rule precedence and token boundaries", () => {
    expect(resolveEngineLogo("strata-poly")?.src).toBe("/images/orgs/polystrata-color.svg");
    expect(resolveEngineLogo("polystrata")?.src).toBe("/images/orgs/polystrata-color.svg");
    expect(resolveEngineLogo("strata")?.src).toBe("/images/engines/strata-light.svg");
    expect(resolveEngineLogo("strata")?.darkSrc).toBe("/images/engines/strata-dark.svg");

    expect(resolveEngineLogo("omlx")?.src).toBe("/images/engines/omlx.svg");
    expect(resolveEngineLogo("mlx-lm")?.src).toBe("/images/engines/mlx.svg");
    expect(resolveEngineLogo("mlx-lm")?.wide).toBe(true);
    expect(resolveEngineLogo("vllm-mlx")?.src).toBe("/images/engines/vllm-color.svg");

    expect(resolveEngineLogo("ollama")?.src).toBe("/images/orgs/ollama.svg");
    expect(resolveEngineLogo("llamafile")?.src).toBe("/images/tools/llamafile.png");
    expect(resolveEngineLogo("llama-cpp")?.src).toBe("/images/orgs/llamacpp.svg");

    expect(resolveEngineLogo("exotic")).toBeNull();
    expect(resolveEngineLogo("hexagon")).toBeNull();
    expect(resolveEngineLogo("xmlc")).toBeNull();
    expect(resolveEngineLogo("fonnx")).toBeNull();
  });

  it("returns null for unknown, empty, nullish, and prototype property names", () => {
    const negatives: ReadonlyArray<string | null | undefined> = [
      null,
      undefined,
      "",
      "   ",
      "ninfer",
      "unknown-engine",
      "toString",
      "constructor",
      "valueOf",
      "hasOwnProperty",
      "__proto__",
    ];

    for (const input of negatives) {
      expect(resolveEngineLogo(input), `expected null for ${String(input)}`).toBeNull();
    }
  });
});

describe("engine logo asset hygiene", () => {
  it("verifies every referenced asset exists, is non-empty, and all SVGs are safe and well-formed", () => {
    expect(ENGINE_LOGO_ASSETS.length).toBe(16);

    const seenKeys = new Set<string>();
    const paths: string[] = [];
    for (const asset of ENGINE_LOGO_ASSETS) {
      const key = `${asset.src}|${asset.darkSrc ?? ""}`;
      expect(seenKeys.has(key), `duplicate asset entry ${key}`).toBe(false);
      seenKeys.add(key);
      paths.push(asset.src);
      if (asset.darkSrc) paths.push(asset.darkSrc);
    }

    for (const rel of paths) {
      const abs = path.join(PUBLIC_DIR, rel.replace(/^\//, ""));
      expect(existsSync(abs), `missing asset ${abs}`).toBe(true);
      expect(statSync(abs).size, `empty asset ${abs}`).toBeGreaterThan(0);

      if (rel.endsWith(".svg")) {
        const svg = readFileSync(abs, "utf8");
        expect(svg, `${rel} missing <svg`).toMatch(/<svg\b/i);
        expect(svg, `${rel} missing viewBox`).toMatch(/\bviewBox\s*=/i);
        expect(svg, `${rel} contains <script`).not.toMatch(/<script\b/i);
        expect(svg, `${rel} contains external <image`).not.toMatch(/<image\b/i);
      }
    }
  });
});

describe("EngineLogo and EngineInline SSR rendering", () => {
  it("renders color, monochrome, deep-color, dual-theme, and fallback states accurately", () => {
    const $color = load(
      renderToStaticMarkup(createElement(EngineLogo, { engine: "vLLM", size: "sm" })),
    );
    const colorRoot = $color("span.engine-logo");
    expect(colorRoot).toHaveLength(1);
    expect(colorRoot.attr("data-engine-logo")).toBe("vllm");
    expect(colorRoot.attr("data-mono")).toBe("false");
    expect(colorRoot.attr("data-deep-color")).toBe("false");
    expect(colorRoot.attr("data-wide")).toBeUndefined();
    expect(colorRoot.attr("aria-hidden")).toBe("true");
    expect(colorRoot.attr("class")).toContain("h-4");
    expect(colorRoot.attr("class")).toContain("w-4");
    expect(colorRoot.find("img.engine-logo__img")).toHaveLength(1);
    expect(colorRoot.find("img").attr("src")).toBe("/images/engines/vllm-color.svg");
    expect(colorRoot.find("img").attr("alt")).toBe("");
    expect(colorRoot.find("img").attr("width")).toBe("16");
    expect(colorRoot.find("img").attr("height")).toBe("16");
    expect(colorRoot.find("img").attr("decoding")).toBe("async");

    const $mono = load(
      renderToStaticMarkup(createElement(EngineLogo, { engine: "oMLX", size: "md" })),
    );
    const monoRoot = $mono("span.engine-logo");
    expect(monoRoot.attr("data-engine-logo")).toBe("omlx");
    expect(monoRoot.attr("data-mono")).toBe("true");
    expect(monoRoot.attr("data-deep-color")).toBe("false");
    expect(monoRoot.attr("class")).toContain("h-5");
    expect(monoRoot.attr("class")).toContain("w-5");
    expect(monoRoot.find("img").attr("width")).toBe("20");
    expect(monoRoot.find("img").attr("height")).toBe("20");

    const $deep = load(
      renderToStaticMarkup(createElement(EngineLogo, { engine: "mlc-llm" })),
    );
    expect($deep("span.engine-logo").attr("data-mono")).toBe("false");
    expect($deep("span.engine-logo").attr("data-deep-color")).toBe("true");

    const $dual = load(
      renderToStaticMarkup(createElement(EngineLogo, { engine: "strata" })),
    );
    const dualRoot = $dual("span.engine-logo");
    expect(dualRoot.attr("data-engine-logo")).toBe("strata");
    expect(dualRoot.attr("data-mono")).toBe("false");
    expect(dualRoot.find("img")).toHaveLength(2);
    expect(dualRoot.find("img.engine-logo__img.engine-logo__img--light").attr("src")).toBe(
      "/images/engines/strata-light.svg",
    );
    expect(dualRoot.find("img.engine-logo__img.engine-logo__img--dark").attr("src")).toBe(
      "/images/engines/strata-dark.svg",
    );
    expect(dualRoot.find("img.engine-logo__img--light").attr("width")).toBe("14");
    expect(dualRoot.find("img.engine-logo__img--dark").attr("height")).toBe("14");

    const $wideXs = load(
      renderToStaticMarkup(createElement(EngineLogo, { engine: "mlx-lm" })),
    );
    const wideXsRoot = $wideXs("span.engine-logo");
    expect(wideXsRoot.attr("data-engine-logo")).toBe("mlx-lm");
    expect(wideXsRoot.attr("data-mono")).toBe("true");
    expect(wideXsRoot.attr("data-wide")).toBe("true");
    expect(wideXsRoot.attr("class")).toContain("h-3.5");
    expect(wideXsRoot.attr("class")).toContain("w-5");
    expect(wideXsRoot.find("img").attr("src")).toBe("/images/engines/mlx.svg");
    expect(wideXsRoot.find("img").attr("width")).toBe("20");
    expect(wideXsRoot.find("img").attr("height")).toBe("14");

    const $wideSm = load(
      renderToStaticMarkup(createElement(EngineLogo, { engine: "mlx-lm", size: "sm" })),
    );
    expect($wideSm("span.engine-logo").attr("class")).toContain("h-4");
    expect($wideSm("span.engine-logo").attr("class")).toContain("w-6");
    expect($wideSm("span.engine-logo img").attr("width")).toBe("24");
    expect($wideSm("span.engine-logo img").attr("height")).toBe("16");

    const $wideMd = load(
      renderToStaticMarkup(createElement(EngineLogo, { engine: "mlx-lm", size: "md" })),
    );
    expect($wideMd("span.engine-logo").attr("class")).toContain("h-5");
    expect($wideMd("span.engine-logo").attr("class")).toContain("w-7");
    expect($wideMd("span.engine-logo img").attr("width")).toBe("28");
    expect($wideMd("span.engine-logo img").attr("height")).toBe("20");

    const $fallback = load(
      renderToStaticMarkup(createElement(EngineLogo, { engine: "ninfer" })),
    );
    const fallbackRoot = $fallback("span.engine-logo");
    expect(fallbackRoot.attr("data-engine-logo")).toBe("ninfer");
    expect(fallbackRoot.attr("data-fallback")).toBe("true");
    expect(fallbackRoot.attr("aria-hidden")).toBe("true");
    expect(fallbackRoot.attr("class")).toContain("text-ink-3");
    expect(fallbackRoot.attr("class")).toContain("h-3.5");
    expect(fallbackRoot.attr("class")).toContain("w-3.5");
    expect(fallbackRoot.find("img")).toHaveLength(0);
    expect(fallbackRoot.find("svg")).toHaveLength(1);
    expect(fallbackRoot.find("svg").attr("class")).toContain("shrink-0");
  });

  it("renders EngineInline with strong, tone, truncate, and empty handling", () => {
    expect(renderToStaticMarkup(createElement(EngineInline, { engine: "   " }))).toBe("");

    const $default = load(
      renderToStaticMarkup(createElement(EngineInline, { engine: "llama-cpp" })),
    );
    const wrapper = $default("span").first();
    expect(wrapper.attr("class")).toContain("inline-flex");
    expect(wrapper.attr("class")).toContain("gap-rel-atomic");
    expect(wrapper.find("span.engine-logo").attr("data-engine-logo")).toBe("llama-cpp");
    expect(wrapper.find("strong")).toHaveLength(0);
    expect(wrapper.children().last().prop("tagName")).toBe("SPAN");
    expect(wrapper.children().last().attr("class")).toContain("text-seal");
    expect(wrapper.children().last().text()).toBe("llama-cpp");

    const $strongTrunc = load(
      renderToStaticMarkup(
        createElement(EngineInline, {
          engine: "splash",
          size: "sm",
          tone: "ink-2",
          strong: true,
          truncate: true,
          className: "font-mono",
        }),
      ),
    );
    const strongWrapper = $strongTrunc("span").first();
    expect(strongWrapper.attr("class")).toContain("font-mono");
    const strongLabel = strongWrapper.find("strong");
    expect(strongLabel).toHaveLength(1);
    expect(strongLabel.text()).toBe("splash");
    expect(strongLabel.attr("class")).toContain("text-ink-2");
    expect(strongLabel.attr("class")).toContain("truncate");
    expect(strongLabel.attr("class")).toContain("min-w-0");

    const toneExpectations: ReadonlyArray<readonly [EngineInlineTone, string | null]> = [
      ["seal", "text-seal"],
      ["ink", "text-ink"],
      ["ink-2", "text-ink-2"],
      ["inherit", null],
    ];
    for (const [tone, expectedClass] of toneExpectations) {
      const $tone = load(
        renderToStaticMarkup(createElement(EngineInline, { engine: "strata", tone })),
      );
      const label = $tone("span").first().children().last();
      if (expectedClass) {
        expect(label.attr("class")).toContain(expectedClass);
      } else {
        expect(label.attr("class")).toBeUndefined();
      }
    }
  });
});

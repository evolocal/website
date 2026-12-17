import { describe, expect, it } from "vitest";

import {
  computeDockTickWidth,
  computeScrollFromThumbPos,
  computeThumbLength,
  computeThumbOffset,
  easeThumbLength,
  extractMatchSnippet,
} from "@/components/ui/scroll-area/scrollbar-math";
import { matchesModelHostSource } from "@/modules/community/catalog-sources";

describe("scrollbar-math", () => {
  describe("computeThumbLength", () => {
    it("caps thumb length at 40% of track for barely-overflowing views", () => {
      expect(computeThumbLength(500, 490, 500)).toBe(200);
      expect(computeThumbLength(800, 795, 800)).toBe(320);
    });

    it("enforces the 32px floor for very long views", () => {
      expect(computeThumbLength(500, 500, 50000)).toBe(32);
      expect(computeThumbLength(900, 600, 120000)).toBe(32);
    });

    it("returns proportional length when between floor and 40% cap", () => {
      expect(computeThumbLength(500, 200, 1000)).toBe(100);
      expect(computeThumbLength(600, 300, 1200)).toBe(150);
    });

    it("clamps cleanly when track is tiny or inputs are non-positive", () => {
      expect(computeThumbLength(0, 100, 200)).toBe(0);
      expect(computeThumbLength(500, 0, 200)).toBe(0);
      expect(computeThumbLength(500, 100, 0)).toBe(0);
      expect(computeThumbLength(20, 100, 200, 32, 0.4)).toBe(8);
      expect(computeThumbLength(20, 100, 100, 32, 1)).toBe(20);
    });
  });

  describe("computeThumbOffset & computeScrollFromThumbPos", () => {
    it("maps scroll bounds to endInset and trackLen - endInset - thumbLen", () => {
      expect(computeThumbOffset(500, 100, 0, 1000, 3)).toBe(3);
      expect(computeThumbOffset(500, 100, 1000, 1000, 3)).toBe(397);
    });

    it("roundtrips accurately between scroll offset and thumb position", () => {
      const trackLen = 640;
      const thumbLen = 96;
      const maxScroll = 2400;
      for (const fraction of [0, 0.17, 0.5, 0.83, 1]) {
        const scroll = fraction * maxScroll;
        const thumbPos = computeThumbOffset(trackLen, thumbLen, scroll, maxScroll, 3);
        const recovered = computeScrollFromThumbPos(thumbPos, trackLen, thumbLen, maxScroll, 3);
        expect(recovered).toBeCloseTo(scroll, 6);
      }
    });

    it("clamps out-of-bounds drag positions into [0, maxScroll]", () => {
      expect(computeScrollFromThumbPos(-50, 500, 100, 1000, 3)).toBe(0);
      expect(computeScrollFromThumbPos(900, 500, 100, 1000, 3)).toBe(1000);
      expect(computeScrollFromThumbPos(50, 500, 100, 0, 3)).toBe(0);
    });
  });

  describe("easeThumbLength", () => {
    it("matches the exact 1 - e^(-14 * dt) exponential smoothing step", () => {
      const dt = 1 / 60;
      const expected = 40 + (120 - 40) * (1 - Math.exp(-14 * dt));
      expect(easeThumbLength(40, 120, dt)).toBeCloseTo(expected, 8);
    });

    it("converges monotonically toward target both growing and shrinking", () => {
      let growing = 32;
      for (let i = 0; i < 40; i += 1) {
        const next = easeThumbLength(growing, 200, 1 / 60);
        expect(next).toBeGreaterThan(growing);
        expect(next).toBeLessThanOrEqual(200);
        growing = next;
      }
      expect(Math.abs(200 - growing)).toBeLessThan(0.1);

      let shrinking = 200;
      for (let i = 0; i < 40; i += 1) {
        const next = easeThumbLength(shrinking, 48, 1 / 60);
        expect(next).toBeLessThan(shrinking);
        expect(next).toBeGreaterThanOrEqual(48);
        shrinking = next;
      }
      expect(Math.abs(48 - shrinking)).toBeLessThan(0.1);
    });

    it("returns current value when dt <= 0", () => {
      expect(easeThumbLength(64, 180, 0)).toBe(64);
      expect(easeThumbLength(64, 180, -0.016)).toBe(64);
    });
  });

  describe("computeDockTickWidth", () => {
    it("peaks at 26px at pointer Y and drops to 6px at 100px distance", () => {
      expect(computeDockTickWidth(200, 200)).toBeCloseTo(26, 6);
      expect(computeDockTickWidth(200, 100)).toBeCloseTo(6, 6);
      expect(computeDockTickWidth(200, 300)).toBeCloseTo(6, 6);
      expect(computeDockTickWidth(200, 450)).toBeCloseTo(6, 6);
    });

    it("follows 6 + 20 * k^1.6 symmetrically around pointer Y", () => {
      const expected = 6 + 20 * Math.pow(0.5, 1.6);
      expect(computeDockTickWidth(200, 150)).toBeCloseTo(expected, 6);
      expect(computeDockTickWidth(200, 250)).toBeCloseTo(expected, 6);
    });
  });

  describe("extractMatchSnippet", () => {
    it("keeps short text intact without ellipses", () => {
      const snippet = extractMatchSnippet("Qwen3 32B on Apple M4 Max", 13, 5);
      expect(snippet).toEqual({
        prefix: "Qwen3 32B on ",
        match: "Apple",
        suffix: " M4 Max",
      });
    });

    it("cuts long text at word boundaries (~30 before, ~44 after) with ellipses", () => {
      const text =
        "Running local benchmark suites across Apple Silicon hardware with llama.cpp Metal backend and verified quantization tables for comparison";
      const idx = text.indexOf("llama.cpp");
      const snippet = extractMatchSnippet(text, idx, "llama.cpp".length);

      expect(snippet.match).toBe("llama.cpp");
      expect(snippet.prefix.startsWith("...")).toBe(true);
      expect(snippet.suffix.endsWith("...")).toBe(true);
      // Should not slice mid-word on either edge
      expect(snippet.prefix).toBe("...Apple Silicon hardware with ");
      expect(snippet.suffix).toBe(" Metal backend and verified quantization...");
    });

    it("omits leading ellipsis when match is near start and omits trailing ellipsis when near end", () => {
      const text =
        "MLX engine benchmark throughput measured across unified memory devices with long context windows enabled";
      const startSnippet = extractMatchSnippet(text, 0, 3);
      expect(startSnippet.prefix).toBe("");
      expect(startSnippet.match).toBe("MLX");
      expect(startSnippet.suffix.endsWith("...")).toBe(true);

      const endIdx = text.indexOf("enabled");
      const endSnippet = extractMatchSnippet(text, endIdx, "enabled".length);
      expect(endSnippet.prefix.startsWith("...")).toBe(true);
      expect(endSnippet.match).toBe("enabled");
      expect(endSnippet.suffix).toBe("");
    });

    it("normalizes newlines and handles long unbroken tokens without crashing", () => {
      const unbroken = `${"a".repeat(50)}TARGET${"b".repeat(60)}`;
      const snippet = extractMatchSnippet(unbroken, 50, 6);
      expect(snippet.match).toBe("TARGET");
      expect(snippet.prefix).toBe(`...${"a".repeat(30)}`);
      expect(snippet.suffix).toBe(`${"b".repeat(44)}...`);

      const multiline = "First line\n\tsecond   line match\nthird line";
      const mIdx = multiline.indexOf("match");
      const multiSnippet = extractMatchSnippet(multiline, mIdx, 5);
      expect(multiSnippet.prefix).toBe("First line second line ");
      expect(multiSnippet.match).toBe("match");
      expect(multiSnippet.suffix).toBe(" third line");
    });
  });

  describe("matchesModelHostSource", () => {
    const dualSources = [
      { platform: "huggingface" as const, repo: "Qwen/Qwen3-32B-GGUF", url: "https://huggingface.co/Qwen/Qwen3-32B-GGUF" },
      { platform: "modelscope" as const, repo: "Qwen/Qwen3-32B-GGUF", url: "https://modelscope.cn/models/Qwen/Qwen3-32B-GGUF" },
    ];

    it("selects modelscope rather than huggingface for ms and 魔搭 queries", () => {
      expect(dualSources.find((s) => matchesModelHostSource("魔搭", s))?.platform).toBe("modelscope");
      expect(dualSources.find((s) => matchesModelHostSource("ms", s))?.platform).toBe("modelscope");
    });

    it("selects huggingface for hf queries", () => {
      expect(dualSources.find((s) => matchesModelHostSource("hf", s))?.platform).toBe("huggingface");
    });
  });
});

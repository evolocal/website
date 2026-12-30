import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  BenchmarkLaunchBar,
  BenchmarkQuickLaunchActions,
} from "@/components/site/benchmarks-launch-bar";
import {
  BenchmarksLaunchHardwareHint,
  buildQuickLaunchTitle,
  computeLaunchHardwareHint,
  formatLaunchMemorySummary,
  recommendMemoryTierGb,
} from "@/components/site/benchmarks-launch-hardware-hint";
import {
  aggregateToRow,
  buildHardwareIndex,
  officialToRow,
  submissionToRow,
} from "@/modules/community/benchmark-rows";
import { parseModelSecurityPolicy } from "@/modules/community/model-security";
import { aggregate, official, submission } from "./benchmark-test-fixtures";

const GIB = 1024 ** 3;
const CJK_RE = /[\u4e00-\u9fff]/;

describe("recommendMemoryTierGb and computeLaunchHardwareHint", () => {
  it("rounds measured peak up to standard memory tiers using 0.75 for unified/ram and 0.90 for discrete VRAM", () => {
    expect(recommendMemoryTierGb(0)).toBeNull();
    expect(recommendMemoryTierGb(-1024)).toBeNull();
    expect(recommendMemoryTierGb(Number.NaN)).toBeNull();
    expect(recommendMemoryTierGb(0.5 * GIB)).toBe(8);
    expect(recommendMemoryTierGb(6 * GIB)).toBe(8);
    expect(recommendMemoryTierGb(6.5 * GIB)).toBe(16);
    expect(recommendMemoryTierGb(12 * GIB)).toBe(16);
    expect(recommendMemoryTierGb(18 * GIB)).toBe(24);
    expect(recommendMemoryTierGb(18.4 * GIB)).toBe(32);
    expect(recommendMemoryTierGb(24 * GIB)).toBe(32);
    expect(recommendMemoryTierGb(36 * GIB)).toBe(48);
    expect(recommendMemoryTierGb(48 * GIB)).toBe(64);
    expect(recommendMemoryTierGb(64 * GIB)).toBe(96);
    expect(recommendMemoryTierGb(96 * GIB)).toBe(128);
    expect(recommendMemoryTierGb(128 * GIB)).toBe(192);
    expect(recommendMemoryTierGb(192 * GIB)).toBe(256);
    expect(recommendMemoryTierGb(256 * GIB)).toBe(512);
    expect(recommendMemoryTierGb(450 * GIB)).toBe(640);
    expect(recommendMemoryTierGb(14.2 * GIB, "vram")).toBe(16);
    expect(recommendMemoryTierGb(14.5 * GIB, "vram")).toBe(24);
    expect(recommendMemoryTierGb(21.6 * GIB, "vram")).toBe(24);
    expect(recommendMemoryTierGb(22 * GIB, "vram")).toBe(32);
    expect(recommendMemoryTierGb(14.2 * GIB, "ram")).toBe(24);
  });

  it("selects primary peak bytes honestly by accelerator type and never fabricates missing measurements", () => {
    const unifiedRow = officialToRow(
      official({
        hardware_label: "Apple M4 Max 64GB",
        peak_mem_bytes: Math.round(18.4 * GIB),
        peak_gpu_mem_bytes: Math.round(16.0 * GIB),
      }),
      buildHardwareIndex([], [], []),
    );
    expect(computeLaunchHardwareHint(unifiedRow)).toMatchObject({
      peakBytes: Math.round(18.4 * GIB),
      recommendedGb: 32,
      memoryKind: "unified",
      hardwareLabel: "Apple M4 Max 64GB",
      unknownHardware: false,
      memoryOverride: false,
    });

    const gpuRow = submissionToRow(
      submission({
        hardware_label: "NVIDIA RTX 4090 24GB",
        hardware_class: "nvidia-rtx-4090-24gb",
        peak_mem_bytes: 5 * GIB,
        peak_gpu_mem_bytes: Math.round(14.2 * GIB),
      }),
      undefined,
      buildHardwareIndex([], [], []),
    );
    expect(computeLaunchHardwareHint(gpuRow)).toMatchObject({
      peakBytes: Math.round(14.2 * GIB),
      recommendedGb: 16,
      memoryKind: "vram",
    });

    const gpuRamFallbackRow = submissionToRow(
      submission({
        hardware_label: "NVIDIA RTX 4090 24GB",
        hardware_class: "nvidia-rtx-4090-24gb",
        peak_mem_bytes: 10 * GIB,
        peak_gpu_mem_bytes: null,
      }),
      undefined,
      buildHardwareIndex([], [], []),
    );
    expect(computeLaunchHardwareHint(gpuRamFallbackRow)).toMatchObject({
      peakBytes: 10 * GIB,
      recommendedGb: 16,
      memoryKind: "ram",
    });

    const cpuRow = submissionToRow(
      submission({
        hardware_label: "AMD EPYC 9654 · 128GB",
        hardware_class: "amd-epyc-9654",
        peak_mem_bytes: 20 * GIB,
        peak_gpu_mem_bytes: null,
      }),
      undefined,
      buildHardwareIndex([], [], []),
    );
    expect(computeLaunchHardwareHint(cpuRow)).toMatchObject({
      peakBytes: 20 * GIB,
      recommendedGb: 32,
      memoryKind: "ram",
    });

    const missingRow = officialToRow(
      official({
        hardware_label: "Apple M4 Max 64GB",
        peak_mem_bytes: null,
        peak_gpu_mem_bytes: null,
      }),
      buildHardwareIndex([], [], []),
    );
    expect(computeLaunchHardwareHint(missingRow)).toMatchObject({
      peakBytes: null,
      recommendedGb: null,
      hardwareLabel: "Apple M4 Max 64GB",
      unknownHardware: false,
    });
    expect(formatLaunchMemorySummary(missingRow, "official", "zh")).toBeNull();
    expect(formatLaunchMemorySummary(missingRow, "official", "en")).toBeNull();

    const unknownEmptyRow = submissionToRow(
      submission({
        hardware_label: "Unknown Hardware",
        hardware_class: "unknown-hardware",
        peak_mem_bytes: null,
        peak_gpu_mem_bytes: null,
      }),
      undefined,
      buildHardwareIndex([], [], []),
    );
    expect(computeLaunchHardwareHint(unknownEmptyRow)).toMatchObject({
      peakBytes: null,
      recommendedGb: null,
      hardwareLabel: null,
      unknownHardware: true,
    });
  });
});

describe("BenchmarksLaunchHardwareHint, BenchmarkLaunchBar, and BenchmarkQuickLaunchActions UI", () => {
  it("renders compact bilingual hardware hints for unified, VRAM, RAM, aggregate medians, and memory override", () => {
    const unifiedRow = officialToRow(
      official({
        hardware_label: "Apple M4 Max 64GB",
        peak_mem_bytes: Math.round(18.4 * GIB),
        launch_config: { context_size: 8192, memory_override: true },
      }),
      buildHardwareIndex([], [], []),
    );

    const $zh = load(
      renderToStaticMarkup(
        createElement(BenchmarksLaunchHardwareHint, {
          row: unifiedRow,
          kind: "official",
          locale: "zh",
        }),
      ),
    );
    expect($zh('[data-launch-hardware-hint="measured"]').text().trim()).toBe(
      "实测峰值 18.4 GB · 建议 32 GB+ 统一内存",
    );
    expect($zh('[data-memory-override="true"]').text().trim()).toBe("内存覆写");

    const $en = load(
      renderToStaticMarkup(
        createElement(BenchmarksLaunchHardwareHint, {
          row: unifiedRow,
          kind: "official",
          locale: "en",
        }),
      ),
    );
    expect($en('[data-launch-hardware-hint="measured"]').text().trim()).toBe(
      "Peak 18.4 GB · Rec. 32 GB+ unified",
    );
    expect($en('[data-memory-override="true"]').text().trim()).toBe("Mem override");
    expect(CJK_RE.test($en.html() ?? "")).toBe(false);

    const gpuRow = submissionToRow(
      submission({
        hardware_label: "NVIDIA RTX 4090 24GB",
        hardware_class: "nvidia-rtx-4090-24gb",
        peak_gpu_mem_bytes: Math.round(14.0 * GIB),
      }),
      undefined,
      buildHardwareIndex([], [], []),
    );
    expect(formatLaunchMemorySummary(gpuRow, "submissions", "zh")).toBe(
      "实测峰值 14.0 GB · 建议 16 GB+ 显存",
    );
    expect(formatLaunchMemorySummary(gpuRow, "submissions", "en")).toBe(
      "Peak 14.0 GB · Rec. 16 GB+ VRAM",
    );

    const aggRow = aggregateToRow(
      aggregate({
        hardware_class: "apple-m4-max-64g",
        median_peak_mem_bytes: Math.round(18.4 * GIB),
      }),
      undefined,
      buildHardwareIndex([], [], []),
    );
    expect(formatLaunchMemorySummary(aggRow, "aggregates", "zh")).toBe(
      "中位峰值 18.4 GB · 建议 32 GB+ 统一内存",
    );
    expect(formatLaunchMemorySummary(aggRow, "aggregates", "en")).toBe(
      "Median peak 18.4 GB · Rec. 32 GB+ unified",
    );
  });

  it("embeds hint in BenchmarkLaunchBar and attaches peak summary to BenchmarkQuickLaunchActions tooltip without fabricating missing measurements", () => {
    const measuredRow = officialToRow(
      official({
        hardware_label: "Apple M4 Max 64GB",
        peak_mem_bytes: Math.round(18.4 * GIB),
        launch_config: { context_size: 8192 },
      }),
      buildHardwareIndex([], [], []),
    );

    const $barZh = load(
      renderToStaticMarkup(
        createElement(BenchmarkLaunchBar, { row: measuredRow, kind: "official", locale: "zh" }),
      ),
    );
    expect($barZh('[data-launch-hardware-hint="measured"]').text().trim()).toBe(
      "实测峰值 18.4 GB · 建议 32 GB+ 统一内存",
    );
    expect($barZh('a[href^="inferyard://launch?"]').attr("title")).toContain(
      "实测峰值 18.4 GB · 建议 32 GB+ 统一内存",
    );

    const $quickZh = load(
      renderToStaticMarkup(
        createElement(BenchmarkQuickLaunchActions, { row: measuredRow, locale: "zh" }),
      ),
    );
    expect($quickZh('a[href^="inferyard://launch?"]').attr("title")).toBe(
      "在 InferYard 中启动（实测峰值 18.4 GB · 建议 32 GB+ 统一内存）",
    );

    const $quickEn = load(
      renderToStaticMarkup(
        createElement(BenchmarkQuickLaunchActions, { row: measuredRow, locale: "en" }),
      ),
    );
    expect($quickEn('a[href^="inferyard://launch?"]').attr("title")).toBe(
      "Launch in InferYard (Peak 18.4 GB · Rec. 32 GB+ unified)",
    );

    const missingRow = officialToRow(
      official({
        hardware_label: "Apple M4 Max 64GB",
        peak_mem_bytes: null,
        peak_gpu_mem_bytes: null,
        launch_config: { context_size: 8192 },
      }),
      buildHardwareIndex([], [], []),
    );
    const $missingHint = load(
      renderToStaticMarkup(
        createElement(BenchmarksLaunchHardwareHint, {
          row: missingRow,
          kind: "official",
          locale: "zh",
        }),
      ),
    );
    expect($missingHint('[data-launch-hardware-hint="measured"]').length).toBe(0);
    expect($missingHint('[data-launch-hardware-hint="hardware-only"]').text().trim()).toBe(
      "测试硬件 Apple M4 Max 64GB",
    );
    expect(buildQuickLaunchTitle(missingRow, "en")).toBe("Launch in InferYard");

    const unknownEmptyRow = submissionToRow(
      submission({
        hardware_label: "Unknown Hardware",
        hardware_class: "unknown-hardware",
        peak_mem_bytes: null,
        peak_gpu_mem_bytes: null,
        launch_config: null,
      }),
      undefined,
      buildHardwareIndex([], [], []),
    );
    expect(
      renderToStaticMarkup(
        createElement(BenchmarksLaunchHardwareHint, {
          row: unknownEmptyRow,
          kind: "submissions",
          locale: "en",
        }),
      ),
    ).toBe("");

    const policy = parseModelSecurityPolicy({
      schema_version: 1,
      policy_version: "2026.12.1",
      advisories: [
        {
          id: "EVO-SEC-2026-9999",
          status: "active",
          action: "block",
          severity: "critical",
          reason_code: "malicious_weights",
          summary: "Blocked test model",
          reference_url: "https://evolocal.ai/security",
          match: { repos: ["acme/model-a"] },
        },
      ],
    });
    const $blockedBar = load(
      renderToStaticMarkup(
        createElement(BenchmarkLaunchBar, {
          row: measuredRow,
          kind: "official",
          locale: "en",
          securityPolicy: policy,
        }),
      ),
    );
    expect($blockedBar('[data-launch-hardware-hint-bar="true"]').length).toBe(0);
  });
});

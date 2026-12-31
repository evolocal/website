import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {} }),
  useSearchParams: () => new URLSearchParams(),
}));

import { BenchmarksTrackWorkspace } from "@/components/site/benchmarks-track-workspace";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { renderBenchmarkTrackMarkdown } from "@/modules/agent-ready/markdown-tracks";
import { buildAgentSkillsBundle } from "@/modules/agent-ready/skills";
import { TRACK_SLUGS } from "@/modules/community/benchmark-tracks";

import { official } from "./benchmark-test-fixtures";

describe("zh-core proxy framing and per-track workload contract", () => {
  it("declares non-empty bilingual predictsWorkload for every track and avoids catch-all quality labels", () => {
    for (const locale of ["en", "zh"] as const) {
      const hub = getBenchmarksHubMessages(locale);
      for (const slug of TRACK_SLUGS) {
        expect(hub.tracks[slug].predictsWorkload.trim().length, `${locale}:${slug}`).toBeGreaterThan(10);
      }
      expect(hub.hardwarePage.topQualityLabel).not.toMatch(/综合质量|Top Quality/);
    }
  });

  it("renders zh-core as a Chinese instruction reliability proxy with predicted workload in UI and Markdown", () => {
    const sample = [
      official({
        id: "off-core-proxy",
        artifact_id: "qwen3-32b",
        model_title: "Qwen3-32B",
        suite: "zh-core",
        pass_rate: 0.96,
        speed_tps: 46.8,
      }),
    ];

    const zhHtml = renderToStaticMarkup(
      createElement(BenchmarksTrackWorkspace, {
        track: "core",
        officialBenchmarks: sample,
        locale: "zh",
      }),
    );
    expect(zhHtml).toContain('data-track-workload="core"');
    expect(zhHtml).toContain("中文指令可靠性的代理指标");
    expect(zhHtml).toContain("预测真实工作负载");

    const enMd = renderBenchmarkTrackMarkdown(
      {
        generatedAt: "2026-12-31T00:00:00Z",
        tools: [],
        toolDetails: [],
        blogEn: [],
        blogZh: [],
        feed: [],
        benchmarks: [],
      },
      "https://evolocal.ai",
      "en",
      "core",
    );
    expect(enMd).toContain("Proxy for Chinese instruction reliability");
    expect(enMd).toContain("Predicts:");

    const skills = buildAgentSkillsBundle("https://evolocal.ai").artifacts;
    const compareSkill = skills.find((item) => item.name === "compare-local-benchmarks");
    const submitSkill = skills.find((item) => item.name === "benchmark-and-submit-model");
    expect(compareSkill?.content).toContain("proxy for Chinese instruction reliability");
    expect(submitSkill?.content).toContain("predicts_workload");
  });
});

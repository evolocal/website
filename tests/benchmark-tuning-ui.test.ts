import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { HardwareBlock } from "@/components/site/benchmarks-cells";
import { BenchmarkRowDetail } from "@/components/site/benchmarks-row-detail";
import { BenchmarkTable } from "@/components/site/benchmarks-tables";
import { TuningBadge, TuningSummaryChip } from "@/components/site/benchmarks-tuning-badge";
import { groupRows } from "@/modules/community/benchmark-dimensions";
import { buildHardwareIndex, submissionToRow } from "@/modules/community/benchmark-rows";
import type { PublicBenchmarkSubmission } from "@/modules/community/contracts";
import type { LaunchConfigRecord } from "@/modules/community/launch-config";

const GB = 1024 ** 3;

function makeStrataSubmission(
  launchConfig: LaunchConfigRecord | null,
  overrides: Partial<PublicBenchmarkSubmission> = {},
): PublicBenchmarkSubmission {
  return {
    id: 901,
    artifact_id: "qwen3-32b-strata",
    model_title: "Qwen3 32B",
    model_quantization: "Q4_K_M",
    model_publisher: "Qwen",
    engine: "strata",
    backend: "metal",
    suite: "zh-core",
    bundle_version: "3.1.0",
    scorer_version: "phase2.v3",
    reasoning_mode: "off",
    speed_metric: "decode_tps",
    speed_tps: 51.2,
    passed: 54,
    total: 60,
    pass_rate: 0.9,
    peak_mem_bytes: 22 * GB,
    peak_gpu_mem_bytes: null,
    decode_tps: 51.2,
    output_tps: 44.8,
    latency_p50_ms: 920,
    latency_p95_ms: 1900,
    context_size: 32768,
    hardware_label: "Apple M4 Max 64GB",
    hardware_class: "apple-m4-max-64gb",
    visibility: "public",
    submitter_login: "strata-user",
    submitter_avatar_url: null,
    verified_at: "2026-12-22T09:00:00Z",
    created_at: "2026-12-22T08:55:00Z",
    launch_config: launchConfig,
    ...overrides,
  };
}

describe("Strata auto-tuned benchmark badges & launch bar UI", () => {
  it("renders distinct tuning badges and accessible plain-language tooltips for all answer classes in EN and ZH", () => {
    const cases: Array<{
      tuning: LaunchConfigRecord["tuning"];
      enLabel: string;
      zhLabel: string;
      toneClass: string;
    }> = [
      {
        tuning: { source: "strata_auto" },
        enLabel: "Tuned",
        zhLabel: "已调优",
        toneClass: "text-seal",
      },
      {
        tuning: { source: "strata_auto", answer_class: "exact", gain_pct: 8.4 },
        enLabel: "Tuned · Exact",
        zhLabel: "已调优 · 无损",
        toneClass: "text-seal",
      },
      {
        tuning: { source: "splash_auto", answer_class: "exact", mode: "quick", gain_pct: 14.2 },
        enLabel: "Tuned · Exact",
        zhLabel: "已调优 · 无损",
        toneClass: "text-seal",
      },
      {
        tuning: { source: "strata_auto", answer_class: "placement", mode: "thorough", gain_pct: 12 },
        enLabel: "Tuned · Placement",
        zhLabel: "已调优 · 轻微差异",
        toneClass: "text-amber",
      },
      {
        tuning: { source: "inferyard_sweep", answer_class: "nonrepeatable" },
        enLabel: "Tuned · Non-repeatable",
        zhLabel: "已调优 · 非确定性",
        toneClass: "text-amber",
      },
      {
        tuning: { source: "manual", answer_class: "quality", gain_pct: 22.5 },
        enLabel: "Tuned · Lossy",
        zhLabel: "已调优 · 有损",
        toneClass: "text-red",
      },
    ];

    for (const c of cases) {
      const sub = makeStrataSubmission({ tuning: c.tuning });
      const hw = buildHardwareIndex([], [sub], []);
      const row = submissionToRow(sub, undefined, hw);

      const $en = load(renderToStaticMarkup(createElement(HardwareBlock, { row, locale: "en" })));
      const badgeEn = $en("[data-tuning-class]");
      expect(badgeEn).toHaveLength(1);
      expect(badgeEn.text().trim()).toBe(c.enLabel);
      expect(badgeEn.attr("class")).toContain(c.toneClass);
      expect(badgeEn.attr("title")).toBeTruthy();

      const $zh = load(renderToStaticMarkup(createElement(HardwareBlock, { row, locale: "zh" })));
      const badgeZh = $zh("[data-tuning-class]");
      expect(badgeZh).toHaveLength(1);
      expect(badgeZh.text().trim()).toBe(c.zhLabel);
      expect(badgeZh.attr("class")).toContain(c.toneClass);
      expect(badgeZh.attr("title")).toBeTruthy();
      expect(badgeZh.attr("title")).not.toMatch(/人工|签审|审核人|签字/);
    }
  });

  it("renders tuning summary chip, arg/env/req chips, clean Strata command preview, <config> hint, and deep link in detail view", () => {
    const sub = makeStrataSubmission({
      startup_args: [
        "--kv-resident",
        "65536",
        "--kv-grow",
        "--batch-size",
        "1024",
        "--prefill-chunk",
        "512",
        "--threads-batch",
        "8",
        "--spec-k",
        "4",
        "--extra-flag",
        "on",
      ],
      context_size: 32768,
      formal: true,
      env: { STRATA_PIN_BY_NEED: "1" },
      request_params: { spec_min_p: 0.5 },
      tuning: {
        source: "strata_auto",
        answer_class: "placement",
        mode: "thorough",
        gain_pct: 12,
      },
    });
    const hw = buildHardwareIndex([], [sub], []);
    const row = submissionToRow(sub, undefined, hw);

    const $en = load(
      renderToStaticMarkup(
        createElement(BenchmarkRowDetail, { row, kind: "submissions", locale: "en" }),
      ),
    );
    const enText = $en.root().text();
    expect(enText).toContain("Strata Auto-Tune · Placement (+12%)");
    expect(enText).toContain("--kv-resident 65536");
    expect(enText).toContain("--kv-grow");
    expect(enText).toContain("+1");
    expect(enText).toContain("STRATA_PIN_BY_NEED=1");
    expect(enText).toContain("spec_min_p=0.5");
    expect(enText).toContain("Replace <config> with your local Strata model config file path.");
    expect($en("pre code").text()).toContain(
      "STRATA_PIN_BY_NEED=1 python serve/server.py --engine strata --config <config> --kv-resident 65536 --kv-grow",
    );
    expect($en("pre code").text()).not.toContain("'<config>'");

    const launchHref = $en('a[href^="inferyard://launch?"]').attr("href");
    expect(launchHref).toBeTruthy();
    const url = new URL(launchHref!);
    expect(url.searchParams.getAll("env")).toEqual(["STRATA_PIN_BY_NEED=1"]);
    expect(url.searchParams.getAll("req_param")).toEqual(["spec_min_p=0.5"]);
    expect(url.searchParams.get("tune_source")).toBe("strata_auto");
    expect(url.searchParams.get("tune_class")).toBe("placement");
    expect(url.searchParams.get("tune_mode")).toBe("thorough");

    const $zh = load(
      renderToStaticMarkup(
        createElement(BenchmarkRowDetail, { row, kind: "submissions", locale: "zh" }),
      ),
    );
    const zhText = $zh.root().text();
    expect(zhText).toContain("Strata 自动调优 · 轻微差异 (+12%)");
    expect(zhText).toContain("将 <config> 替换为本机 Strata 模型配置文件路径即可运行。");
    expect(zhText).toContain("环境变量");
    expect(zhText).toContain("请求参数");
  });

  it("renders tuning badges in both desktop table rows and mobile cards via BenchmarkTable", () => {
    const sub = makeStrataSubmission({
      startup_args: ["--kv-grow"],
      tuning: { source: "strata_auto", answer_class: "exact", gain_pct: 8.4 },
    });
    const hw = buildHardwareIndex([], [sub], []);
    const row = submissionToRow(sub, undefined, hw);

    const $ = load(
      renderToStaticMarkup(
        createElement(BenchmarkTable, {
          kind: "submissions",
          groups: groupRows([row], "none"),
          groupBy: "none",
          showRank: false,
          sort: { key: "speed", dir: "desc" },
          onSort: () => {},
          locale: "en",
        }),
      ),
    );

    // One badge in desktop tbody, one badge in mobile ul cards
    expect($("tbody [data-tuning-class='exact']")).toHaveLength(1);
    expect($("ul [data-tuning-class='exact']")).toHaveLength(1);
    expect($("tbody [data-tuning-class='exact']").text().trim()).toBe("Tuned · Exact");
    expect($("ul [data-tuning-class='exact']").text().trim()).toBe("Tuned · Exact");
  });

  it("renders Splash command preview, <model> hint, and inferyard://launch deep link in EN & ZH", () => {
    const splashSub = makeStrataSubmission(
      {
        context_size: 32768,
        startup_args: ["--kv-format", "nvfp4", "--weights", "auto", "--disable-ane"],
      },
      {
        id: 902,
        artifact_id: "qwen4-35b-a3b-ud-q4-k-m",
        model_title: "Qwen4 35B A3B",
        model_quantization: "UD-Q4_K_M",
        engine: "splash",
        backend: "metal",
        submitter_login: "splash-user",
      },
    );
    const hw = buildHardwareIndex([], [splashSub], []);
    const row = submissionToRow(splashSub, undefined, hw);

    const $en = load(
      renderToStaticMarkup(
        createElement(BenchmarkRowDetail, { row, kind: "submissions", locale: "en" }),
      ),
    );
    expect($en.root().text()).toContain("splash / metal");
    expect($en.root().text()).toContain("--kv-format nvfp4");
    expect($en.root().text()).toContain("--weights auto");
    expect($en.root().text()).toContain("--disable-ane");
    expect($en("pre code").text()).toBe(
      "splash serve --model <model> --max-context 32768 --kv-format nvfp4 --weights auto --disable-ane",
    );
    expect($en.root().text()).toContain("Replace <model> with your local model path.");

    const enHref = $en('a[href^="inferyard://launch?"]').attr("href");
    expect(enHref).toBeTruthy();
    const enUrl = new URL(enHref!);
    expect(enUrl.searchParams.get("artifact_id")).toBe("qwen4-35b-a3b-ud-q4-k-m");
    expect(enUrl.searchParams.get("engine")).toBe("splash");
    expect(enUrl.searchParams.get("context_size")).toBe("32768");
    expect(enUrl.searchParams.getAll("arg")).toEqual([
      "--kv-format",
      "nvfp4",
      "--weights",
      "auto",
      "--disable-ane",
    ]);

    const $zh = load(
      renderToStaticMarkup(
        createElement(BenchmarkRowDetail, { row, kind: "submissions", locale: "zh" }),
      ),
    );
    expect($zh.root().text()).toContain("splash / metal");
    expect($zh("pre code").text()).toBe(
      "splash serve --model <model> --max-context 32768 --kv-format nvfp4 --weights auto --disable-ane",
    );
    expect($zh.root().text()).toContain("将 <model> 替换为本机模型文件路径即可运行。");
    expect($zh('a[href^="inferyard://launch?"]').attr("href")).toBe(enHref);

    // Explicit Splash command with --model-dir <model> renders unquoted <model> and keeps the hint.
    const explicitRow = submissionToRow(
      makeStrataSubmission(
        {
          command: [
            "splash",
            "serve",
            "--model",
            "unsloth/Qwen4-35B-A3B-GGUF:UD-Q4_K_M",
            "--model-dir",
            "<model>",
            "--max-context",
            "32768",
            "--kv-format",
            "nvfp4",
          ],
        },
        {
          id: 903,
          artifact_id: "qwen4-35b-a3b-ud-q4-k-m",
          engine: "splash",
          backend: "metal",
        },
      ),
      undefined,
      hw,
    );
    const $explicit = load(
      renderToStaticMarkup(
        createElement(BenchmarkRowDetail, { row: explicitRow, kind: "submissions", locale: "en" }),
      ),
    );
    expect($explicit("pre code").text()).toBe(
      "splash serve --model unsloth/Qwen4-35B-A3B-GGUF:UD-Q4_K_M --model-dir <model> --max-context 32768 --kv-format nvfp4",
    );
    expect($explicit.root().text()).toContain("Replace <model> with your local model path.");
  });

  it("renders Splash Auto-Tune badge, summary chip, Splash flags, command preview, and deep link in EN & ZH", () => {
    const tuning = {
      source: "splash_auto" as const,
      answer_class: "exact" as const,
      mode: "quick" as const,
      gain_pct: 14.2,
    };

    // Direct TuningBadge & TuningSummaryChip rendering for splash_auto (full & source-only) in EN & ZH.
    const $badgeEn = load(
      renderToStaticMarkup(createElement(TuningBadge, { tuning, locale: "en" })),
    );
    expect($badgeEn("[data-tuning-class='exact']").text().trim()).toBe("Tuned · Exact");
    expect($badgeEn("[data-tuning-class='exact']").attr("title")).toContain("Quick mode, +14.2%");

    const $badgeZh = load(
      renderToStaticMarkup(createElement(TuningBadge, { tuning, locale: "zh" })),
    );
    expect($badgeZh("[data-tuning-class='exact']").text().trim()).toBe("已调优 · 无损");
    expect($badgeZh("[data-tuning-class='exact']").attr("title")).toContain("快速模式，+14.2%");

    const $chipMinEn = load(
      renderToStaticMarkup(
        createElement(TuningSummaryChip, { tuning: { source: "splash_auto" }, locale: "en" }),
      ),
    );
    expect($chipMinEn("[data-tuning-source='splash_auto']").text().trim()).toBe("Splash Auto-Tune");

    const $chipMinZh = load(
      renderToStaticMarkup(
        createElement(TuningSummaryChip, { tuning: { source: "splash_auto" }, locale: "zh" }),
      ),
    );
    expect($chipMinZh("[data-tuning-source='splash_auto']").text().trim()).toBe("Splash 自动调优");

    const splashAutoSub = makeStrataSubmission(
      {
        context_size: 32768,
        startup_args: ["--kv-format", "bf16", "--activations", "auto", "--ple-memory", "off"],
        tuning,
      },
      {
        id: 904,
        artifact_id: "qwen4-35b-a3b-ud-q4-k-m",
        model_title: "Qwen4 35B A3B",
        model_quantization: "UD-Q4_K_M",
        engine: "splash",
        backend: "metal",
        submitter_login: "splash-auto-user",
      },
    );
    const hw = buildHardwareIndex([], [splashAutoSub], []);
    const row = submissionToRow(splashAutoSub, undefined, hw);

    const $detailEn = load(
      renderToStaticMarkup(
        createElement(BenchmarkRowDetail, { row, kind: "submissions", locale: "en" }),
      ),
    );
    const chipEn = $detailEn("[data-tuning-source='splash_auto']");
    expect(chipEn).toHaveLength(1);
    expect(chipEn.text().trim()).toBe("Splash Auto-Tune · Exact (+14.2%)");
    expect($detailEn.root().text()).toContain("--kv-format bf16");
    expect($detailEn.root().text()).toContain("--activations auto");
    expect($detailEn.root().text()).toContain("--ple-memory off");
    expect($detailEn("pre code").text()).toBe(
      "splash serve --model <model> --max-context 32768 --kv-format bf16 --activations auto --ple-memory off",
    );

    const href = $detailEn('a[href^="inferyard://launch?"]').attr("href");
    expect(href).toBeTruthy();
    const url = new URL(href!);
    expect(url.searchParams.get("engine")).toBe("splash");
    expect(url.searchParams.get("tune_source")).toBe("splash_auto");
    expect(url.searchParams.get("tune_class")).toBe("exact");
    expect(url.searchParams.get("tune_mode")).toBe("quick");
    expect(url.searchParams.getAll("arg")).toEqual([
      "--kv-format",
      "bf16",
      "--activations",
      "auto",
      "--ple-memory",
      "off",
    ]);

    const $detailZh = load(
      renderToStaticMarkup(
        createElement(BenchmarkRowDetail, { row, kind: "submissions", locale: "zh" }),
      ),
    );
    const chipZh = $detailZh("[data-tuning-source='splash_auto']");
    expect(chipZh).toHaveLength(1);
    expect(chipZh.text().trim()).toBe("Splash 自动调优 · 无损 (+14.2%)");
  });
});

import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { HardwareBlock, SpeedBlock } from "@/components/site/benchmarks-cells";
import { BenchmarkLaunchBar } from "@/components/site/benchmarks-launch-bar";
import { BenchmarkRowDetail } from "@/components/site/benchmarks-row-detail";
import { BenchmarksSummaryBar } from "@/components/site/benchmarks-summary";
import { BenchmarkTable } from "@/components/site/benchmarks-tables";
import { BenchmarksToolbar } from "@/components/site/benchmarks-toolbar";
import {
  TuningBadge,
  TuningGainBadge,
  TuningSummaryChip,
} from "@/components/site/benchmarks-tuning-badge";
import { BenchmarkTuningPanel } from "@/components/site/benchmarks-tuning-panel";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { groupRows } from "@/modules/community/benchmark-dimensions";
import {
  aggregateToRow,
  buildHardwareIndex,
  submissionToRow,
  summarize,
} from "@/modules/community/benchmark-rows";
import { DEFAULT_VIEW_STATE } from "@/modules/community/benchmark-url-state";
import type {
  PublicBenchmarkSubmission,
  PublicCommunityAggregate,
} from "@/modules/community/contracts";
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
        enLabel: "Exact",
        zhLabel: "无损",
        toneClass: "text-seal",
      },
      {
        tuning: { source: "splash_auto", answer_class: "exact", mode: "quick", gain_pct: 14.2 },
        enLabel: "Exact",
        zhLabel: "无损",
        toneClass: "text-seal",
      },
      {
        tuning: { source: "llama_cpp_auto", answer_class: "exact", mode: "quick", gain_pct: 18.5 },
        enLabel: "Exact",
        zhLabel: "无损",
        toneClass: "text-seal",
      },
      {
        tuning: { source: "mlx_lm_auto", answer_class: "quality", mode: "thorough", gain_pct: 11.3 },
        enLabel: "Lossy",
        zhLabel: "有损",
        toneClass: "text-red",
      },
      {
        tuning: { source: "vllm_auto", answer_class: "placement", mode: "thorough", gain_pct: 24.7 },
        enLabel: "Placement",
        zhLabel: "轻微差异",
        toneClass: "text-amber",
      },
      {
        tuning: { source: "strata_auto", answer_class: "placement", mode: "thorough", gain_pct: 12 },
        enLabel: "Placement",
        zhLabel: "轻微差异",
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
        enLabel: "Lossy",
        zhLabel: "有损",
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

    // One compact status badge and one gain badge in desktop tbody and mobile ul cards
    expect($("tbody [data-tuning-class='exact']")).toHaveLength(1);
    expect($("ul [data-tuning-class='exact']")).toHaveLength(1);
    expect($("tbody [data-tuning-class='exact']").text().trim()).toBe("Exact");
    expect($("ul [data-tuning-class='exact']").text().trim()).toBe("Exact");
    expect($("tbody [data-tuning-gain='exact']").text().trim()).toBe("+8.4%");
    expect($("ul [data-tuning-gain='exact']").text().trim()).toBe("+8.4%");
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

  it("renders llama_cpp_auto, mlx_lm_auto, and vllm_auto badges, summary chips, launch bar chips, commands, and deep links in EN & ZH", () => {
    const engineCases = [
      {
        id: 905,
        artifactId: "qwen3-8b-q4-k-m",
        modelTitle: "Qwen3 8B",
        engine: "llama-cpp",
        backend: "metal",
        tuning: {
          source: "llama_cpp_auto" as const,
          answer_class: "exact" as const,
          mode: "quick" as const,
          gain_pct: 18.5,
        },
        launchConfig: {
          context_size: 16384,
          gpu_layers: 99,
          threads: 8,
          startup_args: ["-fa", "on", "--batch-size", "2048", "--ubatch-size", "512"],
        },
        enBadge: "Tuned · Exact",
        zhBadge: "已调优 · 无损",
        enTooltipMeta: "Quick mode, +18.5%",
        zhTooltipMeta: "快速模式，+18.5%",
        enSourceOnly: "llama.cpp Auto-Tune",
        zhSourceOnly: "llama.cpp 自动调优",
        enChip: "llama.cpp Auto-Tune · Exact (+18.5%)",
        zhChip: "llama.cpp 自动调优 · 无损 (+18.5%)",
        expectedSpans: [
          "ctx 16K",
          "ngl 99",
          "threads 8",
          "-fa on",
          "--batch-size 2048",
          "--ubatch-size 512",
        ],
        expectedCommand:
          "llama-server -m <model> --ctx-size 16384 --n-gpu-layers 99 --threads 8 -fa on --batch-size 2048 --ubatch-size 512",
        expectedParams: {
          engine: "llama-cpp",
          context_size: "16384",
          gpu_layers: "99",
          threads: "8",
          tune_source: "llama_cpp_auto",
          tune_class: "exact",
          tune_mode: "quick",
        },
      },
      {
        id: 906,
        artifactId: "qwen3-14b-mlx-4bit",
        modelTitle: "Qwen3 14B MLX",
        engine: "mlx-lm",
        backend: "metal",
        tuning: {
          source: "mlx_lm_auto" as const,
          answer_class: "quality" as const,
          mode: "thorough" as const,
          gain_pct: 11.3,
        },
        launchConfig: {
          context_size: 32768,
          formal: true,
          startup_args: ["--prompt-cache-size", "4", "--kv-bits", "8", "--kv-group-size", "64"],
        },
        enBadge: "Tuned · Lossy",
        zhBadge: "已调优 · 有损",
        enTooltipMeta: "Thorough mode, +11.3%",
        zhTooltipMeta: "深度模式，+11.3%",
        enSourceOnly: "mlx-lm Auto-Tune",
        zhSourceOnly: "mlx-lm 自动调优",
        enChip: "mlx-lm Auto-Tune · Lossy (+11.3%)",
        zhChip: "mlx-lm 自动调优 · 有损 (+11.3%)",
        expectedSpans: [
          "ctx 32K",
          "formal",
          "--prompt-cache-size 4",
          "--kv-bits 8",
          "--kv-group-size 64",
        ],
        expectedCommand:
          "python -m mlx_lm.server --model <model> --prompt-cache-size 4 --kv-bits 8 --kv-group-size 64",
        expectedParams: {
          engine: "mlx-lm",
          context_size: "32768",
          formal: "1",
          tune_source: "mlx_lm_auto",
          tune_class: "quality",
          tune_mode: "thorough",
        },
      },
      {
        id: 907,
        artifactId: "qwen3-32b-awq",
        modelTitle: "Qwen3 32B AWQ",
        engine: "vllm",
        backend: "cuda",
        tuning: {
          source: "vllm_auto" as const,
          answer_class: "placement" as const,
          mode: "thorough" as const,
          gain_pct: 24.7,
        },
        launchConfig: {
          context_size: 32768,
          startup_args: [
            "--gpu-memory-utilization",
            "0.92",
            "--kv-cache-dtype",
            "fp8",
            "--enable-prefix-caching",
          ],
        },
        enBadge: "Tuned · Placement",
        zhBadge: "已调优 · 轻微差异",
        enTooltipMeta: "Thorough mode, +24.7%",
        zhTooltipMeta: "深度模式，+24.7%",
        enSourceOnly: "vLLM Auto-Tune",
        zhSourceOnly: "vLLM 自动调优",
        enChip: "vLLM Auto-Tune · Placement (+24.7%)",
        zhChip: "vLLM 自动调优 · 轻微差异 (+24.7%)",
        expectedSpans: [
          "ctx 32K",
          "--gpu-memory-utilization 0.92",
          "--kv-cache-dtype fp8",
          "--enable-prefix-caching",
        ],
        expectedCommand:
          "vllm serve <model> --max-model-len 32768 --gpu-memory-utilization 0.92 --kv-cache-dtype fp8 --enable-prefix-caching",
        expectedParams: {
          engine: "vllm",
          context_size: "32768",
          tune_source: "vllm_auto",
          tune_class: "placement",
          tune_mode: "thorough",
        },
      },
    ];

    for (const c of engineCases) {
      // Direct TuningBadge checks in EN & ZH
      const $badgeEn = load(
        renderToStaticMarkup(createElement(TuningBadge, { tuning: c.tuning, locale: "en" })),
      );
      expect($badgeEn(`[data-tuning-class='${c.tuning.answer_class}']`).text().trim()).toBe(
        c.enBadge,
      );
      expect($badgeEn(`[data-tuning-class='${c.tuning.answer_class}']`).attr("title")).toContain(
        c.enTooltipMeta,
      );

      const $badgeZh = load(
        renderToStaticMarkup(createElement(TuningBadge, { tuning: c.tuning, locale: "zh" })),
      );
      expect($badgeZh(`[data-tuning-class='${c.tuning.answer_class}']`).text().trim()).toBe(
        c.zhBadge,
      );
      expect($badgeZh(`[data-tuning-class='${c.tuning.answer_class}']`).attr("title")).toContain(
        c.zhTooltipMeta,
      );

      // Direct TuningSummaryChip checks (source-only) in EN & ZH
      const $chipMinEn = load(
        renderToStaticMarkup(
          createElement(TuningSummaryChip, {
            tuning: { source: c.tuning.source },
            locale: "en",
          }),
        ),
      );
      expect($chipMinEn(`[data-tuning-source='${c.tuning.source}']`).text().trim()).toBe(
        c.enSourceOnly,
      );

      const $chipMinZh = load(
        renderToStaticMarkup(
          createElement(TuningSummaryChip, {
            tuning: { source: c.tuning.source },
            locale: "zh",
          }),
        ),
      );
      expect($chipMinZh(`[data-tuning-source='${c.tuning.source}']`).text().trim()).toBe(
        c.zhSourceOnly,
      );

      // Direct BenchmarkLaunchBar rendering in EN & ZH (chip spans, summary chip, pre code, deep link)
      const sub = makeStrataSubmission(
        { ...c.launchConfig, tuning: c.tuning },
        {
          id: c.id,
          artifact_id: c.artifactId,
          model_title: c.modelTitle,
          engine: c.engine,
          backend: c.backend,
          context_size: c.launchConfig.context_size,
        },
      );
      const hw = buildHardwareIndex([], [sub], []);
      const row = submissionToRow(sub, undefined, hw);

      const $barEn = load(
        renderToStaticMarkup(
          createElement(BenchmarkLaunchBar, { row, kind: "submissions", locale: "en" }),
        ),
      );
      const chipEn = $barEn(`[data-tuning-source='${c.tuning.source}']`);
      expect(chipEn).toHaveLength(1);
      expect(chipEn.text().trim()).toBe(c.enChip);

      const spanTextsEn = $barEn("span")
        .map((_, el) => $barEn(el).text().trim())
        .get();
      for (const expectedSpan of c.expectedSpans) {
        expect(spanTextsEn).toContain(expectedSpan);
      }
      expect($barEn("pre code").text()).toBe(c.expectedCommand);
      expect($barEn.root().text()).toContain("Replace <model> with your local model path.");

      const href = $barEn('a[href^="inferyard://launch?"]').attr("href");
      expect(href).toBeTruthy();
      const url = new URL(href!);
      for (const [k, v] of Object.entries(c.expectedParams)) {
        expect(url.searchParams.get(k)).toBe(v);
      }
      expect(url.searchParams.getAll("arg")).toEqual(c.launchConfig.startup_args);

      const $barZh = load(
        renderToStaticMarkup(
          createElement(BenchmarkLaunchBar, { row, kind: "submissions", locale: "zh" }),
        ),
      );
      const chipZh = $barZh(`[data-tuning-source='${c.tuning.source}']`);
      expect(chipZh).toHaveLength(1);
      expect(chipZh.text().trim()).toBe(c.zhChip);

      const spanTextsZh = $barZh("span")
        .map((_, el) => $barZh(el).text().trim())
        .get();
      for (const expectedSpan of c.expectedSpans) {
        expect(spanTextsZh).toContain(expectedSpan);
      }
      expect($barZh("pre code").text()).toBe(c.expectedCommand);
      expect($barZh.root().text()).toContain("将 <model> 替换为本机模型文件路径即可运行。");
    }
  });

  it("renders TuningGainBadge tones, 7px TuningBadge dot, and SpeedBlock base -> tuned comparison", () => {
    const exactGain = load(
      renderToStaticMarkup(
        createElement(TuningGainBadge, {
          tuning: { source: "strata_auto", answer_class: "exact", gain_pct: 24.6 },
          locale: "zh",
        }),
      ),
    );
    expect(exactGain("[data-tuning-gain='exact']").text().trim()).toBe("+24.6%");
    expect(exactGain("[data-tuning-gain='exact']").attr("class")).toContain("bg-ink text-paper");

    const placementGain = load(
      renderToStaticMarkup(
        createElement(TuningGainBadge, {
          tuning: { source: "llama_cpp_auto", answer_class: "placement", gain_pct: 16.8 },
        }),
      ),
    );
    expect(placementGain("[data-tuning-gain='placement']").attr("class")).toContain("text-amber");

    const qualityGain = load(
      renderToStaticMarkup(
        createElement(TuningGainBadge, {
          tuning: { source: "llama_cpp_auto", answer_class: "quality", gain_pct: 31.2 },
        }),
      ),
    );
    expect(qualityGain("[data-tuning-gain='quality']").attr("class")).toContain("text-red");

    const missingGain = renderToStaticMarkup(
      createElement(TuningGainBadge, { tuning: { source: "strata_auto" } }),
    );
    expect(missingGain).toBe("");

    const badgeDot = load(
      renderToStaticMarkup(
        createElement(TuningBadge, {
          tuning: { source: "strata_auto", answer_class: "exact", gain_pct: 24.6 },
          compact: true,
          locale: "zh",
        }),
      ),
    );
    expect(badgeDot("[data-tuning-class='exact'] span").first().attr("class")).toContain(
      "h-[7px] w-[7px] shrink-0 rounded-full",
    );
    expect(badgeDot("[data-tuning-class='exact']").text().trim()).toBe("无损");

    const sub = makeStrataSubmission(
      {
        tuning: {
          source: "strata_auto",
          answer_class: "exact",
          mode: "thorough",
          gain_pct: 24.6,
          base_tps: 38.7,
          tuned_tps: 48.2,
        },
      },
      { speed_tps: 48.2, decode_tps: 48.2 },
    );
    const hw = buildHardwareIndex([], [sub], []);
    const row = submissionToRow(sub, undefined, hw);

    const $speedDesktop = load(
      renderToStaticMarkup(createElement(SpeedBlock, { row, align: "end", locale: "zh" })),
    );
    expect($speedDesktop("[data-tuning-gain='exact']").text().trim()).toBe("+24.6%");
    expect($speedDesktop("[data-tuning-speed-compare='true']").text()).toContain("38.7");
    expect($speedDesktop("[data-tuning-speed-compare='true']").text()).toContain("48.2");
    expect($speedDesktop("[data-tuning-speed-compare='true']").text()).toContain("decode");

    const $speedMobile = load(
      renderToStaticMarkup(createElement(SpeedBlock, { row, align: "start", locale: "en" })),
    );
    expect($speedMobile("[data-tuning-gain='exact']").text().trim()).toBe("+24.6%");
    expect($speedMobile("[data-tuning-speed-compare='true']").text()).toContain("38.7");
  });

  it("renders BenchmarkTuningPanel bars vs legacy fallback, aggregate scope note, and delta diff chips in BenchmarkLaunchBar", () => {
    const richSub = makeStrataSubmission(
      {
        context_size: 32768,
        gpu_layers: 99,
        threads: 12,
        startup_args: ["--unchanged", "1", "--kv-grow", "--batch-mtp"],
        env: { A_KEEP: "0", STRATA_METAL_FAST_MATMUL: "1" },
        request_params: { alpha_keep: 1, spec_min_p: 0.5 },
        tuning: {
          source: "strata_auto",
          answer_class: "exact",
          mode: "thorough",
          gain_pct: 24.6,
          base_tps: 38.7,
          tuned_tps: 48.2,
          changed_args: ["--kv-grow", "--batch-mtp", "-ngl"],
          changed_env: ["STRATA_METAL_FAST_MATMUL"],
          changed_request_params: ["spec_min_p"],
        },
      },
      { speed_tps: 48.2, decode_tps: 48.2 },
    );
    const hw = buildHardwareIndex([], [richSub], []);
    const richRow = submissionToRow(richSub, undefined, hw);

    const $zh = load(
      renderToStaticMarkup(
        createElement(BenchmarkLaunchBar, { row: richRow, kind: "submissions", locale: "zh" }),
      ),
    );
    expect($zh("[data-tuning-panel='true']")).toHaveLength(1);
    expect($zh("[data-tuning-bars='true']")).toHaveLength(1);
    expect($zh("[data-tuning-legacy-summary='true']")).toHaveLength(0);
    expect($zh("[data-tuning-panel='true']").text()).toContain("调优实测对比");
    expect($zh("[data-tuning-panel='true']").text()).toContain("38.7");
    expect($zh("[data-tuning-panel='true']").text()).toContain("48.2");
    expect($zh("[data-tuning-panel='true']").text()).toContain("+24.6%");
    expect($zh("[data-tuning-panel='true']").text()).toContain("策略：深度模式");
    expect($zh("[data-tuning-panel='true']").text()).toContain("回答一致性：无损");
    expect($zh("[data-tuning-panel='true']").text()).toContain("改动项：5 个");
    expect($zh("[data-tuning-diff-legend='true']").text().trim()).toBe("Δ 为调优改动项");

    const changedChipTexts = $zh("[data-tuning-changed='true']")
      .map((_, el) => $zh(el).text().trim())
      .get();
    expect(changedChipTexts).toContain("Δngl 99");
    expect(changedChipTexts).toContain("Δ--kv-grow");
    expect(changedChipTexts).toContain("Δ--batch-mtp");
    expect(changedChipTexts).toContain("ΔSTRATA_METAL_FAST_MATMUL=1");
    expect(changedChipTexts).toContain("Δspec_min_p=0.5");
    expect($zh("[data-tuning-changed='true']").first().attr("class")).toContain(
      "border-seal bg-seal-tint",
    );

    const legacySub = makeStrataSubmission({
      startup_args: ["--kv-grow"],
      tuning: { source: "strata_auto", answer_class: "exact", mode: "quick", gain_pct: 10.5 },
    });
    const legacyRow = submissionToRow(legacySub, undefined, hw);
    const $legacyEn = load(
      renderToStaticMarkup(
        createElement(BenchmarkTuningPanel, { row: legacyRow, kind: "submissions", locale: "en" }),
      ),
    );
    expect($legacyEn("[data-tuning-bars='true']")).toHaveLength(0);
    expect($legacyEn("[data-tuning-legacy-summary='true']")).toHaveLength(1);
    expect($legacyEn("[data-tuning-panel='true']").text()).toContain("+10.5%");
    expect($legacyEn("[data-tuning-panel='true']").text()).toContain("Strategy: Quick mode");

    const agg: PublicCommunityAggregate = {
      artifact_id: "qwen3-32b-strata",
      hardware_class: "apple-m4-max-64gb",
      engine: "strata",
      backend: "metal",
      suite: "zh-core",
      bundle_version: "3.1.0",
      scorer_version: "phase2.v3",
      reasoning_mode: "off",
      speed_metric: "decode_tps",
      median_tps: 46.0,
      p25_tps: 44.0,
      p75_tps: 48.0,
      median_pass_rate: 0.9,
      sample_count: 5,
      contributor_count: 3,
      updated_at: "2026-12-23T00:00:00Z",
      median_peak_mem_bytes: 22 * GB,
      median_peak_gpu_mem_bytes: null,
      median_latency_p50_ms: 900,
      recommended_launch_config: {
        startup_args: ["--kv-grow"],
        tuning: {
          source: "strata_auto",
          answer_class: "exact",
          gain_pct: 24.6,
          base_tps: 38.7,
          tuned_tps: 48.2,
        },
      },
    };
    const aggRow = aggregateToRow(agg, undefined, hw);
    const $aggZh = load(
      renderToStaticMarkup(
        createElement(BenchmarkTuningPanel, { row: aggRow, kind: "aggregates", locale: "zh" }),
      ),
    );
    expect($aggZh("[data-tuning-aggregate-note='true']").text()).toContain(
      "推荐配方与调优对比来自桶内最优调优提交",
    );
  });

  it("renders summary tuning strip, toolbar tuning filter chips, active facet chip, and clean EN/ZH i18n copy", () => {
    const sub = makeStrataSubmission(
      {
        tuning: {
          source: "strata_auto",
          answer_class: "exact",
          gain_pct: 24.6,
          base_tps: 38.7,
          tuned_tps: 48.2,
        },
      },
      { speed_tps: 48.2 },
    );
    const hw = buildHardwareIndex([], [sub], []);
    const row = submissionToRow(sub, undefined, hw);
    const summaryWithTuning = summarize([], [row]);
    const summaryPlain = summarize([], []);

    const $plain = load(
      renderToStaticMarkup(
        createElement(BenchmarksSummaryBar, { summary: summaryPlain, locale: "zh" }),
      ),
    );
    expect($plain("[data-tuning-summary='true']")).toHaveLength(0);

    const $sumZh = load(
      renderToStaticMarkup(
        createElement(BenchmarksSummaryBar, {
          summary: summaryWithTuning,
          tuningFilter: "all",
          onSelectTuningFilter: () => {},
          locale: "zh",
        }),
      ),
    );
    expect($sumZh("dl").first().children("div")).toHaveLength(6);
    expect($sumZh("[data-tuning-summary='true']")).toHaveLength(1);
    expect($sumZh("[data-tuning-summary='true']").text()).toContain("已调优 1 项（无损 1）");
    expect($sumZh("[data-tuning-summary-gain='true']").text().trim()).toBe("+24.6%");
    expect($sumZh("[data-tuning-summary='true']").text()).toContain("38.7 → 48.2 tok/s");
    expect($sumZh("[data-tuning-quick-filter='true']").text().trim()).toBe("只看已调优");

    const $sumEnActive = load(
      renderToStaticMarkup(
        createElement(BenchmarksSummaryBar, {
          summary: summaryWithTuning,
          tuningFilter: "tuned",
          onSelectTuningFilter: () => {},
          locale: "en",
        }),
      ),
    );
    expect($sumEnActive("[data-tuning-summary='true']").text()).toContain("1 tuned (1 exact)");
    expect($sumEnActive("[data-tuning-quick-filter='true']").text().trim()).toBe("Show all");

    const $toolbarZh = load(
      renderToStaticMarkup(
        createElement(BenchmarksToolbar, {
          state: { ...DEFAULT_VIEW_STATE, tuning: "exact", sort: "tuning_gain" },
          onChange: () => {},
          onSort: () => {},
          hardwareOptions: [],
          engineOptions: [],
          quantOptions: [],
          suiteOptions: [],
          hasFilters: true,
          onResetFilters: () => {},
          locale: "zh",
        }),
      ),
    );
    expect($toolbarZh("[data-tuning-filter='all']").text().trim()).toBe("全部");
    expect($toolbarZh("[data-tuning-filter='tuned']").text().trim()).toBe("已调优");
    expect($toolbarZh("[data-tuning-filter='exact']").attr("aria-pressed")).toBe("true");
    expect($toolbarZh.root().text()).toContain("调优: 仅无损");
    expect($toolbarZh.root().text()).toContain("提速幅度");

    const $toolbarEn = load(
      renderToStaticMarkup(
        createElement(BenchmarksToolbar, {
          state: { ...DEFAULT_VIEW_STATE, tuning: "tuned", sort: "tuning_gain" },
          onChange: () => {},
          onSort: () => {},
          hardwareOptions: [],
          engineOptions: [],
          quantOptions: [],
          suiteOptions: [],
          hasFilters: true,
          onResetFilters: () => {},
          locale: "en",
        }),
      ),
    );
    expect($toolbarEn.root().text()).toContain("Tuning: Tuned");
    expect($toolbarEn.root().text()).toContain("Tuning gain");

    // Ensure English tuning/summary/toolbar copy contains zero CJK characters.
    const enMsg = getBenchmarksMessages("en");
    const cjkRe = /[\u4e00-\u9fff]/;
    const enStrings = [
      enMsg.summary.tunedSummaryLabel,
      enMsg.summary.tunedCountNote(3, 2),
      enMsg.summary.bestExactGainLabel,
      enMsg.summary.bestTunedGainLabel,
      enMsg.summary.filterTunedOnly,
      enMsg.summary.filterShowAll,
      enMsg.toolbar.tuningLabel,
      enMsg.toolbar.tuningAll,
      enMsg.toolbar.tuningTuned,
      enMsg.toolbar.tuningExact,
      enMsg.toolbar.sortLabels.tuning_gain,
      enMsg.rowDetail.tuningDiffLegend,
      enMsg.tuning.panelHeading,
      enMsg.tuning.baselineLabel,
      enMsg.tuning.tunedLabel,
      enMsg.tuning.strategyMetaLabel,
      enMsg.tuning.consistencyMetaLabel,
      enMsg.tuning.changedCountMeta(4),
      enMsg.tuning.aggregateComparisonNote,
    ];
    for (const str of enStrings) {
      expect(cjkRe.test(str), `Unexpected CJK in EN message: ${str}`).toBe(false);
    }
  });

  it("renders tuning gain badge and baseline comparison when row speed is null", () => {
    const sub: PublicBenchmarkSubmission = {
      ...makeStrataSubmission({
        startup_args: ["-b", "512"],
        tuning: {
          source: "llama_cpp_auto",
          answer_class: "exact",
          gain_pct: 20,
          base_tps: 40,
          tuned_tps: 48,
          changed_args: ["--batch-size"],
        },
      }),
      engine: "llama-cpp",
      speed_tps: null,
      decode_tps: null,
    };
    const hw = buildHardwareIndex([], [sub], []);
    const row = submissionToRow(sub, undefined, hw);
    for (const locale of ["en", "zh"] as const) {
      const $ = load(
        renderToStaticMarkup(
          createElement(BenchmarkTable, {
            kind: "submissions",
            groups: groupRows([row], "none"),
            groupBy: "none",
            showRank: false,
            sort: { key: "tuning_gain", dir: "desc" },
            onSort: () => {},
            locale,
          }),
        ),
      );
      expect($("tbody [data-tuning-gain='exact']").text().trim()).toBe("+20%");
      expect($("ul [data-tuning-gain='exact']").text().trim()).toBe("+20%");
      expect($("tbody [data-tuning-speed-compare='true']")).toHaveLength(1);
      expect($("ul [data-tuning-speed-compare='true']")).toHaveLength(1);
      expect($("tbody [data-tuning-class='exact']").text().trim()).toBe(
        locale === "zh" ? "无损" : "Exact",
      );
    }
  });
});

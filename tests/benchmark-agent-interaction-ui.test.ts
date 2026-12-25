import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  AGENT_LOGO_SRC,
  AgentIdentityBadges,
  AgentLogo,
  resolveAgentLogoSrc,
} from "@/components/site/agent-interaction-cells";
import { AgentRowDetailSection } from "@/components/site/agent-interaction-detail";
import { BenchmarkRowDetail } from "@/components/site/benchmarks-row-detail";
import { BenchmarkTable } from "@/components/site/benchmarks-tables";
import { BenchmarksToolbar } from "@/components/site/benchmarks-toolbar";
import {
  BenchmarksFilterPanel,
  buildActiveFacets,
} from "@/components/site/benchmarks-toolbar-panel";
import { SubmissionCard } from "@/components/site/my-submission-card";
import {
  AGENT_INTERACTION_SUITE,
  KNOWN_AGENTS,
  agentFacetOptions,
  contextTierFacetOptions,
  formatAgentName,
  type AgentMetricsRecord,
} from "@/modules/community/agent-interaction";
import { groupRows } from "@/modules/community/benchmark-dimensions";
import {
  buildHardwareIndex,
  filterRows,
  officialToRow,
  sortRows,
} from "@/modules/community/benchmark-rows";
import {
  DEFAULT_VIEW_STATE,
  applyViewStatePatch,
  clearedFilters,
  hasActiveFilters,
  parseViewState,
  serializeViewState,
} from "@/modules/community/benchmark-url-state";
import type { MyBenchmarkSubmission } from "@/modules/community/contracts";
import type { OfficialBenchmarkEntry } from "@/modules/community/official-catalog";

const CJK_RE = /[\u4e00-\u9fff]/;

function makeMetrics(overrides: Partial<AgentMetricsRecord> = {}): AgentMetricsRecord {
  return {
    agent_id: "dima",
    agent_version: "0.4.2",
    protocol_mode: "native_chat",
    scenario_id: "repo-fix-200k",
    context_tier: 204800,
    actual_context_min_tokens: 131072,
    actual_context_median_tokens: 163840,
    actual_context_max_tokens: 196608,
    sweet_spot_reached: true,
    cold_prefill_tps: 485.4,
    cold_ttft_s: 26.8,
    prefill_source: "engine",
    warm_ttft_p50_ms: 820,
    warm_ttft_p95_ms: 1450,
    incremental_prefill_tps: 1020.5,
    cache_hit_rate: 0.924,
    agent_prefix_stability: 0.971,
    decode_tps_median: 42.3,
    decode_curve: [
      {
        bucket: "128k",
        min_tokens: 131072,
        max_tokens: 163839,
        turns: 6,
        decode_tps_median: 48.0,
        warm_ttft_median_ms: 740,
      },
      {
        bucket: "160k",
        min_tokens: 163840,
        max_tokens: 196608,
        turns: 8,
        decode_tps_median: 36.0,
        warm_ttft_median_ms: 910,
      },
    ],
    primary_turns: 14,
    total_tool_calls: 22,
    valid_tool_call_rate: 0.955,
    protocol_errors: 0,
    compaction_count: 1,
    completion_status: "completed",
    wall_time_s: 156.4,
    model_time_s: 132.1,
    agent_overhead_s: 24.3,
    ...overrides,
  };
}

function makeOfficial(overrides: Partial<OfficialBenchmarkEntry> = {}): OfficialBenchmarkEntry {
  const metrics = overrides.agent_metrics === undefined ? makeMetrics() : overrides.agent_metrics;
  return {
    id: "ag1",
    artifact_id: "model-agent-1",
    model_title: "Model Agent 1",
    quantization: "Q4_K_M",
    model_publisher: "Acme",
    artifact_publisher: "",
    sources: [],
    engine: "llama-cpp",
    backend: "metal",
    suite: AGENT_INTERACTION_SUITE,
    bundle_version: "1.0.0",
    scorer_version: "phase2.v3",
    reasoning_mode: "off",
    speed_metric: "decode_tps",
    speed_tps: 42.3,
    passed: 9,
    total: 10,
    pass_rate: 0.9,
    peak_mem_bytes: 28_000_000_000,
    peak_gpu_mem_bytes: null,
    decode_tps: 42.3,
    output_tps: null,
    latency_p50_ms: 820,
    latency_p95_ms: 1450,
    context_size: 204800,
    hardware_label: "Apple M4 Max 128GB",
    measured_at: "2026-12-20T00:00:00Z",
    agent_id: metrics?.agent_id ?? "dima",
    agent_metrics: metrics,
    ...overrides,
  };
}

describe("agent-interaction leaderboard table, mobile cards, detail curve & toolbar", () => {
  const dimaEntry = makeOfficial({ id: "ag-dima", artifact_id: "model-dima" });
  const codexEntry = makeOfficial({
    id: "ag-codex",
    artifact_id: "model-codex",
    model_title: "Model Codex",
    speed_tps: 39.5,
    context_size: 131072,
    agent_id: "codex",
    agent_metrics: makeMetrics({
      agent_id: "codex",
      agent_version: "0.9.0",
      protocol_mode: "responses_to_chat_bridge",
      scenario_id: "repo-fix-128k",
      context_tier: 131072,
      actual_context_min_tokens: 98304,
      actual_context_median_tokens: 120000,
      actual_context_max_tokens: 131072,
      cold_prefill_tps: 610.0,
      cold_ttft_s: 19.2,
      warm_ttft_p50_ms: 540,
      warm_ttft_p95_ms: 960,
      cache_hit_rate: 0.88,
      valid_tool_call_rate: 0.91,
      decode_tps_median: 39.5,
      decode_curve: [
        {
          bucket: "96k",
          min_tokens: 98304,
          max_tokens: 131072,
          turns: 5,
          decode_tps_median: 39.5,
          warm_ttft_median_ms: 540,
        },
      ],
    }),
  });
  const missingEntry = makeOfficial({
    id: "ag-missing",
    artifact_id: "model-missing",
    model_title: "Model Missing",
    agent_id: "dima",
    agent_metrics: makeMetrics({
      actual_context_min_tokens: null,
      actual_context_median_tokens: null,
      actual_context_max_tokens: null,
      cold_prefill_tps: null,
      cold_ttft_s: null,
      warm_ttft_p50_ms: null,
      warm_ttft_p95_ms: null,
      cache_hit_rate: null,
      valid_tool_call_rate: null,
      decode_tps_median: null,
      decode_curve: [],
      wall_time_s: null,
      model_time_s: null,
      agent_overhead_s: null,
    }),
  });

  const hw = buildHardwareIndex([dimaEntry, codexEntry, missingEntry], [], []);
  const dimaRow = officialToRow(dimaEntry, hw);
  const codexRow = officialToRow(codexEntry, hw);
  const missingRow = officialToRow(missingEntry, hw);

  it("renders agent-interaction desktop columns, badges, decay, mobile grid, and missing dashes cleanly", () => {
    const html = renderToStaticMarkup(
      createElement(BenchmarkTable, {
        kind: "official",
        groups: groupRows([dimaRow, codexRow, missingRow], "none"),
        groupBy: "none",
        showRank: false,
        sort: { key: "cold_prefill", dir: "desc" },
        onSort: () => {},
        suite: AGENT_INTERACTION_SUITE,
        locale: "en",
      }),
    );
    expect(CJK_RE.test(html)).toBe(false);
    const $ = load(html);

    const headers = $("thead th").map((_, el) => $(el).text().trim()).get();
    expect(headers).toContain("Task / Tools");
    expect(headers).toContain("Context Depth");
    expect(headers).toContain("Cold Prefill");
    expect(headers).toContain("Warm Feel");
    expect(headers).toContain("Long-Ctx Decode");

    const row0 = $("tbody tr").eq(0);
    const row0Text = row0.text();
    expect(row0Text).toContain("Dima");
    expect(row0.find('img[src="/images/agents/dima.svg"][aria-hidden="true"]').length).toBe(1);
    expect(row0Text).not.toContain("Bridge");
    expect(row0Text).not.toContain("agent-interaction");
    expect(row0Text).not.toContain("200K ctx");
    expect(row0Text).toContain("128K → 192K");
    expect(row0Text).toContain("200K");
    expect(row0Text).toContain("On target");
    expect(row0Text).toContain("1 compact");
    expect(row0Text).toContain("485");
    expect(row0Text).toContain("26.8s");
    expect(row0Text).toContain("820 ms");
    expect(row0Text).toContain("92.4%");
    expect(row0Text).toContain("95.5%");
    expect(row0Text).toContain("-25.0% vs 128K");
    // Context Depth cell uses text status cue instead of unlabeled 7px circular dot
    expect(row0.find("td").eq(3).find(".rounded-full").length).toBe(0);

    const row1 = $("tbody tr").eq(1);
    const row1Text = row1.text();
    expect(row1Text).toContain("Codex");
    expect(row1.find('img[src="/images/agents/codex.svg"][aria-hidden="true"]').length).toBe(1);
    expect(row1Text).toContain("Bridge");
    expect(row1Text).not.toContain("128K ctx");
    expect(row1Text).toContain("96K → 128K");
    expect(row1Text).toContain("128K");

    const row2Text = $("tbody tr").eq(2).text();
    expect(row2Text).toContain("Tool —");
    expect(row2Text).not.toMatch(/(?:Tool|Cache)\s*0/);

    // Mobile cards replace the generic 3-item grid with a single 6-item AgentMobileGrid (zero duplication)
    const mobileGrids = $("[data-agent-mobile-grid='true']");
    expect(mobileGrids.length).toBe(3);
    expect($("ul dl").length).toBe(3);
    const mobile0Labels = mobileGrids
      .eq(0)
      .find("dt")
      .map((_, el) => $(el).text().trim())
      .get();
    expect(mobile0Labels).toEqual([
      "Context Depth",
      "Cold Prefill",
      "Warm Feel",
      "Long-Ctx Decode",
      "Tool Stability",
      "RAM / VRAM",
    ]);
    const mobile0Text = mobileGrids.eq(0).text();
    expect(mobile0Text.match(/820 ms/g)?.length).toBe(1);
    expect(mobile0Text.match(/42\.3/g)?.length).toBe(1);

    // All-suites mode keeps standard headers while displaying agent badges & suite tag
    const $all = load(
      renderToStaticMarkup(
        createElement(BenchmarkTable, {
          kind: "official",
          groups: groupRows([codexRow], "none"),
          groupBy: "none",
          showRank: false,
          sort: { key: "pass_rate", dir: "desc" },
          onSort: () => {},
          suite: "all",
          locale: "en",
        }),
      ),
    );
    expect($all("thead th").map((_, el) => $all(el).text().trim()).get()).not.toContain("Cold Prefill");
    expect($all("tbody").text()).toContain("Codex");
    expect($all("tbody").text()).toContain("Bridge");
    expect($all("tbody").text()).toContain("agent-interaction");
    expect($all("tbody").text()).not.toContain("128K ctx");

    // Chinese locale: localized Bridge badge, sweet-spot cue, uppercase decay, atomic protocol error & model group copy
    const codexSameModel = officialToRow(
      makeOfficial({
        id: "ag-codex-same",
        artifact_id: "model-dima",
        model_title: "Model Agent 1",
        agent_id: "codex",
        agent_metrics: makeMetrics({
          agent_id: "codex",
          protocol_mode: "responses_to_chat_bridge",
          sweet_spot_reached: false,
          protocol_errors: 2,
          compaction_count: 1,
        }),
      }),
      hw,
    );
    const $zhGrouped = load(
      renderToStaticMarkup(
        createElement(BenchmarkTable, {
          kind: "official",
          groups: groupRows([dimaRow, codexSameModel], "model"),
          groupBy: "model",
          showRank: true,
          sort: { key: "cold_prefill", dir: "desc" },
          onSort: () => {},
          suite: AGENT_INTERACTION_SUITE,
          locale: "zh",
        }),
      ),
    );
    expect($zhGrouped("tbody").text()).toContain("另有 1 个实测配置");
    expect($zhGrouped("tbody").text()).not.toContain("硬件 / 引擎配置");
    expect($zhGrouped("tbody").text()).toContain("深度达标");
    expect($zhGrouped("tbody").text()).toContain("-25.0% 较 128K");

    const $zhFlat = load(
      renderToStaticMarkup(
        createElement(BenchmarkTable, {
          kind: "official",
          groups: groupRows([codexSameModel], "none"),
          groupBy: "none",
          showRank: false,
          sort: { key: "cold_prefill", dir: "desc" },
          onSort: () => {},
          suite: AGENT_INTERACTION_SUITE,
          locale: "zh",
        }),
      ),
    );
    expect($zhFlat("tbody").text()).toContain("Codex");
    expect($zhFlat("tbody").text()).toContain("桥接");
    expect($zhFlat("tbody").text()).not.toContain("bridge");
    expect($zhFlat("tbody").text()).toContain("未达标");
    expect($zhFlat("tbody").text()).toContain("压缩 1");
    expect($zhFlat("tbody").text()).toContain("协议错 2");
    expect($zhFlat("tbody span.whitespace-nowrap").filter((_, el) => $zhFlat(el).text().trim() === "协议错 2").length).toBe(1);
    expect($zhFlat("[data-agent-mobile-grid='true']").text()).toContain("协议错 2");
  });

  it("renders Agent telemetry & Context Depth Curve table in Row Detail (EN & ZH)", () => {
    const enDetailHtml = renderToStaticMarkup(
      createElement(BenchmarkRowDetail, {
        row: dimaRow,
        kind: "official",
        mode: "incremental",
        locale: "en",
      }),
    );
    expect(CJK_RE.test(enDetailHtml)).toBe(false);
    const $en = load(enDetailHtml);
    expect($en("[data-agent-row-detail='true']").length).toBe(1);
    expect($en("[data-agent-decode-curve='true']").length).toBe(1);
    expect(
      $en('[data-agent-row-detail="true"] img[src="/images/agents/dima.svg"][aria-hidden="true"]').length,
    ).toBe(1);
    expect($en('[data-agent-row-detail="true"] a').length).toBe(0);
    expect($en.text()).toContain("Dima · 0.4.2");
    expect($en.text()).not.toContain("Dima (dima)");
    expect($en.text()).toContain("Native Chat");
    expect($en.text()).toContain("97.1%");
    expect($en.text()).toContain("Wall 156s · Model 132s · Agent 24.3s");
    expect($en.text()).toContain("Context Depth Curve");
    expect($en.text()).not.toContain("128K–200K Context Depth Curve");
    expect($en("[data-agent-decode-curve='true'] tbody tr").length).toBe(2);
    expect($en("[data-agent-decode-curve='true']").text()).toContain("128K");
    expect($en("[data-agent-decode-curve='true']").text()).toContain("160K");
    expect($en("[data-agent-decode-curve='true']").text()).not.toContain("128k");
    expect($en("[data-agent-decode-curve='true']").text()).toContain("48.0");
    expect($en("[data-agent-decode-curve='true']").text()).toContain("36.0");

    const $zh = load(
      renderToStaticMarkup(
        createElement(BenchmarkRowDetail, {
          row: codexRow,
          kind: "official",
          mode: "incremental",
          locale: "zh",
        }),
      ),
    );
    expect($zh.text()).toContain("Agent 交互指标明细");
    expect(
      $zh('[data-agent-row-detail="true"] img[src="/images/agents/codex.svg"][aria-hidden="true"]').length,
    ).toBe(1);
    expect($zh('[data-agent-row-detail="true"] a').length).toBe(0);
    expect($zh.text()).toContain("Codex · 0.9.0");
    expect($zh.text()).not.toContain("Codex (codex)");
    expect($zh.text()).toContain("Responses→Chat 桥接");
    expect($zh.text()).toContain("上下文深度曲线");
    expect($zh.text()).not.toContain("128K–200K 上下文深度衰减曲线");
    expect($zh("[data-agent-decode-curve='true']").text()).toContain("96K");
  });

  it("filters by agent and contextTier, sorts by all agent sort keys with nulls last, and roundtrips URL state", () => {
    const all = [dimaRow, codexRow, missingRow];

    expect(
      filterRows(all, { ...clearedFilters(), agent: "codex" }).map((r) => r.artifactId),
    ).toEqual(["model-codex"]);
    expect(
      filterRows(all, { ...clearedFilters(), contextTier: "204800" }).map((r) => r.artifactId),
    ).toEqual(["model-dima", "model-missing"]);

    expect(
      sortRows(all, { key: "cold_prefill", dir: "desc" }).map((r) => r.artifactId),
    ).toEqual(["model-codex", "model-dima", "model-missing"]);
    expect(
      sortRows(all, { key: "warm_ttft", dir: "asc" }).map((r) => r.artifactId),
    ).toEqual(["model-codex", "model-dima", "model-missing"]);
    expect(
      sortRows(all, { key: "cache_hit", dir: "desc" }).map((r) => r.artifactId),
    ).toEqual(["model-dima", "model-codex", "model-missing"]);
    expect(
      sortRows(all, { key: "tool_valid", dir: "desc" }).map((r) => r.artifactId),
    ).toEqual(["model-dima", "model-codex", "model-missing"]);

    const parsed = parseViewState(
      "suite=agent-interaction&agent=codex&ctx=204800&sort=warm_ttft&dir=asc",
    );
    expect(parsed).toMatchObject({
      suite: AGENT_INTERACTION_SUITE,
      agent: "codex",
      contextTier: "204800",
      sort: "warm_ttft",
      dir: "asc",
    });
    expect(serializeViewState(parsed)).toBe(
      "suite=agent-interaction&agent=codex&ctx=204800&sort=warm_ttft&dir=asc",
    );
    expect(hasActiveFilters(parsed)).toBe(true);

    // Agent sort keys reset when suite !== agent-interaction
    expect(parseViewState("sort=cold_prefill")).toMatchObject({
      suite: "all",
      sort: "pass_rate",
    });
    expect(applyViewStatePatch(parsed, { suite: "zh-core" })).toMatchObject({
      suite: "zh-core",
      sort: "pass_rate",
      dir: "desc",
    });

    // Toolbar renders active chips for agent & context tier
    const toolbarHtml = renderToStaticMarkup(
      createElement(BenchmarksToolbar, {
        state: {
          ...DEFAULT_VIEW_STATE,
          suite: AGENT_INTERACTION_SUITE,
          agent: "codex",
          contextTier: "131072",
          sort: "cold_prefill",
        },
        onChange: () => {},
        onSort: () => {},
        hardwareOptions: [],
        engineOptions: [],
        quantOptions: [],
        suiteOptions: [{ key: AGENT_INTERACTION_SUITE, label: AGENT_INTERACTION_SUITE, count: 3 }],
        agentOptions: agentFacetOptions(all, true),
        contextTierOptions: contextTierFacetOptions(all, true),
        hasFilters: true,
        onResetFilters: () => {},
        locale: "en",
      }),
    );
    expect(CJK_RE.test(toolbarHtml)).toBe(false);
    expect(toolbarHtml).toContain("Agent Interaction");
    expect(toolbarHtml).not.toContain("agent-interaction · Agent Interaction");
    expect(toolbarHtml).toContain("Agent: Codex");
    expect(toolbarHtml).toContain("Context: 128K");

    const zhToolbarHtml = renderToStaticMarkup(
      createElement(BenchmarksToolbar, {
        state: {
          ...DEFAULT_VIEW_STATE,
          suite: AGENT_INTERACTION_SUITE,
          agent: "codex",
          contextTier: "131072",
          sort: "cold_prefill",
        },
        onChange: () => {},
        onSort: () => {},
        hardwareOptions: [],
        engineOptions: [],
        quantOptions: [],
        suiteOptions: [{ key: AGENT_INTERACTION_SUITE, label: AGENT_INTERACTION_SUITE, count: 3 }],
        agentOptions: agentFacetOptions(all, true),
        contextTierOptions: contextTierFacetOptions(all, true),
        hasFilters: true,
        onResetFilters: () => {},
        locale: "zh",
      }),
    );
    expect(zhToolbarHtml).toContain("Agent 交互");
    expect(zhToolbarHtml).not.toContain("agent-interaction · Agent 交互");
  });

  it("renders AgentInlineSummary on SubmissionCard in My Space", () => {
    const sub: MyBenchmarkSubmission = {
      id: 99,
      artifact_id: "model-qwen3-coder-30b-q4",
      engine: "llama-cpp",
      backend: "metal",
      suite: AGENT_INTERACTION_SUITE,
      bundle_version: "1.0.0",
      scorer_version: "phase2.v3",
      reasoning_mode: "off",
      speed_metric: "decode_tps",
      speed_tps: 42.3,
      passed: 9,
      total: 10,
      pass_rate: 0.9,
      peak_mem_bytes: 28_000_000_000,
      peak_gpu_mem_bytes: null,
      decode_tps: 42.3,
      output_tps: null,
      latency_p50_ms: 820,
      latency_p95_ms: 1450,
      context_size: 204800,
      hardware_label: "Apple M4 Max 128GB",
      hardware_class: "apple-m4-max-128g",
      binding_confidence: "catalog_matched",
      visibility: "public",
      note: "",
      note_updated_at: null,
      status: "approved",
      reject_reason: null,
      reviewed_at: "2026-12-20T00:00:00Z",
      created_at: "2026-12-20T00:00:00Z",
      agent_id: "dima",
      agent_metrics: makeMetrics(),
    };
    const cardHtml = renderToStaticMarkup(
      createElement(SubmissionCard, {
        item: sub,
        onUpdated: () => {},
        onDeleted: () => {},
        locale: "en",
      }),
    );
    expect(CJK_RE.test(cardHtml)).toBe(false);
    expect(cardHtml).toContain("Agent Interaction");
    expect(cardHtml).toContain("Dima");
    expect(cardHtml).toContain("200K");
    expect(cardHtml).toContain("92.4%");
    const $card = load(cardHtml);
    expect($card('img[src="/images/agents/dima.svg"][aria-hidden="true"]').length).toBe(1);
  });

  it("resolves display-only official logos for Dima, Codex, Pi, and DSH without interactive links", () => {
    expect(AGENT_LOGO_SRC).toEqual({
      dima: "/images/agents/dima.svg",
      codex: "/images/agents/codex.svg",
      pi: "/images/agents/pi.svg",
      dsh: "/images/agents/dsh.svg",
    });
    expect(resolveAgentLogoSrc("dima")).toBe("/images/agents/dima.svg");
    expect(resolveAgentLogoSrc("codex")).toBe("/images/agents/codex.svg");
    expect(resolveAgentLogoSrc("pi")).toBe("/images/agents/pi.svg");
    expect(resolveAgentLogoSrc("dsh")).toBe("/images/agents/dsh.svg");
    expect(resolveAgentLogoSrc(" Dima ")).toBe("/images/agents/dima.svg");
    expect(resolveAgentLogoSrc("CODEX")).toBe("/images/agents/codex.svg");
    expect(resolveAgentLogoSrc(" PI ")).toBe("/images/agents/pi.svg");
    expect(resolveAgentLogoSrc("Dsh")).toBe("/images/agents/dsh.svg");
    expect(resolveAgentLogoSrc("unknown")).toBeNull();
    expect(resolveAgentLogoSrc("")).toBeNull();
    expect(resolveAgentLogoSrc(null)).toBeNull();
    expect(resolveAgentLogoSrc(undefined)).toBeNull();
    expect(resolveAgentLogoSrc("toString")).toBeNull();

    for (const src of Object.values(AGENT_LOGO_SRC)) {
      const abs = path.join(process.cwd(), "public", src.replace(/^\//, ""));
      expect(existsSync(abs), `missing agent SVG ${abs}`).toBe(true);
    }
    const dimaSvg = readFileSync(path.join(process.cwd(), "public/images/agents/dima.svg"), "utf8");
    expect(dimaSvg).toContain('viewBox="0 0 46 46"');
    expect(dimaSvg).toContain("#70C70E");
    expect(dimaSvg).not.toContain("<g ");

    const codexSvg = readFileSync(path.join(process.cwd(), "public/images/agents/codex.svg"), "utf8");
    expect(codexSvg).toContain('viewBox="0 0 24 24"');
    expect(codexSvg).toContain("#B1A7FF");
    expect(codexSvg).toContain("#7A9DFF");
    expect(codexSvg).toContain("#3941FF");
    expect(codexSvg).toContain('fill-rule="evenodd"');
    expect(codexSvg).not.toContain('fill="#fff"');
    expect(codexSvg).not.toContain("style=");
    expect(codexSvg).not.toContain('width="1em"');

    const $dimaBadge = load(
      renderToStaticMarkup(createElement(AgentIdentityBadges, { agentId: "dima", locale: "en" })),
    );
    const dimaImg = $dimaBadge('img[src="/images/agents/dima.svg"]');
    expect(dimaImg.length).toBe(1);
    expect(dimaImg.attr("alt")).toBe("");
    expect(dimaImg.attr("aria-hidden")).toBe("true");
    expect($dimaBadge("a, button").length).toBe(0);
    expect($dimaBadge.text()).toBe("Dima");

    const $codexBadge = load(
      renderToStaticMarkup(
        createElement(AgentIdentityBadges, {
          agentId: "codex",
          protocolMode: "responses_to_chat_bridge",
          locale: "en",
        }),
      ),
    );
    const codexImg = $codexBadge('img[src="/images/agents/codex.svg"]');
    expect(codexImg.length).toBe(1);
    expect(codexImg.attr("alt")).toBe("");
    expect(codexImg.attr("aria-hidden")).toBe("true");
    expect($codexBadge("a, button").length).toBe(0);
    expect($codexBadge.text()).toContain("Codex");
    expect($codexBadge.text()).toContain("Bridge");

    const $unknownBadge = load(
      renderToStaticMarkup(
        createElement(AgentIdentityBadges, { agentId: "custom-agent", locale: "en" }),
      ),
    );
    expect($unknownBadge("img").length).toBe(0);
    expect($unknownBadge("a, button").length).toBe(0);
    expect($unknownBadge.text()).toBe("custom-agent");
    expect(renderToStaticMarkup(createElement(AgentLogo, { agentId: "unknown" }))).toBe("");

    const $detail = load(
      renderToStaticMarkup(
        createElement(AgentRowDetailSection, { metrics: makeMetrics({ agent_id: "codex" }), locale: "en" }),
      ),
    );
    const detailImg = $detail('img[src="/images/agents/codex.svg"]');
    expect(detailImg.length).toBe(1);
    expect(detailImg.attr("alt")).toBe("");
    expect(detailImg.attr("aria-hidden")).toBe("true");
    expect($detail("a").length).toBe(0);
  });

  it("supports canonical pi/dsh and arbitrary external agent_ids in labels, badges, detail, table, filters, and URL state", () => {
    expect(KNOWN_AGENTS.map((a) => a.id)).toEqual(["dima", "codex", "pi", "dsh"]);
    expect(formatAgentName("dima")).toBe("Dima");
    expect(formatAgentName("codex")).toBe("Codex");
    expect(formatAgentName("pi")).toBe("Pi");
    expect(formatAgentName("dsh")).toBe("DSH");
    expect(formatAgentName(" PI ")).toBe("Pi");
    expect(formatAgentName("Dsh")).toBe("DSH");
    expect(formatAgentName("ext-agent")).toBe("ext-agent");
    expect(formatAgentName("  acme.agent_v2  ")).toBe("acme.agent_v2");
    expect(formatAgentName("   ")).toBe("");
    expect(formatAgentName("toString")).toBe("toString");

    expect(resolveAgentLogoSrc("pi")).toBe("/images/agents/pi.svg");
    expect(resolveAgentLogoSrc("dsh")).toBe("/images/agents/dsh.svg");
    for (const id of ["ext-agent", "acme.agent_v2"]) {
      expect(resolveAgentLogoSrc(id)).toBeNull();
      expect(renderToStaticMarkup(createElement(AgentLogo, { agentId: id }))).toBe("");
    }
    expect(
      renderToStaticMarkup(createElement(AgentIdentityBadges, { agentId: "   ", locale: "en" })),
    ).toBe("");

    for (const [id, label, expectedLogo] of [
      ["pi", "Pi", "/images/agents/pi.svg"],
      ["dsh", "DSH", "/images/agents/dsh.svg"],
      ["ext-agent", "ext-agent", null],
    ] as const) {
      const $badge = load(
        renderToStaticMarkup(
          createElement(AgentIdentityBadges, {
            agentId: id,
            protocolMode: id === "ext-agent" ? "responses_to_chat_bridge" : "native_chat",
            locale: "en",
          }),
        ),
      );
      if (expectedLogo) {
        expect($badge(`img[src="${expectedLogo}"][aria-hidden="true"]`).length).toBe(1);
      } else {
        expect($badge("img").length).toBe(0);
      }
      expect($badge("a, button").length).toBe(0);
      expect($badge.text()).toContain(label);
      if (id === "ext-agent") {
        expect($badge.text()).toContain("Bridge");
      } else {
        expect($badge.text()).not.toContain("Bridge");
      }

      const $detail = load(
        renderToStaticMarkup(
          createElement(AgentRowDetailSection, {
            metrics: makeMetrics({ agent_id: id, agent_version: "1.2.3" }),
            locale: "en",
          }),
        ),
      );
      if (expectedLogo) {
        expect($detail(`img[src="${expectedLogo}"][aria-hidden="true"]`).length).toBe(1);
      } else {
        expect($detail("img").length).toBe(0);
      }
      expect($detail("a").length).toBe(0);
      expect($detail.text()).toContain(`${label} · 1.2.3`);
    }

    const piEntry = makeOfficial({
      id: "ag-pi",
      artifact_id: "model-pi",
      model_title: "Model Pi",
      agent_id: "pi",
      agent_metrics: makeMetrics({ agent_id: "pi", agent_version: "0.7.0", cold_prefill_tps: 530 }),
    });
    const dshEntry = makeOfficial({
      id: "ag-dsh",
      artifact_id: "model-dsh",
      model_title: "Model DSH",
      agent_id: "dsh",
      agent_metrics: makeMetrics({ agent_id: "dsh", agent_version: "0.3.1", cold_prefill_tps: 510 }),
    });
    const extEntry1 = makeOfficial({
      id: "ag-ext-1",
      artifact_id: "model-ext-1",
      model_title: "Model Ext 1",
      agent_id: "ext-agent",
      agent_metrics: makeMetrics({
        agent_id: "ext-agent",
        agent_version: "2.0.0",
        protocol_mode: "responses_to_chat_bridge",
        cold_prefill_tps: 550,
      }),
    });
    const extEntry2 = makeOfficial({
      id: "ag-ext-2",
      artifact_id: "model-ext-2",
      model_title: "Model Ext 2",
      agent_id: "ext-agent",
      agent_metrics: makeMetrics({ agent_id: "ext-agent", agent_version: "2.1.0", cold_prefill_tps: 495 }),
    });

    const dynHw = buildHardwareIndex([piEntry, dshEntry, extEntry1, extEntry2], [], []);
    const dynRows = [piEntry, dshEntry, extEntry1, extEntry2].map((e) => officialToRow(e, dynHw));

    const tableHtml = renderToStaticMarkup(
      createElement(BenchmarkTable, {
        kind: "official",
        groups: groupRows(dynRows, "none"),
        groupBy: "none",
        showRank: false,
        sort: { key: "cold_prefill", dir: "desc" },
        onSort: () => {},
        suite: AGENT_INTERACTION_SUITE,
        locale: "en",
      }),
    );
    expect(CJK_RE.test(tableHtml)).toBe(false);
    const $table = load(tableHtml);
    expect($table("tbody tr").length).toBe(4);
    expect($table("tbody").text()).toContain("Pi");
    expect($table("tbody").text()).toContain("DSH");
    expect($table("tbody").text()).toContain("ext-agent");
    expect($table('tbody img[src="/images/agents/pi.svg"]').length).toBe(1);
    expect($table('tbody img[src="/images/agents/dsh.svg"]').length).toBe(1);
    expect($table("tbody img").length).toBe(2);

    const presentOnly = agentFacetOptions([...dynRows, { agentId: null }, { agentId: "   " }], false);
    expect(presentOnly).toEqual([
      { key: "ext-agent", label: "ext-agent", count: 2 },
      { key: "dsh", label: "DSH", count: 1 },
      { key: "pi", label: "Pi", count: 1 },
    ]);

    const withDefaults = agentFacetOptions(dynRows, true);
    expect(withDefaults).toEqual([
      { key: "ext-agent", label: "ext-agent", count: 2 },
      { key: "dsh", label: "DSH", count: 1 },
      { key: "pi", label: "Pi", count: 1 },
      { key: "codex", label: "Codex", count: 0 },
      { key: "dima", label: "Dima", count: 0 },
    ]);

    expect(filterRows(dynRows, { ...clearedFilters(), agent: "pi" }).map((r) => r.artifactId)).toEqual([
      "model-pi",
    ]);
    expect(filterRows(dynRows, { ...clearedFilters(), agent: "dsh" }).map((r) => r.artifactId)).toEqual([
      "model-dsh",
    ]);
    expect(
      filterRows(dynRows, { ...clearedFilters(), agent: "ext-agent" }).map((r) => r.artifactId),
    ).toEqual(["model-ext-1", "model-ext-2"]);
    expect(filterRows(dynRows, { ...clearedFilters(), query: "ext-agent" }).length).toBe(2);
    expect(filterRows(dynRows, { ...clearedFilters(), query: "DSH" }).map((r) => r.artifactId)).toEqual([
      "model-dsh",
    ]);

    for (const [raw, normalized] of [
      ["pi", "pi"],
      ["DSH", "dsh"],
      ["ext-agent", "ext-agent"],
    ] as const) {
      const parsed = parseViewState(`suite=agent-interaction&agent=${raw}`);
      expect(parsed.agent).toBe(normalized);
      expect(serializeViewState(parsed)).toBe(`suite=agent-interaction&agent=${normalized}`);
    }

    const activeExtChip = buildActiveFacets({
      state: { ...DEFAULT_VIEW_STATE, suite: AGENT_INTERACTION_SUITE, agent: "ext-agent" },
      onChange: () => {},
      localizedHardwareOptions: [],
      engineOptions: [],
      localizedQuantOptions: [],
      localizedSuiteOptions: [],
      agentOptions: withDefaults,
      contextTierOptions: [],
      locale: "en",
    });
    expect(activeExtChip.map((c) => c.label)).toContain("Agent: ext-agent");

    const activeDshChip = buildActiveFacets({
      state: { ...DEFAULT_VIEW_STATE, agent: "DSH" },
      onChange: () => {},
      localizedHardwareOptions: [],
      engineOptions: [],
      localizedQuantOptions: [],
      localizedSuiteOptions: [],
      agentOptions: [],
      contextTierOptions: [],
      locale: "en",
    });
    expect(activeDshChip.map((c) => c.label)).toContain("Agent: DSH");

    const filterPanelHtml = renderToStaticMarkup(
      createElement(BenchmarksFilterPanel, {
        id: "test-filters",
        open: true,
        state: { ...DEFAULT_VIEW_STATE, agent: "ext-agent" },
        sortKeys: ["pass_rate", "speed"],
        onChange: () => {},
        onSort: () => {},
        localizedHardwareOptions: [],
        engineOptions: [],
        localizedQuantOptions: [],
        localizedSuiteOptions: [],
        agentOptions: [],
        contextTierOptions: [],
        locale: "en",
      }),
    );
    expect(filterPanelHtml).toContain("ext-agent");
  });
});

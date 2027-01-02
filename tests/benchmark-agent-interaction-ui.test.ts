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
  AgentMobileGrid,
  AgentTaskStabilityCell,
  resolveAgentLogoSrc,
} from "@/components/site/agent-interaction-cells";
import { AgentRowDetailSection } from "@/components/site/agent-interaction-detail";
import { BenchmarkRowDetail } from "@/components/site/benchmarks-row-detail";
import { BenchmarksTrackControls } from "@/components/site/benchmarks-track-controls";
import { BenchmarksTrackTable } from "@/components/site/benchmarks-track-table";
import { SubmissionCard } from "@/components/site/my-submission-card";
import {
  AGENT_INTERACTION_SUITE,
  AGENT_SORT_KEYS,
  KNOWN_AGENT_SCENARIOS,
  KNOWN_AGENTS,
  agentFacetOptions,
  formatAgentName,
  formatScenarioName,
  formatScenarioShortName,
  scenarioFacetOptions,
  type AgentMetricsRecord,
} from "@/modules/community/agent-interaction";
import {
  buildHardwareIndex,
  filterRows,
  officialToRow,
  sortRows,
  type BenchmarkFilters,
} from "@/modules/community/benchmark-rows";
import {
  defaultTrackViewState,
  hasActiveTrackFilters,
  parseTrackViewState,
  serializeTrackViewState,
} from "@/modules/community/benchmark-track-url";
import { buildUnifiedDataset, selectTrackEntries } from "@/modules/community/benchmark-unified";
import type { MyBenchmarkSubmission } from "@/modules/community/contracts";
import type { OfficialBenchmarkEntry } from "@/modules/community/official-catalog";

const CJK_RE = /[\u4e00-\u9fff]/;

const NO_FILTERS: BenchmarkFilters = {
  query: "", hardware: "all", platform: "all", reasoning: "all", tuning: "all",
  engine: "all", quant: "all", suite: "all", agent: "all", contextTier: "all", scenario: "all",
};

function makeMetrics(overrides: Partial<AgentMetricsRecord> = {}): AgentMetricsRecord {
  return {
    agent_id: "dima", agent_version: "0.4.2", protocol_mode: "native_chat",
    scenario_id: "repo-fix-200k", context_tier: 204800,
    actual_context_min_tokens: 131072, actual_context_median_tokens: 163840, actual_context_max_tokens: 196608,
    sweet_spot_reached: true, cold_prefill_tps: 485.4, cold_ttft_s: 26.8, prefill_source: "engine",
    warm_ttft_p50_ms: 820, warm_ttft_p95_ms: 1450, incremental_prefill_tps: 1020.5,
    cache_hit_rate: 0.924, agent_prefix_stability: 0.971, decode_tps_median: 42.3,
    decode_curve: [
      { bucket: "128k", min_tokens: 131072, max_tokens: 163839, turns: 6, decode_tps_median: 48.0, warm_ttft_median_ms: 740 },
      { bucket: "160k", min_tokens: 163840, max_tokens: 196608, turns: 8, decode_tps_median: 36.0, warm_ttft_median_ms: 910 },
    ],
    primary_turns: 14, total_tool_calls: 22, valid_tool_call_rate: 0.955, protocol_errors: 0, compaction_count: 1,
    completion_status: "completed", wall_time_s: 156.4, model_time_s: 132.1, agent_overhead_s: 24.3,
    ...overrides,
  };
}

function makeOfficial(overrides: Partial<OfficialBenchmarkEntry> = {}): OfficialBenchmarkEntry {
  const metrics = overrides.agent_metrics === undefined ? makeMetrics() : overrides.agent_metrics;
  return {
    id: "ag1", artifact_id: "model-agent-1", model_title: "Model Agent 1", quantization: "Q4_K_M",
    model_publisher: "Acme", artifact_publisher: "", sources: [], engine: "llama-cpp", backend: "metal",
    suite: AGENT_INTERACTION_SUITE, bundle_version: "2.0.0", scorer_version: "phase2.v3",
    reasoning_mode: "off", speed_metric: "decode_tps", speed_tps: 42.3, passed: 9, total: 10, pass_rate: 0.9,
    peak_mem_bytes: 28_000_000_000, peak_gpu_mem_bytes: null, decode_tps: 42.3, output_tps: null,
    latency_p50_ms: 820, latency_p95_ms: 1450, context_size: 204800, hardware_label: "Apple M4 Max 128GB",
    measured_at: "2026-12-20T00:00:00Z", agent_id: metrics?.agent_id ?? "dima", agent_metrics: metrics,
    ...overrides,
  };
}

describe("agent-interaction track table, detail curve, filters & logos", () => {
  const dimaEntry = makeOfficial({ id: "ag-dima", artifact_id: "model-dima" });
  const codexEntry = makeOfficial({
    id: "ag-codex", artifact_id: "model-codex", model_title: "Model Codex",
    speed_tps: 39.5, context_size: 131072, agent_id: "codex",
    agent_metrics: makeMetrics({
      agent_id: "codex", agent_version: "0.9.0", protocol_mode: "responses_to_chat_bridge",
      scenario_id: "repo-fix-128k", context_tier: 131072,
      actual_context_min_tokens: 98304, actual_context_median_tokens: 120000, actual_context_max_tokens: 131072,
      cold_prefill_tps: 610.0, cold_ttft_s: 19.2, warm_ttft_p50_ms: 540, warm_ttft_p95_ms: 960,
      cache_hit_rate: 0.88, valid_tool_call_rate: 0.91, decode_tps_median: 39.5,
      decode_curve: [{ bucket: "96k", min_tokens: 98304, max_tokens: 131072, turns: 5, decode_tps_median: 39.5, warm_ttft_median_ms: 540 }],
    }),
  });
  const missingEntry = makeOfficial({
    id: "ag-missing", artifact_id: "model-missing", model_title: "Model Missing", agent_id: "dima",
    agent_metrics: makeMetrics({
      actual_context_min_tokens: null, actual_context_median_tokens: null, actual_context_max_tokens: null,
      cold_prefill_tps: null, cold_ttft_s: null, warm_ttft_p50_ms: null, warm_ttft_p95_ms: null,
      cache_hit_rate: null, valid_tool_call_rate: null, decode_tps_median: null, decode_curve: [],
      wall_time_s: null, model_time_s: null, agent_overhead_s: null,
    }),
  });

  const hw = buildHardwareIndex([dimaEntry, codexEntry, missingEntry], [], []);
  const dimaRow = officialToRow(dimaEntry, hw);
  const codexRow = officialToRow(codexEntry, hw);
  const missingRow = officialToRow(missingEntry, hw);

  it("renders agent-interaction desktop columns, badges, decay, mobile grid, and missing dashes cleanly via BenchmarksTrackTable", () => {
    const dataset = buildUnifiedDataset({
      official: [dimaEntry, codexEntry, missingEntry],
      aggregates: [],
      submissions: [],
      artifactMeta: {},
    });
    const { entries } = selectTrackEntries(dataset, "agent", {
      ...defaultTrackViewState("agent"),
      sort: "cold_prefill",
      dir: "desc",
    });
    const html = renderToStaticMarkup(
      createElement(BenchmarksTrackTable, {
        track: "agent",
        entries,
        sort: { key: "cold_prefill", dir: "desc" },
        onSort: () => {},
        activeRunKey: null,
        onSelectEntry: () => {},
        comparedKeys: [],
        onToggleCompare: () => {},
        locale: "en",
      }),
    );
    expect(CJK_RE.test(html)).toBe(false);
    const $ = load(html);

    const headers = $("thead th").map((_, el) => $(el).text().trim()).get();
    expect(headers).toContain("Task / Tool");
    expect(headers).toContain("Context");
    expect(headers).toContain("Cold Prefill");
    expect(headers).toContain("Warm / KV");
    expect(headers).toContain("Decode");

    const bodyText = $("tbody").text();
    expect(bodyText).toContain("Dima");
    expect($('tbody img[src="/images/agents/dima.svg"][aria-hidden="true"]').length).toBeGreaterThanOrEqual(1);
    expect(bodyText).toContain("128K → 192K");
    expect(bodyText).toContain("200K");
    expect(bodyText).toContain("On target");
    expect(bodyText).toContain("1 compact");
    expect(bodyText).toContain("485");
    expect(bodyText).toContain("26.8s");
    expect(bodyText).toContain("820 ms");
    expect(bodyText).toContain("92.4%");
    expect(bodyText).toContain("95.5%");
    expect(bodyText).toContain("-25.0% vs 128K");
    expect(bodyText).toContain("Codex");
    expect($('tbody img[src="/images/agents/codex.svg"][aria-hidden="true"]').length).toBe(1);
    expect(bodyText).toContain("Bridge");
    expect(bodyText).toContain("96K → 128K");
    expect(bodyText).toContain("128K");
    expect(bodyText).toContain("Tool —");
    expect(bodyText).not.toMatch(/(?:Tool|Cache)\s*0/);

    const codexSameModel = makeOfficial({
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
    });
    const zhDataset = buildUnifiedDataset({
      official: [codexSameModel],
      aggregates: [],
      submissions: [],
      artifactMeta: {},
    });
    const zhEntries = selectTrackEntries(zhDataset, "agent", defaultTrackViewState("agent")).entries;
    const $zhFlat = load(
      renderToStaticMarkup(
        createElement(BenchmarksTrackTable, {
          track: "agent",
          entries: zhEntries,
          sort: { key: "cold_prefill", dir: "desc" },
          onSort: () => {},
          activeRunKey: null,
          onSelectEntry: () => {},
          comparedKeys: [],
          onToggleCompare: () => {},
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

  it("filters by agent and contextTier, sorts by all agent sort keys with nulls last, and roundtrips track URL state", () => {
    const all = [dimaRow, codexRow, missingRow];

    expect(
      filterRows(all, { ...NO_FILTERS, agent: "codex" }).map((r) => r.artifactId),
    ).toEqual(["model-codex"]);
    expect(
      filterRows(all, { ...NO_FILTERS, contextTier: "204800" }).map((r) => r.artifactId),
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

    const parsed = parseTrackViewState("agent", "agent=codex&ctx=204800&sort=warm_ttft&dir=asc");
    expect(parsed).toMatchObject({
      agent: "codex",
      contextTier: "204800",
      sort: "warm_ttft",
      dir: "asc",
    });
    expect(serializeTrackViewState("agent", parsed)).toBe(
      "agent=codex&ctx=204800&sort=warm_ttft&dir=asc",
    );
    expect(hasActiveTrackFilters("agent", parsed)).toBe(true);

    expect(parseTrackViewState("core", "sort=cold_prefill")).toMatchObject({
      sort: "pass_rate",
      dir: "desc",
    });
  });

  it("renders AgentInlineSummary on SubmissionCard in My Space", () => {
    const sub: MyBenchmarkSubmission = {
      id: 99, artifact_id: "model-qwen3-coder-30b-q4", engine: "llama-cpp", backend: "metal",
      suite: AGENT_INTERACTION_SUITE, bundle_version: "2.0.0", scorer_version: "phase2.v3",
      reasoning_mode: "off", speed_metric: "decode_tps", speed_tps: 42.3, passed: 9, total: 10, pass_rate: 0.9,
      peak_mem_bytes: 28_000_000_000, peak_gpu_mem_bytes: null, decode_tps: 42.3, output_tps: null,
      latency_p50_ms: 820, latency_p95_ms: 1450, context_size: 204800,
      hardware_label: "Apple M4 Max 128GB", hardware_class: "apple-m4-max-128g",
      binding_confidence: "catalog_matched", visibility: "public", note: "", note_updated_at: null,
      status: "approved", reject_reason: null, reviewed_at: "2026-12-20T00:00:00Z",
      created_at: "2026-12-20T00:00:00Z", agent_id: "dima", agent_metrics: makeMetrics(),
    };
    const cardHtml = renderToStaticMarkup(
      createElement(SubmissionCard, { item: sub, onUpdated: () => {}, onDeleted: () => {}, locale: "en" }),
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
      id: "ag-pi", artifact_id: "model-pi", model_title: "Model Pi", agent_id: "pi",
      agent_metrics: makeMetrics({ agent_id: "pi", agent_version: "0.7.0", cold_prefill_tps: 530 }),
    });
    const dshEntry = makeOfficial({
      id: "ag-dsh", artifact_id: "model-dsh", model_title: "Model DSH", agent_id: "dsh",
      agent_metrics: makeMetrics({ agent_id: "dsh", agent_version: "0.3.1", cold_prefill_tps: 510 }),
    });
    const extEntry1 = makeOfficial({
      id: "ag-ext-1", artifact_id: "model-ext-1", model_title: "Model Ext 1", agent_id: "ext-agent",
      agent_metrics: makeMetrics({ agent_id: "ext-agent", agent_version: "2.0.0", protocol_mode: "responses_to_chat_bridge", cold_prefill_tps: 550 }),
    });
    const extEntry2 = makeOfficial({
      id: "ag-ext-2", artifact_id: "model-ext-2", model_title: "Model Ext 2", agent_id: "ext-agent",
      agent_metrics: makeMetrics({ agent_id: "ext-agent", agent_version: "2.1.0", cold_prefill_tps: 495 }),
    });

    const dynHw = buildHardwareIndex([piEntry, dshEntry, extEntry1, extEntry2], [], []);
    const dynRows = [piEntry, dshEntry, extEntry1, extEntry2].map((e) => officialToRow(e, dynHw));
    const dynDataset = buildUnifiedDataset({
      official: [piEntry, dshEntry, extEntry1, extEntry2], aggregates: [], submissions: [], artifactMeta: {},
    });
    const dynEntries = selectTrackEntries(dynDataset, "agent", {
      ...defaultTrackViewState("agent"), sort: "cold_prefill", dir: "desc",
    }).entries;

    const tableHtml = renderToStaticMarkup(
      createElement(BenchmarksTrackTable, {
        track: "agent", entries: dynEntries, sort: { key: "cold_prefill", dir: "desc" },
        onSort: () => {}, activeRunKey: null, onSelectEntry: () => {},
        comparedKeys: [], onToggleCompare: () => {}, locale: "en",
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
    expect([$table('tbody img[src^="/images/agents/"]').length, $table("tbody .engine-logo__img").length]).toEqual([2, 4]);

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

    expect(filterRows(dynRows, { ...NO_FILTERS, agent: "pi" }).map((r) => r.artifactId)).toEqual([
      "model-pi",
    ]);
    expect(filterRows(dynRows, { ...NO_FILTERS, agent: "dsh" }).map((r) => r.artifactId)).toEqual([
      "model-dsh",
    ]);
    expect(
      filterRows(dynRows, { ...NO_FILTERS, agent: "ext-agent" }).map((r) => r.artifactId),
    ).toEqual(["model-ext-1", "model-ext-2"]);
    expect(filterRows(dynRows, { ...NO_FILTERS, query: "ext-agent" }).length).toBe(2);
    expect(filterRows(dynRows, { ...NO_FILTERS, query: "DSH" }).map((r) => r.artifactId)).toEqual([
      "model-dsh",
    ]);

    for (const [raw, normalized] of [
      ["pi", "pi"],
      ["DSH", "dsh"],
      ["ext-agent", "ext-agent"],
    ] as const) {
      const parsed = parseTrackViewState("agent", `agent=${raw}`);
      expect(parsed.agent).toBe(normalized);
      expect(serializeTrackViewState("agent", parsed)).toBe(`agent=${normalized}`);
    }
  });

  it("renders neutral partial-pass for task_failed with passed > 0 while showing red errors for 0/N and execution failures", () => {
    const partialRow = officialToRow(makeOfficial({
      id: "ag-partial", artifact_id: "model-partial", passed: 10, total: 12, pass_rate: 10 / 12,
      agent_metrics: makeMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: "task_failed" }),
    }), hw);
    const partialAggRow = { ...partialRow, key: "agg-partial", passed: null, total: null, passRate: 0.8333 };
    const zeroFailRow = officialToRow(makeOfficial({
      id: "ag-zero", artifact_id: "model-zero", passed: 0, total: 12, pass_rate: 0,
      agent_metrics: makeMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: "task_failed" }),
    }), hw);
    const timeoutRow = officialToRow(makeOfficial({
      id: "ag-timeout", artifact_id: "model-timeout", passed: 10, total: 12, pass_rate: 10 / 12,
      agent_metrics: makeMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: "timeout" }),
    }), hw);

    for (const row of [partialRow, partialAggRow]) {
      const htmlEn = renderToStaticMarkup(createElement(AgentTaskStabilityCell, { row, locale: "en" }));
      const htmlZh = renderToStaticMarkup(createElement(AgentTaskStabilityCell, { row, locale: "zh" }));
      expect(htmlEn).toContain("83.3%");
      expect(htmlEn).not.toContain("Task failed");
      expect(htmlEn).not.toContain("text-red");
      expect(htmlZh).not.toContain("任务未通过");
      expect(htmlZh).not.toContain("text-red");
      const mobEn = renderToStaticMarkup(createElement(AgentMobileGrid, { row, locale: "en" }));
      expect(mobEn).not.toContain("Task failed");
      expect(mobEn).not.toContain("text-red");
    }
    expect(renderToStaticMarkup(createElement(AgentTaskStabilityCell, { row: partialRow, locale: "en" }))).toContain("10/12");

    const zeroEn = renderToStaticMarkup(createElement(AgentTaskStabilityCell, { row: zeroFailRow, locale: "en" }));
    const zeroZh = renderToStaticMarkup(createElement(AgentTaskStabilityCell, { row: zeroFailRow, locale: "zh" }));
    expect(zeroEn).toContain("Task failed");
    expect(zeroEn).toContain("text-red");
    expect(zeroZh).toContain("任务未通过");
    expect(renderToStaticMarkup(createElement(AgentMobileGrid, { row: zeroFailRow, locale: "en" }))).toContain("Task failed");

    const timeoutEn = renderToStaticMarkup(createElement(AgentTaskStabilityCell, { row: timeoutRow, locale: "en" }));
    const timeoutZh = renderToStaticMarkup(createElement(AgentTaskStabilityCell, { row: timeoutRow, locale: "zh" }));
    expect(timeoutEn).toContain("Timeout");
    expect(timeoutEn).toContain("text-red");
    expect(timeoutZh).toContain("超时");
    expect(renderToStaticMarkup(createElement(AgentMobileGrid, { row: timeoutRow, locale: "en" }))).toContain("Timeout");
  });

  it("supports scenario display names, scenario facet filtering, URL state, and pass_rate sorting on the agent track", () => {
    expect(AGENT_SORT_KEYS).toContain("pass_rate");
    expect(KNOWN_AGENT_SCENARIOS.map((s) => s.id)).toEqual(["agent-radix-kv-v2"]);
    expect([formatScenarioName("agent-radix-kv-v2", "en"), formatScenarioShortName("agent-radix-kv-v2", "en")]).toEqual(["Radix KV & Preemptive Scheduler v2", "Radix KV v2"]);
    expect([formatScenarioName("agent-radix-kv-v2", "zh"), formatScenarioShortName("agent-radix-kv-v2", "zh")]).toEqual(["Radix KV 缓存与抢占调度 v2", "Radix KV v2"]);
    expect([formatScenarioName("custom-v3", "en"), formatScenarioName("toString", "en")]).toEqual(["custom-v3", "toString"]);

    const altScenRow = officialToRow(makeOfficial({
      id: "ag-alt", artifact_id: "model-alt", passed: 5, total: 5, pass_rate: 1.0,
      agent_metrics: makeMetrics({ scenario_id: "agent-scheduler-v2" }),
    }), hw);
    const v2HiRow = officialToRow(makeOfficial({
      id: "ag-v2-hi", artifact_id: "model-v2-hi", passed: 11, total: 12, pass_rate: 11 / 12,
      agent_metrics: makeMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: "task_failed" }),
    }), hw);
    const v2LoRow = officialToRow(makeOfficial({
      id: "ag-v2-lo", artifact_id: "model-v2-lo", passed: 6, total: 12, pass_rate: 0.5,
      agent_metrics: makeMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: "task_failed" }),
    }), hw);
    const v2NullRow = officialToRow(makeOfficial({
      id: "ag-v2-null", artifact_id: "model-v2-null", passed: null, total: null, pass_rate: null,
      agent_metrics: makeMetrics({ scenario_id: "agent-radix-kv-v2" }),
    }), hw);
    const scenRows = [v2LoRow, altScenRow, v2NullRow, v2HiRow];

    expect(scenarioFacetOptions(scenRows, "en")).toEqual([
      { key: "agent-radix-kv-v2", label: "Radix KV & Preemptive Scheduler v2", count: 3 },
      { key: "agent-scheduler-v2", label: "agent-scheduler-v2", count: 1 },
    ]);
    expect(scenarioFacetOptions([altScenRow], "zh", true)).toEqual([
      { key: "agent-radix-kv-v2", label: "Radix KV 缓存与抢占调度 v2", count: 0 },
      { key: "agent-scheduler-v2", label: "agent-scheduler-v2", count: 1 },
    ]);
    expect(scenarioFacetOptions([], "zh", true).map((o) => o.key)).toEqual(["agent-radix-kv-v2"]);

    expect(filterRows(scenRows, { ...NO_FILTERS, scenario: "agent-radix-kv-v2" }).map((r) => r.artifactId)).toEqual([
      "model-v2-lo", "model-v2-null", "model-v2-hi",
    ]);
    expect(filterRows(scenRows, { ...NO_FILTERS, scenario: "agent-scheduler-v2" }).map((r) => r.artifactId)).toEqual(["model-alt"]);
    expect(filterRows(scenRows, { ...NO_FILTERS, query: "抢占调度" }).map((r) => r.artifactId)).toEqual([
      "model-v2-lo", "model-v2-null", "model-v2-hi",
    ]);

    expect(sortRows(scenRows, { key: "pass_rate", dir: "desc" }).map((r) => r.artifactId)).toEqual([
      "model-alt", "model-v2-hi", "model-v2-lo", "model-v2-null",
    ]);
    expect(sortRows(scenRows, { key: "pass_rate", dir: "asc" }).map((r) => r.artifactId)).toEqual([
      "model-v2-lo", "model-v2-hi", "model-alt", "model-v2-null",
    ]);

    const parsedScen = parseTrackViewState("agent", "scenario=agent-radix-kv-v2&sort=pass_rate&dir=desc");
    expect(parsedScen.scenario).toBe("agent-radix-kv-v2");
    expect(serializeTrackViewState("agent", parsedScen)).toBe("scenario=agent-radix-kv-v2");
    expect(hasActiveTrackFilters("agent", parsedScen)).toBe(true);

    const controlsEn = load(renderToStaticMarkup(createElement(BenchmarksTrackControls, {
      track: "agent", state: parsedScen, onChange: () => {}, onReset: () => {},
      hardwareOptions: [], engineOptions: [], quantOptions: [],
      scenarioOptions: scenarioFacetOptions(scenRows, "en", true), isCapabilityMode: true, locale: "en",
    })));
    expect(controlsEn('[data-scenario-filter="true"]').text()).toContain("Radix KV & Preemptive Scheduler v2 (3)");
    expect(controlsEn('[data-mobile-sort-bar="true"] option[value="pass_rate"]').text()).toBe("Task Pass Rate");

    const controlsZh = load(renderToStaticMarkup(createElement(BenchmarksTrackControls, {
      track: "agent", state: parsedScen, onChange: () => {}, onReset: () => {},
      hardwareOptions: [], engineOptions: [], quantOptions: [],
      scenarioOptions: scenarioFacetOptions(scenRows, "zh", true), isCapabilityMode: true, locale: "zh",
    })));
    expect(controlsZh('[data-scenario-filter="true"]').text()).toContain("Radix KV 缓存与抢占调度 v2 (3)");
    expect(controlsZh('[data-mobile-sort-bar="true"] option[value="pass_rate"]').text()).toBe("编码任务通过率");

    const mV2Fail = makeMetrics({ scenario_id: "agent-radix-kv-v2", completion_status: "task_failed" });
    const detailZh = renderToStaticMarkup(createElement(AgentRowDetailSection, { metrics: mV2Fail, taskOutcome: { passed: 10, total: 12, passRate: 10 / 12 }, locale: "zh" }));
    expect(detailZh).toContain("Radix KV 缓存与抢占调度 v2 · 200K");
    expect(detailZh).toContain("部分通过");
    expect(detailZh).toContain("10/12 · 83.3%");
    expect(detailZh).not.toContain("text-red");
    const detailEnPartial = renderToStaticMarkup(createElement(AgentRowDetailSection, { metrics: mV2Fail, taskOutcome: { passed: 10, total: 12, passRate: 10 / 12 }, locale: "en" }));
    expect(detailEnPartial).toContain("Partial pass");
    expect(detailEnPartial).toContain("10/12 · 83.3%");
    expect(detailEnPartial).not.toContain("text-red");
    const detailEnZero = renderToStaticMarkup(createElement(AgentRowDetailSection, { metrics: mV2Fail, taskOutcome: { passed: 0, total: 12, passRate: 0 }, locale: "en" }));
    expect(detailEnZero).toContain("Task failed");
    expect(detailEnZero).toContain("0/12 · 0.0%");
    expect(detailEnZero).toContain("text-red");
  });
});

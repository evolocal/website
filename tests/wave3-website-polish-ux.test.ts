import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: () => {},
    replace: () => {},
    prefetch: () => {},
  }),
  usePathname: () => "/directory",
  useSearchParams: () => new URLSearchParams(),
}));

import { BenchmarksDossierDrawer } from "@/components/site/benchmarks-dossier-drawer";
import {
  BenchmarksSubmissionsList,
  parseSubmissionsState,
  serializeSubmissionsState,
} from "@/components/site/benchmarks-submissions-list";
import {
  COMMUNITY_SPOTLIGHT_FALLBACK,
  CommunityToolSpotlight,
} from "@/components/site/community-tool-spotlight";
import { SubmissionCard } from "@/components/site/my-submission-card";
import { toPelicanLightboxItem } from "@/components/site/pelican-gallery-card";
import {
  filterPelicanArtworks,
  parseArtworkUrlId,
  resolveLightboxRows,
} from "@/components/site/pelican-gallery-helpers";
import {
  shouldShowDirectorySpotlight,
  StaticDirectoryView,
} from "@/components/site/static-directory-view";
import { hasVisibleToolMatch } from "@/components/site/tool-row";
import { UserSpaceSubmissions } from "@/components/site/user-space-submissions";
import { LightboxDialog } from "@/components/ui/lightbox-dialog";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import {
  buildHardwareIndex,
  submissionToRow,
} from "@/modules/community/benchmark-rows";
import { submissionRowToUnified } from "@/modules/community/benchmark-unified";
import type {
  MyBenchmarkSubmission,
  PublicBenchmarkSubmission,
  PublicBenchmarkSvg,
} from "@/modules/community/contracts";
import type { CatalogArtifactMeta } from "@/modules/community/official-catalog";
import { parseToolFilters } from "@/modules/content/filters";
import type { ToolFacets } from "@/modules/content/queries";
import {
  buildTsqueryFromGroups,
  queryTokenGroups,
  toSearchField,
  tokenize,
} from "@/modules/search/tokenize";
import { queryStaticTools } from "@/modules/static/client-query";
import type { StaticToolRecord } from "@/modules/static/types";

const SAMPLE_META: CatalogArtifactMeta = {
  title: "Qwen3 32B",
  quantization: "Q4_K_M",
  model_publisher: "Qwen",
  artifact_publisher: "bartowski",
  sources: [],
};

function makeMySubmission(overrides: Partial<MyBenchmarkSubmission> = {}): MyBenchmarkSubmission {
  return {
    id: 42,
    artifact_id: "qwen3-32b-q4_k_m",
    model_title: null,
    model_quantization: null,
    model_publisher: null,
    engine: "llama-cpp",
    backend: "metal",
    suite: "zh-core",
    bundle_version: "3.1.0",
    scorer_version: "phase2.v3",
    reasoning_mode: "off",
    speed_metric: "decode_tps",
    speed_tps: 44.5,
    passed: 108,
    total: 120,
    pass_rate: 0.9,
    peak_mem_bytes: 21_000_000_000,
    peak_gpu_mem_bytes: null,
    decode_tps: 44.5,
    output_tps: null,
    latency_p50_ms: 900,
    latency_p95_ms: 1600,
    context_size: 8192,
    hardware_label: "Apple M4 Max 64GB",
    hardware_class: "apple-m4-max-64g",
    binding_confidence: "catalog_matched",
    visibility: "public",
    note: "Plugged in",
    note_updated_at: null,
    status: "approved",
    reject_reason: null,
    reviewed_at: "2026-12-01T00:00:00Z",
    created_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

function makePublicSubmission(
  overrides: Partial<PublicBenchmarkSubmission> = {},
): PublicBenchmarkSubmission {
  return {
    id: 101,
    artifact_id: "qwen3-32b-q4_k_m",
    model_title: "Qwen3 32B",
    model_quantization: "Q4_K_M",
    model_publisher: "Qwen",
    engine: "llama-cpp",
    backend: "metal",
    suite: "zh-core",
    bundle_version: "3.1.0",
    scorer_version: "phase2.v3",
    reasoning_mode: "off",
    speed_metric: "decode_tps",
    speed_tps: 46.2,
    passed: 112,
    total: 120,
    pass_rate: 0.9333,
    peak_mem_bytes: 20_500_000_000,
    peak_gpu_mem_bytes: null,
    decode_tps: 46.2,
    output_tps: null,
    latency_p50_ms: 850,
    latency_p95_ms: 1400,
    context_size: 8192,
    hardware_label: "Apple M4 Max 64GB",
    hardware_class: "apple-m4-max-64g",
    visibility: "public",
    submitter_login: "alice",
    submitter_avatar_url: null,
    verified_at: "2026-12-10T00:00:00Z",
    created_at: "2026-12-10T00:00:00Z",
    ...overrides,
  };
}

function makePelicanRow(overrides: Partial<PublicBenchmarkSvg> = {}): PublicBenchmarkSvg {
  return {
    submission_id: 105,
    case_id: "svg-pelican-01",
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="20"/></svg>',
    artifact_id: "qwen3-32b-q4_k_m",
    model_title: "Qwen3 32B",
    model_quantization: "Q4_K_M",
    model_publisher: "Qwen",
    engine: "mlx-lm",
    backend: "metal",
    bundle_version: "1.0.0",
    reasoning_mode: "off",
    speed_metric: "decode_tps",
    speed_tps: 51.0,
    hardware_label: "Apple M4 Max 64GB",
    hardware_class: "apple-m4-max-64g",
    submitter_login: "alice",
    submitter_avatar_url: null,
    verified_at: "2026-12-12T00:00:00Z",
    ...overrides,
  };
}

describe("Wave 3 Module 1 — /me & /u readable titles and rejected immutability", () => {
  it("displays readable model titles on SubmissionCard and falls back to artifact_id when unknown", () => {
    const $withMeta = load(
      renderToStaticMarkup(
        createElement(SubmissionCard, {
          item: makeMySubmission(),
          meta: SAMPLE_META,
          onUpdated: () => {},
          onDeleted: () => {},
          locale: "en",
        }),
      ),
    );
    expect($withMeta("h3").text()).toContain("Qwen3 32B");
    expect($withMeta("h3").text()).not.toBe("qwen3-32b-q4_k_m");

    const $withField = load(
      renderToStaticMarkup(
        createElement(SubmissionCard, {
          item: makeMySubmission({ model_title: "Gemma 3 27B", artifact_id: "gemma3-27b-q8" }),
          onUpdated: () => {},
          onDeleted: () => {},
          locale: "zh",
        }),
      ),
    );
    expect($withField("h3").text()).toContain("Gemma 3 27B");

    const $fallback = load(
      renderToStaticMarkup(
        createElement(SubmissionCard, {
          item: makeMySubmission({ artifact_id: "custom-local-gguf" }),
          onUpdated: () => {},
          onDeleted: () => {},
          locale: "en",
        }),
      ),
    );
    expect($fallback("h3").text()).toContain("custom-local-gguf");
  });

  it("hides attribution and note editing controls for rejected submissions while preserving them for approved ones", () => {
    for (const locale of ["en", "zh"] as const) {
      const $rejected = load(
        renderToStaticMarkup(
          createElement(SubmissionCard, {
            item: makeMySubmission({
              status: "rejected",
              reject_reason: "Corrupted manifest",
            }),
            meta: SAMPLE_META,
            onUpdated: () => {},
            onDeleted: () => {},
            locale,
          }),
        ),
      );
      expect($rejected('[data-submission-locked="rejected"]')).toHaveLength(1);
      expect($rejected('button[aria-expanded]')).toHaveLength(0);
      expect($rejected('[aria-label="Attribution"], [aria-label="署名偏好"]')).toHaveLength(0);

      const $approved = load(
        renderToStaticMarkup(
          createElement(SubmissionCard, {
            item: makeMySubmission({ status: "approved" }),
            meta: SAMPLE_META,
            onUpdated: () => {},
            onDeleted: () => {},
            locale,
          }),
        ),
      );
      expect($approved('[data-submission-locked="rejected"]')).toHaveLength(0);
      expect($approved('[aria-label="Attribution"], [aria-label="署名偏好"]')).toHaveLength(1);
      expect($approved("button").text()).toMatch(/Edit note|编辑备注/);
    }
  });

  it("renders readable model titles on /u public profile submissions table and mobile list", () => {
    const known = makePublicSubmission({ artifact_id: "qwen3-32b-q4_k_m", model_title: null });
    const unknown = makePublicSubmission({
      id: 102,
      artifact_id: "unmatched-custom-gguf",
      model_title: null,
      model_quantization: null,
    });
    const $ = load(
      renderToStaticMarkup(
        createElement(UserSpaceSubmissions, {
          submissions: [known, unknown],
          artifactMeta: { "qwen3-32b-q4_k_m": SAMPLE_META },
          locale: "en",
        }),
      ),
    );
    expect($("tbody tr").first().find("td").first().text()).toContain("Qwen3 32B");
    expect($("tbody tr").eq(1).find("td").first().text()).toContain("unmatched-custom-gguf");
    expect($("ul li").first().text()).toContain("Qwen3 32B");
  });
});

describe("Wave 3 Module 1 — Directory Spotlight scope & C++ search tokenizer", () => {
  it("shows Directory Spotlight only on default unfiltered page 1 view", () => {
    expect(shouldShowDirectorySpotlight(parseToolFilters({}))).toBe(true);
    expect(shouldShowDirectorySpotlight(parseToolFilters({ q: "ollama" }))).toBe(false);
    expect(shouldShowDirectorySpotlight(parseToolFilters({ category: "inference" }))).toBe(false);
    expect(shouldShowDirectorySpotlight(parseToolFilters({ page: "2" }))).toBe(false);

    const facets: ToolFacets = {
      total: 1,
      categories: { inference: 1 },
      platforms: { macos: 0, windows: 0, linux: 1, web: 0, docker: 0, ios: 0, android: 0 },
      pricing: { open: 1, free: 0, freemium: 0, paid: 0 },
      hardware: { none: 0, cpu: 1, gpu: 0, "high-end": 0 },
      open: 1,
    };
    const spotlightEl = createElement(CommunityToolSpotlight, {
      tool: COMMUNITY_SPOTLIGHT_FALLBACK,
      locale: "en",
    });

    const $default = load(
      renderToStaticMarkup(
        createElement(StaticDirectoryView, {
          initialItems: [],
          initialTotal: 0,
          initialFacets: facets,
          spotlight: spotlightEl,
          locale: "en",
        }),
      ),
    );
    expect($default('section[aria-label="Featured community open-source project"]')).toHaveLength(1);

    const $searched = load(
      renderToStaticMarkup(
        createElement(StaticDirectoryView, {
          initialItems: [],
          initialTotal: 0,
          initialFacets: facets,
          spotlight: spotlightEl,
          initialQueryString: "q=llama",
          locale: "en",
        }),
      ),
    );
    expect($searched('section[aria-label="Featured community open-source project"]')).toHaveLength(0);

    const $page2 = load(
      renderToStaticMarkup(
        createElement(StaticDirectoryView, {
          initialItems: [],
          initialTotal: 0,
          initialFacets: facets,
          spotlight: spotlightEl,
          initialQueryString: "page=2",
          locale: "en",
        }),
      ),
    );
    expect($page2('section[aria-label="Featured community open-source project"]')).toHaveLength(0);
  });

  it("tokenizes C++ into searchable cpp token for both indexing and queries", () => {
    expect(tokenize("C++")).toEqual(["cpp"]);
    expect(queryTokenGroups("C++")).toEqual([["cpp"]]);
    expect(buildTsqueryFromGroups(queryTokenGroups("C++"))).toBe("cpp:*");
    expect(tokenize("加载 GGUF 模型的 C/C++ 推理引擎")).toContain("cpp");
    expect(tokenize("纯C++推理引擎")).toContain("cpp");

    const catalog: StaticToolRecord[] = [
      {
        slug: "llama-cpp",
        name: "llama.cpp",
        tagline: "加载 GGUF 模型的 C/C++ 推理引擎",
        category: "inference",
        platforms: ["macos", "windows", "linux"],
        license: "MIT",
        isOpenSource: true,
        pricing: "open",
        hardware: "cpu",
        stars: 80_000,
        featured: true,
        verifiedAt: "2026-12-01T00:00:00Z",
        searchTitle: toSearchField("llama.cpp", "加载 GGUF 模型的 C/C++ 推理引擎"),
        searchBody: toSearchField("GGUF C/C++ inference engine"),
      },
      {
        slug: "mlx",
        name: "MLX",
        tagline: "Apple Silicon 数组框架",
        category: "inference",
        platforms: ["macos"],
        license: "MIT",
        isOpenSource: true,
        pricing: "open",
        hardware: "gpu",
        stars: 25_000,
        featured: false,
        verifiedAt: "2026-12-01T00:00:00Z",
        searchTitle: toSearchField("MLX", "Apple Silicon 数组框架"),
        searchBody: toSearchField("提供 Python、C++、C、Swift 接口"),
      },
    ];

    const res = queryStaticTools(catalog, parseToolFilters({ q: "C++" }));
    expect(res.total).toBe(2);
    expect(res.items.map((item) => item.slug).sort()).toEqual(["llama-cpp", "mlx"]);
    expect(hasVisibleToolMatch(res.items[0]!, "C++", "zh")).toBe(true);
  });
});

describe("Wave 3 Module 1 — /benchmarks/submissions Dossier & Pelican Gallery polish", () => {
  it("supports clickable rows and Dossier drawer state on /benchmarks/submissions", () => {
    const parsed = parseSubmissionsState("suite=zh-core&run=submission%3A101");
    expect(parsed.runKey).toBe("submission:101");
    expect(serializeSubmissionsState(parsed)).toContain("run=submission%3A101");

    const sub = makePublicSubmission();
    const hw = buildHardwareIndex([], [sub], []);
    const row = submissionToRow(sub, SAMPLE_META, hw);

    const $list = load(
      renderToStaticMarkup(
        createElement(BenchmarksSubmissionsList, {
          rows: [row],
          dimmed: false,
          activeRowKey: row.key,
          onSelectRow: () => {},
          onBeforeNavigate: () => {},
          locale: "en",
        }),
      ),
    );
    const desktopRow = $list(`tbody tr[data-submission-row="${row.key}"]`);
    expect(desktopRow.attr("tabindex")).toBe("0");
    expect(desktopRow.attr("data-selected")).toBe("true");
    expect(desktopRow.text()).toContain("Qwen3 32B");

    const unified = submissionRowToUnified(row);
    const $drawer = load(
      renderToStaticMarkup(
        createElement(BenchmarksDossierDrawer, {
          row: unified,
          onClose: () => {},
          isCompared: false,
          onToggleCompare: () => {},
          locale: "en",
        }),
      ),
    );
    expect($drawer("h2").text()).toContain("Qwen3 32B");
    expect($drawer.text()).toContain("Verified");
    expect($drawer.text()).not.toContain("Add to compare");
    expect($drawer('a[href="/benchmarks/models?id=qwen3-32b-q4_k_m"]')).toHaveLength(1);
  });

  it("supports Pelican Gallery search filtering, artwork URL ID parsing, and Copy SVG in Lightbox", () => {
    const r1 = makePelicanRow();
    const r2 = makePelicanRow({
      submission_id: 202,
      case_id: "svg-pelican-01",
      artifact_id: "gemma3-27b-q4",
      model_title: "Gemma 3 27B",
      model_publisher: "Google",
      engine: "llama-cpp",
      hardware_label: "NVIDIA RTX 4090 24GB",
      hardware_class: "nvidia-rtx-4090-24g",
      submitter_login: "bob",
    });

    const metaOf = (row: PublicBenchmarkSvg) =>
      row.artifact_id === "qwen3-32b-q4_k_m" ? SAMPLE_META : undefined;

    expect(filterPelicanArtworks([r1, r2], "qwen m4", metaOf)).toEqual([r1]);
    expect(filterPelicanArtworks([r1, r2], "4090 llama-cpp", metaOf)).toEqual([r2]);
    expect(filterPelicanArtworks([r1, r2], "bob", metaOf)).toEqual([r2]);
    expect(filterPelicanArtworks([r1, r2], "", metaOf)).toEqual([r1, r2]);
    expect(resolveLightboxRows([r2], r1)).toEqual([r1, r2]);
    expect(resolveLightboxRows([r2, r1], r1)).toEqual([r1, r2]);

    expect(parseArtworkUrlId("105-svg-pelican-01")).toEqual({
      submissionId: 105,
      caseId: "svg-pelican-01",
    });
    expect(parseArtworkUrlId("105:svg-pelican-01")).toEqual({
      submissionId: 105,
      caseId: "svg-pelican-01",
    });
    expect(parseArtworkUrlId("not-a-valid-id")).toBeNull();

    const enMessages = getBenchmarksMessages("en");
    const zhMessages = getBenchmarksMessages("zh");
    const itemEn = toPelicanLightboxItem(r1, SAMPLE_META, enMessages);
    const itemZh = toPelicanLightboxItem(r1, SAMPLE_META, zhMessages);
    expect(itemEn.copyText).toBe(r1.svg);

    const $lbEn = load(
      renderToStaticMarkup(
        createElement(LightboxDialog, {
          items: [itemEn],
          initialIndex: 0,
          locale: "en",
          onClose: () => {},
        }),
      ),
    );
    expect($lbEn('[data-copy-svg="true"]')).toHaveLength(1);
    expect($lbEn('[data-copy-svg="true"]').attr("aria-label")).toContain("Copy SVG");

    const $lbZh = load(
      renderToStaticMarkup(
        createElement(LightboxDialog, {
          items: [itemZh],
          initialIndex: 0,
          locale: "zh",
          onClose: () => {},
        }),
      ),
    );
    expect($lbZh('[data-copy-svg="true"]')).toHaveLength(1);
    expect($lbZh('[data-copy-svg="true"]').attr("aria-label")).toContain("复制 SVG");
  });
});

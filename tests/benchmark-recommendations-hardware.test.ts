import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { BenchmarksOverviewHero } from "@/components/site/benchmarks-overview-hero";
import {
  buildBenchmarkOverview,
  buildHardwareProfiles,
} from "@/modules/community/benchmark-entities";
import {
  classifyHardware,
  effectiveModelFootprintGb,
  matchesMemoryBucket,
  memoryBucketCeilingGb,
  type HardwareMemoryBucket,
} from "@/modules/community/benchmark-hardware-taxonomy";
import { filterQualityFloorRows } from "@/modules/community/benchmark-quality-floor";
import {
  normalizeModelFamilyKey,
  selectParetoRecommendations,
  type ParetoRecommendation,
} from "@/modules/community/benchmark-recommendations";
import { buildUnifiedDataset } from "@/modules/community/benchmark-unified";
import {
  parseOfficialCatalogData,
  parseOfficialCatalogMeta,
} from "@/modules/community/official-catalog";

import { official } from "./benchmark-test-fixtures";

const GIB = 1024 ** 3;
const SIBLING_MODELS_DIR = path.resolve(process.cwd(), "..", "inferyard-2", "models");

function loadSiblingCatalogBundle(): Record<string, unknown> {
  const catalog = JSON.parse(readFileSync(path.join(SIBLING_MODELS_DIR, "catalog.json"), "utf8"));
  const evidenceDir = path.join(SIBLING_MODELS_DIR, "evidence");
  const evidence: Record<string, unknown[]> = {};
  for (const name of readdirSync(evidenceDir)) {
    if (!name.endsWith(".json")) continue;
    const doc = JSON.parse(readFileSync(path.join(evidenceDir, name), "utf8")) as {
      artifact_id?: string;
      entries?: unknown[];
    };
    if (doc.artifact_id && Array.isArray(doc.entries)) {
      evidence[doc.artifact_id] = doc.entries;
    }
  }
  return { catalog, evidence };
}

function assertValid3DFrontier(frontier: readonly ParetoRecommendation[], floor: number) {
  for (const pt of frontier) {
    expect(pt.passRate).toBeGreaterThanOrEqual(floor - 1e-9);
    expect(pt.speed).toBeGreaterThan(0);
  }
  for (let i = 0; i < frontier.length; i += 1) {
    const a = frontier[i]!;
    for (let j = 0; j < frontier.length; j += 1) {
      if (i === j) continue;
      const b = frontier[j]!;
      const memA = a.footprintGb ?? Infinity;
      const memB = b.footprintGb ?? Infinity;
      const aDominatesB =
        a.passRate >= b.passRate - 1e-9 &&
        a.speed >= b.speed - 1e-9 &&
        memA <= memB + 1e-9 &&
        (a.passRate > b.passRate + 1e-9 || a.speed > b.speed + 1e-9 || memA < memB - 1e-9);
      expect(aDominatesB).toBe(false);
    }
  }
}

describe("hardware-adaptive memory bucketing and 3D Pareto frontier recommendations", () => {
  it("guards against under-reported Metal/Splash RSS using catalog download_bytes", () => {
    const mac = classifyHardware("apple-m5-pro-64gb", "Apple M5 Pro 64GB");
    const qwen35bMeta = { download_bytes: 30 * GIB, estimated_mem_bytes: 33 * GIB };
    const muse30bMeta = { download_bytes: 18 * GIB, estimated_mem_bytes: 20 * GIB };
    const qwen9bMeta = { download_bytes: 5.2 * GIB, estimated_mem_bytes: 6.2 * GIB };

    expect(effectiveModelFootprintGb(2.8 * GIB, null, mac.accelerator, qwen35bMeta)).toBeCloseTo(33, 1);
    expect(matchesMemoryBucket(mac, 2.8 * GIB, null, "le8", qwen35bMeta)).toBe(false);
    expect(matchesMemoryBucket(mac, 2.8 * GIB, null, "le16", qwen35bMeta)).toBe(false);
    expect(matchesMemoryBucket(mac, 2.8 * GIB, null, "le24", qwen35bMeta)).toBe(false);
    expect(matchesMemoryBucket(mac, 2.8 * GIB, null, "le48", qwen35bMeta)).toBe(true);
    expect(matchesMemoryBucket(mac, 2.8 * GIB, null, "le64", qwen35bMeta)).toBe(true);

    expect(matchesMemoryBucket(mac, 3.8 * GIB, null, "le16", muse30bMeta)).toBe(false);
    expect(matchesMemoryBucket(mac, 3.8 * GIB, null, "le24", muse30bMeta)).toBe(false);
    expect(matchesMemoryBucket(mac, 3.8 * GIB, null, "le48", muse30bMeta)).toBe(true);

    expect(matchesMemoryBucket(mac, 5.5 * GIB, null, "le8", qwen9bMeta)).toBe(false);
    expect(matchesMemoryBucket(mac, 5.5 * GIB, null, "le16", qwen9bMeta)).toBe(true);
    expect(effectiveModelFootprintGb(5.5 * GIB, null, mac.accelerator, qwen9bMeta)).toBeCloseTo(6.2, 1);

    expect(matchesMemoryBucket(mac, 14.5 * GIB, null, "le16")).toBe(false);
    expect(matchesMemoryBucket(mac, 14.5 * GIB, null, "le24")).toBe(true);
    expect(matchesMemoryBucket(mac, 12 * GIB, null, "le16")).toBe(true);
    expect(matchesMemoryBucket(mac, 5.5 * GIB, null, "le8")).toBe(true);
  });

  it("extracts artifact download_bytes and profile estimated_mem_bytes into metadata", () => {
    const meta = parseOfficialCatalogMeta({
      catalog: {
        models: [
          {
            id: "qwen4-35b-a3b",
            title: "Qwen4-35B-A3B",
            publisher: "Qwen",
            artifacts: [
              {
                id: "model-qwen4-35b-a3b-ud-iq4xs",
                quantization: "UD-IQ4_XS",
                download_bytes: 32 * GIB,
                profiles: [
                  { engine: "llama-cpp", estimated_mem_bytes: 35 * GIB },
                  { engine: "splash", estimated_mem_bytes: 31 * GIB },
                ],
              },
              {
                id: "model-minimal-meta",
                quantization: "Q4_K_M",
              },
            ],
          },
        ],
      },
      evidence: {},
    });
    expect(meta["model-qwen4-35b-a3b-ud-iq4xs"]?.download_bytes).toBe(32 * GIB);
    expect(meta["model-qwen4-35b-a3b-ud-iq4xs"]?.estimated_mem_bytes).toBe(31 * GIB);
    expect(meta["model-minimal-meta"]).not.toHaveProperty("download_bytes");
    expect(meta["model-minimal-meta"]).not.toHaveProperty("estimated_mem_bytes");
  });

  it("returns exact 3D Pareto frontier above quality floor across memory tiers and stays permutation-invariant", () => {
    const entries = [
      official({
        id: "r-below-floor",
        artifact_id: "tiny-broken-1b",
        model_title: "TinyBroken-1B",
        hardware_label: "Apple M5 Pro 64GB",
        pass_rate: 0.62,
        speed_tps: 400,
        peak_mem_bytes: 2 * GIB,
        download_bytes: 2 * GIB,
      }),
      official({
        id: "r-9b",
        artifact_id: "qwen35-9b",
        model_title: "Qwen3.5-9B",
        hardware_label: "Apple M5 Pro 64GB",
        pass_rate: 0.91,
        speed_tps: 95,
        peak_mem_bytes: 5.5 * GIB,
        download_bytes: 5.2 * GIB,
      }),
      official({
        id: "r-14b",
        artifact_id: "inkling-2-mini",
        model_title: "Inkling-2-Mini",
        hardware_label: "Apple M5 Pro 64GB",
        pass_rate: 0.95,
        speed_tps: 62,
        peak_mem_bytes: 12 * GIB,
        download_bytes: 11.5 * GIB,
      }),
      official({
        id: "r-30b",
        artifact_id: "muse-glimmer-30b",
        model_title: "Muse-Glimmer-30B",
        hardware_label: "Apple M5 Pro 64GB",
        pass_rate: 0.985,
        speed_tps: 100,
        peak_mem_bytes: 3.8 * GIB,
        download_bytes: 18 * GIB,
      }),
      official({
        id: "r-35b-q4",
        artifact_id: "qwen4-35b-iq4xs",
        model_title: "Qwen4-35B-A3B",
        hardware_label: "Apple M5 Pro 64GB",
        pass_rate: 0.99,
        speed_tps: 230,
        peak_mem_bytes: 2.8 * GIB,
        download_bytes: 30 * GIB,
      }),
      official({
        id: "r-35b-q6",
        artifact_id: "qwen4-35b-q6kxl",
        model_title: "Qwen4-35B-A3B",
        hardware_label: "Apple M5 Pro 64GB",
        pass_rate: 0.99,
        speed_tps: 215,
        peak_mem_bytes: 2.9 * GIB,
        download_bytes: 42 * GIB,
      }),
      official({
        id: "r-35b-uncensored",
        artifact_id: "qwen4-35b-uncensored",
        model_title: "Qwen4-35B-Uncensored",
        base_model: "Qwen4-35B-A3B",
        hardware_label: "Apple M5 Pro 64GB",
        pass_rate: 0.995,
        speed_tps: 210,
        peak_mem_bytes: 3.1 * GIB,
        download_bytes: 36 * GIB,
      }),
      official({
        id: "r-95b",
        artifact_id: "nemochonk-95b",
        model_title: "Nemochonk-95B",
        hardware_label: "Apple M5 Pro 64GB",
        pass_rate: 0.96,
        speed_tps: 44,
        peak_mem_bytes: 44 * GIB,
        download_bytes: 40 * GIB,
      }),
    ];
    const ds = buildUnifiedDataset({
      official: entries,
      aggregates: [],
      submissions: [],
      artifactMeta: {},
    });
    const core = ds.unifiedByTrack.core;

    const pickFor = (bucket: HardwareMemoryBucket) => {
      const pool = core.filter((r) =>
        matchesMemoryBucket(r.hardwareProfile, r.peakMemBytes, r.peakGpuMemBytes, bucket, r.meta),
      );
      return selectParetoRecommendations(pool);
    };

    const p8 = pickFor("le8");
    const p16 = pickFor("le16");
    const p24 = pickFor("le24");
    const p64 = pickFor("le64");

    expect(p8.belowFloorCount).toBe(1);
    expect(p8.frontier.map((p) => p.row.artifactId)).toEqual(["qwen35-9b"]);
    expect(p16.frontier.map((p) => p.row.artifactId)).toEqual(["inkling-2-mini", "qwen35-9b"]);
    expect(p24.frontier.map((p) => p.row.artifactId)).toEqual([
      "muse-glimmer-30b",
      "inkling-2-mini",
      "qwen35-9b",
    ]);
    expect(p64.frontier.map((p) => p.row.artifactId)).toEqual([
      "qwen4-35b-uncensored",
      "qwen4-35b-iq4xs",
      "muse-glimmer-30b",
      "inkling-2-mini",
      "qwen35-9b",
    ]);
    expect(p64.frontier.map((p) => p.row.artifactId)).not.toContain("qwen4-35b-q6kxl");
    expect(p64.frontier.map((p) => p.row.artifactId)).not.toContain("nemochonk-95b");
    expect(p64.frontier.map((p) => p.row.artifactId)).not.toContain("tiny-broken-1b");

    assertValid3DFrontier(p64.frontier, 0.7);

    const reversed = selectParetoRecommendations([...core].reverse());
    expect(reversed.frontier.map((p) => p.row.artifactId)).toEqual(
      p64.frontier.map((p) => p.row.artifactId),
    );
  });

  it.skipIf(!existsSync(SIBLING_MODELS_DIR))(
    "produces non-dominated 3D Pareto frontiers across memory buckets on the live inferyard catalog",
    () => {
      const data = parseOfficialCatalogData(loadSiblingCatalogBundle());
      const ds = buildUnifiedDataset({
        official: data.benchmarks,
        aggregates: [],
        submissions: [],
        artifactMeta: data.artifactMeta,
      });
      const core = filterQualityFloorRows(ds.unifiedByTrack.core).rows;

      const buckets: readonly HardwareMemoryBucket[] = ["le8", "le16", "le24", "le48", "le64"];
      const setsByBucket = new Map<HardwareMemoryBucket, string>();

      for (const bucket of buckets) {
        const ceiling = memoryBucketCeilingGb(bucket)!;
        const pool = core.filter((r) =>
          matchesMemoryBucket(r.hardwareProfile, r.peakMemBytes, r.peakGpuMemBytes, bucket, r.meta),
        );
        if (bucket !== "le8") {
          expect(pool.length).toBeGreaterThan(0);
        }
        for (const r of pool) {
          if (r.meta?.download_bytes) {
            expect(r.meta.download_bytes / GIB).toBeLessThanOrEqual(ceiling + 1e-6);
          }
        }
        if (pool.length === 0) continue;
        const rec = selectParetoRecommendations(pool);
        expect(rec.frontier.length).toBeGreaterThan(0);
        assertValid3DFrontier(rec.frontier, rec.qualityFloor);
        setsByBucket.set(bucket, rec.frontier.map((p) => p.row.artifactId).join(","));
      }

      const globalRec = selectParetoRecommendations(core);
      expect(globalRec.frontier.length).toBeGreaterThanOrEqual(2);
      assertValid3DFrontier(globalRec.frontier, 0.7);
      expect(globalRec.frontier.some((p) => p.roles.includes("best_quality"))).toBe(true);
      expect(globalRec.frontier.some((p) => p.roles.includes("fastest"))).toBe(true);
      expect(globalRec.frontier.some((p) => p.roles.includes("lowest_memory"))).toBe(true);
      expect(new Set(setsByBucket.values()).size).toBeGreaterThanOrEqual(3);

      const overview = buildBenchmarkOverview(ds);
      const corePodium = overview.podiums.find((p) => p.track === "core");
      expect(corePodium?.topRows).toHaveLength(3);
      const podiumFamilies = new Set(
        (corePodium?.topRows ?? []).map((row) => normalizeModelFamilyKey(row)),
      );
      expect(podiumFamilies.size).toBe(3);
      for (const podium of overview.podiums) {
        for (let i = 1; i < podium.topRows.length; i += 1) {
          const prev = podium.topRows[i - 1]?.passRate ?? -1;
          const cur = podium.topRows[i]?.passRate ?? -1;
          expect(prev).toBeGreaterThanOrEqual(cur - 1e-9);
        }
      }

      const hwProfiles = buildHardwareProfiles(ds);
      const withFrontier = hwProfiles.filter((p) => p.paretoFrontier.length > 0);
      expect(withFrontier.length).toBeGreaterThanOrEqual(3);
      for (const prof of withFrontier) {
        assertValid3DFrontier(prof.paretoFrontier, 0.7);
      }
    },
  );

  it("renders matching qualified-run denominator for multi-engine frontier and states speed requirement when empty", () => {
    const sameModelTwoEngines = buildUnifiedDataset({
      official: [
        official({
          id: "run-llama",
          artifact_id: "qwen4-35b",
          model_title: "Qwen4-35B",
          engine: "llama-cpp",
          pass_rate: 0.96,
          speed_tps: 60,
          peak_mem_bytes: 20 * GIB,
        }),
        official({
          id: "run-splash",
          artifact_id: "qwen4-35b",
          model_title: "Qwen4-35B",
          engine: "splash",
          pass_rate: 0.94,
          speed_tps: 140,
          peak_mem_bytes: 22 * GIB,
        }),
      ],
      aggregates: [],
      submissions: [],
      artifactMeta: {},
    });
    const ratioHtml = renderToStaticMarkup(
      createElement(BenchmarksOverviewHero, {
        coreRows: sameModelTwoEngines.unifiedByTrack.core,
        allRows: sameModelTwoEngines.unifiedByTrack.core,
        topHardware: [],
        locale: "en",
      }),
    );
    expect(ratioHtml).toContain("2 / 2");
    expect(ratioHtml).not.toContain("2 / 1");

    const missingSpeed = buildUnifiedDataset({
      official: [
        official({
          id: "run-no-speed",
          artifact_id: "high-pass-no-speed",
          model_title: "HighPass-NoSpeed",
          pass_rate: 0.9,
          speed_tps: null,
        }),
      ],
      aggregates: [],
      submissions: [],
      artifactMeta: {},
    });
    const enEmpty = renderToStaticMarkup(
      createElement(BenchmarksOverviewHero, {
        coreRows: missingSpeed.unifiedByTrack.core,
        allRows: missingSpeed.unifiedByTrack.core,
        topHardware: [],
        locale: "en",
      }),
    );
    const zhEmpty = renderToStaticMarkup(
      createElement(BenchmarksOverviewHero, {
        coreRows: missingSpeed.unifiedByTrack.core,
        allRows: missingSpeed.unifiedByTrack.core,
        topHardware: [],
        locale: "zh",
      }),
    );
    expect(enEmpty).toContain("≥ 70% pass rate and measured speed");
    expect(zhEmpty).toContain("通过率 ≥ 70% 且含有效速度");
  });
});

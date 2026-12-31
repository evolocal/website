import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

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
import { normalizeTopPickFamilyKey, rankTopPicks } from "@/modules/community/benchmark-top-picks";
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

describe("hardware-adaptive memory bucketing and top picks", () => {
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
    expect(matchesMemoryBucket(mac, 3.8 * GIB, null, "le24", muse30bMeta)).toBe(true);

    expect(matchesMemoryBucket(mac, 5.5 * GIB, null, "le8", qwen9bMeta)).toBe(true);
    expect(effectiveModelFootprintGb(5.5 * GIB, null, mac.accelerator, qwen9bMeta)).toBeCloseTo(6.2, 1);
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

  it("differentiates top picks across memory tiers and deduplicates base model families", () => {
    const entries = [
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
    const core = filterQualityFloorRows(ds.unifiedByTrack.core).rows;

    const pickFor = (bucket: HardwareMemoryBucket) => {
      const pool = core.filter((r) =>
        matchesMemoryBucket(r.hardwareProfile, r.peakMemBytes, r.peakGpuMemBytes, bucket, r.meta),
      );
      return rankTopPicks(pool, {
        limit: 3,
        dedupeByArtifact: true,
        dedupeByFamily: true,
        targetMemoryGb: memoryBucketCeilingGb(bucket),
      });
    };

    const p8 = pickFor("le8");
    const p16 = pickFor("le16");
    const p24 = pickFor("le24");
    const p64 = pickFor("le64");

    expect(p8.map((p) => p.row.artifactId)).toEqual(["qwen35-9b"]);
    expect(p16[0]?.row.artifactId).toBe("inkling-2-mini");
    expect(p24[0]?.row.artifactId).toBe("muse-glimmer-30b");
    expect(p64[0]?.row.artifactId).toMatch(/^qwen4-35b-/);

    const p64Families = p64.map((p) => p.row.meta?.base_model || p.row.meta?.title || p.row.artifactId);
    expect(new Set(p64Families).size).toBe(3);
  });

  it.skipIf(!existsSync(SIBLING_MODELS_DIR))(
    "produces physically accurate and distinct top picks across memory buckets on the live inferyard catalog",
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
      const topByBucket = new Map<HardwareMemoryBucket, string>();
      const setsByBucket = new Map<HardwareMemoryBucket, string>();

      for (const bucket of buckets) {
        const ceiling = memoryBucketCeilingGb(bucket)!;
        const pool = core.filter((r) =>
          matchesMemoryBucket(r.hardwareProfile, r.peakMemBytes, r.peakGpuMemBytes, bucket, r.meta),
        );
        expect(pool.length).toBeGreaterThan(0);
        for (const r of pool) {
          if (r.meta?.download_bytes) {
            expect(r.meta.download_bytes / GIB).toBeLessThanOrEqual(ceiling + 1e-6);
          }
        }
        const picks = rankTopPicks(pool, {
          limit: 3,
          dedupeByArtifact: true,
          dedupeByFamily: true,
          targetMemoryGb: ceiling,
          evidencePool: ds.allUnified,
        });
        expect(picks.length).toBeGreaterThan(0);
        for (let i = 1; i < picks.length; i += 1) {
          expect(picks[i - 1]!.score.composite).toBeGreaterThanOrEqual(picks[i]!.score.composite - 1e-9);
        }
        topByBucket.set(bucket, picks[0]!.row.artifactId);
        setsByBucket.set(bucket, picks.map((p) => p.row.artifactId).join(","));
        if ((bucket === "le48" || bucket === "le64") && picks.length === 3) {
          const fams = new Set(picks.map((p) => normalizeTopPickFamilyKey(p.row)));
          expect(fams.size).toBe(3);
        }
      }

      const globalPicks = rankTopPicks(core, {
        limit: 3,
        dedupeByArtifact: true,
        dedupeByFamily: true,
        evidencePool: ds.allUnified,
      });
      expect(globalPicks).toHaveLength(3);
      expect(globalPicks[0]!.row.artifactId).toMatch(/^model-qwen4-35b-a3b/);
      expect(globalPicks[0]!.row.artifactId).not.toContain("neutrino");
      expect(globalPicks[0]!.score.confidence).toBeGreaterThan(0.95);
      expect(topByBucket.get("le8")).toContain("neutrino");

      expect(new Set(topByBucket.values()).size).toBeGreaterThanOrEqual(3);
      expect(new Set(setsByBucket.values()).size).toBeGreaterThanOrEqual(4);

      const overview = buildBenchmarkOverview(ds);
      const corePodium = overview.podiums.find((p) => p.track === "core");
      expect(corePodium?.topRows).toHaveLength(3);
      const podiumFamilies = new Set(
        (corePodium?.topRows ?? []).map((row) => normalizeTopPickFamilyKey(row)),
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
      const hwLeads = new Set(
        hwProfiles
          .filter((p) => p.topPicks.length > 0)
          .map((p) => p.topPicks[0]!.row.artifactId),
      );
      expect(hwLeads.size).toBeGreaterThanOrEqual(3);
    },
  );
});

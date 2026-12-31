import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  persistStaticNextCache,
  resolveStaticNextCacheDir,
  restoreStaticNextCache,
} from "../../scripts/static-next-cache";
import {
  extractSha256Hex,
  parseVerifyArgs,
  verifyCatalogMetaPayload,
  verifyLiveBenchmarksHtml,
  verifyStudioReportSchema,
  verifyTopologyCrossRepoContracts,
  verifyVersionsPayload,
} from "../../scripts/verify-inferyard-contract";

const ROOT = process.cwd();

async function readWorkflow(name: string): Promise<string> {
  return readFile(path.join(ROOT, ".github", "workflows", name), "utf8");
}

describe("static .next/cache sync helpers", () => {
  it("resolves STATIC_NEXT_CACHE_DIR only when non-empty", () => {
    expect(resolveStaticNextCacheDir({})).toBeNull();
    expect(resolveStaticNextCacheDir({ STATIC_NEXT_CACHE_DIR: "   " })).toBeNull();
    expect(resolveStaticNextCacheDir({ STATIC_NEXT_CACHE_DIR: "./tmp/cache" })).toBe(
      path.resolve("./tmp/cache"),
    );
  });

  it("persists and restores .next/cache cleanly across ephemeral stage dirs", async () => {
    const work = await mkdtemp(path.join(tmpdir(), "evolocal-next-cache-test-"));
    try {
      const stageA = path.join(work, "stage-a");
      const stageB = path.join(work, "stage-b");
      const cacheDir = path.join(work, "shared-cache");

      expect(await restoreStaticNextCache(stageA, cacheDir)).toBe(false);

      await mkdir(path.join(stageA, ".next", "cache", "turbopack"), { recursive: true });
      await writeFile(path.join(stageA, ".next", "cache", "turbopack", "entry.bin"), "v1", "utf8");
      expect(await persistStaticNextCache(stageA, cacheDir)).toBe(true);

      await mkdir(stageB, { recursive: true });
      expect(await restoreStaticNextCache(stageB, cacheDir)).toBe(true);
      expect(
        await readFile(path.join(stageB, ".next", "cache", "turbopack", "entry.bin"), "utf8"),
      ).toBe("v1");

      await rm(path.join(stageB, ".next", "cache", "turbopack", "entry.bin"));
      await writeFile(path.join(stageB, ".next", "cache", "fresh.txt"), "v2", "utf8");
      expect(await persistStaticNextCache(stageB, cacheDir)).toBe(true);
      expect(await readFile(path.join(cacheDir, "fresh.txt"), "utf8")).toBe("v2");
      await expect(
        readFile(path.join(cacheDir, "turbopack", "entry.bin"), "utf8"),
      ).rejects.toThrow();
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });
});

describe("GitHub Actions workflow contracts", () => {
  it("keeps ingest-and-deploy.yml non-hour cron, inputs, parallel daily jobs, and deduplicated alerts", async () => {
    const yml = await readWorkflow("ingest-and-deploy.yml");
    expect(yml).toContain('cron: "17 19 * * *"');
    expect(yml).toContain("force_deploy:");
    expect(yml).toContain("skip_quality:");
    expect(yml).toContain("issues: write");
    expect(yml).toContain("daily-quality-and-contract:");
    expect(yml).toContain("ingest-and-deploy:");
    expect(yml).toContain("npm run test:static-smoke");
    expect(yml).toContain("npm run verify:cross-repo -- --inferyard-dir _inferyard --live-smoke");
    expect(yml).toContain("STATIC_NEXT_CACHE_DIR:");
    expect(yml).toContain("[Website Daily] AI triage soft failure");
  });

  it("enables lint:arch, bounded daily caches, and parallel checks in ci.yml", async () => {
    const yml = await readWorkflow("ci.yml");
    expect(yml).toContain("npm run lint:arch");
    expect(yml).toContain("uv-pluvy-");
    expect(yml).toContain("next-static-");
    expect(yml).toContain("actions/cache/restore@v6");
    expect(yml).toContain("github.ref == 'refs/heads/main'");
    expect(yml).not.toMatch(/key:\s*next-static-.*\$\{\{\s*github\.sha\s*\}\}/);
    expect(yml).toContain("npx next typegen");
    expect(yml).toContain("npm run test:static-smoke -- --clean");
  });

  it("wires bounded daily STATIC_NEXT_CACHE_DIR caching in deploy-static.yml and ingest-and-deploy.yml", async () => {
    for (const name of ["deploy-static.yml", "ingest-and-deploy.yml"]) {
      const yml = await readWorkflow(name);
      expect(yml).toContain("STATIC_NEXT_CACHE_DIR:");
      expect(yml).toContain("next-static-");
      expect(yml).toContain("actions/cache/restore@v6");
      expect(yml).not.toMatch(/key:\s*next-static-.*\$\{\{\s*github\.sha\s*\}\}/);
    }
  });
});

describe("verify-inferyard-contract pure helpers", () => {
  it("parses CLI arguments and rejects unknown or incomplete flags", () => {
    expect(parseVerifyArgs(["--inferyard-dir", "../inferyard", "--live-smoke"])).toEqual({
      inferyardDir: "../inferyard",
      liveSmoke: true,
    });
    expect(parseVerifyArgs(["--inferyard-dir=/tmp/iy"])).toEqual({
      inferyardDir: "/tmp/iy",
      liveSmoke: false,
    });
    expect(() => parseVerifyArgs(["--inferyard-dir"])).toThrow();
    expect(() => parseVerifyArgs(["--unknown"])).toThrow();
  });

  it("validates sha256, catalog-meta, versions, studio_report schema, and live HTML markers", () => {
    const sha = "a".repeat(64);
    expect(extractSha256Hex(`${sha}  catalog.bundle.json\n`)).toBe(sha);
    expect(extractSha256Hex("short")).toBeNull();

    expect(
      verifyCatalogMetaPayload(
        {
          schema_version: 1,
          definition: "catalog-bundle-meta.v1",
          sha256: sha.toUpperCase(),
          bytes: 1024,
          family_count: 10,
          evidence_artifact_count: 25,
        },
        { sha256: sha, bytes: 1024 },
      ),
    ).toEqual({ sha256: sha, familyCount: 10, evidenceArtifactCount: 25 });
    expect(() =>
      verifyCatalogMetaPayload({ schema_version: 2, definition: "catalog-bundle-meta.v1" }),
    ).toThrow();

    expect(verifyVersionsPayload({ tool_version: "0.0.69", schema_version: 3 })).toEqual({
      toolVersion: "0.0.69",
      schemaVersion: 3,
    });
    expect(() => verifyVersionsPayload({ tool_version: "", schema_version: 3 })).toThrow();

    expect(
      verifyStudioReportSchema({
        $id: "urn:local-ai-bench:schema:v3:studio_report",
        properties: { kind: { const: "studio-report.v1" } },
      }),
    ).toEqual({ id: "urn:local-ai-bench:schema:v3:studio_report" });
    expect(() => verifyStudioReportSchema({ $id: "urn:other" })).toThrow();

    const pad = "x".repeat(1200);
    expect(
      verifyLiveBenchmarksHtml(
        `<!doctype html><html lang="en"><head><title>Benchmarks · EvoLocal Lab</title></head><body>${pad}</body></html>`,
        "en",
      ),
    ).toBeUndefined();
    expect(
      verifyLiveBenchmarksHtml(
        `<!doctype html><html lang="zh-CN"><head><title>实测榜单 · EvoLocal Lab</title></head><body>${pad}</body></html>`,
        "zh",
      ),
    ).toBeUndefined();
    expect(() =>
      verifyLiveBenchmarksHtml(`<html lang="en"><title>Benchmarks · EvoLocal Lab</title>${pad}</html>`, "zh"),
    ).toThrow();
  });

  it("verifies topology schema and cross_repo_contracts parity between website and inferyard", async () => {
    const work = await mkdtemp(path.join(tmpdir(), "evolocal-topology-cross-repo-"));
    try {
      const websiteTopoDir = path.join(work, "website", "topology");
      const inferyardTopoDir = path.join(work, "inferyard", "topology");
      await mkdir(websiteTopoDir, { recursive: true });
      await mkdir(inferyardTopoDir, { recursive: true });

      const realSchema = await readFile(path.join(ROOT, "topology", "topology.schema.json"), "utf8");
      const realTopology = JSON.parse(
        await readFile(path.join(ROOT, "topology", "topology.json"), "utf8"),
      ) as {
        cross_repo_contracts: Array<{
          id: string;
          producer: string;
          consumer: string;
          endpoint: string;
          artifact_contract: string;
          source_refs: string[];
        }>;
      };

      await writeFile(path.join(websiteTopoDir, "topology.schema.json"), realSchema, "utf8");
      await writeFile(path.join(inferyardTopoDir, "topology.schema.json"), realSchema, "utf8");
      await writeFile(
        path.join(websiteTopoDir, "topology.json"),
        JSON.stringify(realTopology, null, 2),
        "utf8",
      );
      const inferyardTopo = {
        ...realTopology,
        repository: "evolocal/inferyard",
        cross_repo_contracts: realTopology.cross_repo_contracts.map((c) => ({
          ...c,
          source_refs: ["cmd/inferyard/main.go"],
        })),
      };
      await writeFile(
        path.join(inferyardTopoDir, "topology.json"),
        JSON.stringify(inferyardTopo, null, 2),
        "utf8",
      );

      const ok = await verifyTopologyCrossRepoContracts(
        path.join(work, "website"),
        path.join(work, "inferyard"),
      );
      expect(ok.contractCount).toBe(7);

      const driftedEndpoint = {
        ...inferyardTopo,
        cross_repo_contracts: inferyardTopo.cross_repo_contracts.map((c) =>
          c.id === "r2-official-catalog-meta" ? { ...c, endpoint: "https://example.com/wrong" } : c,
        ),
      };
      await writeFile(
        path.join(inferyardTopoDir, "topology.json"),
        JSON.stringify(driftedEndpoint, null, 2),
        "utf8",
      );
      await expect(
        verifyTopologyCrossRepoContracts(path.join(work, "website"), path.join(work, "inferyard")),
      ).rejects.toThrow(/r2-official-catalog-meta/);

      await writeFile(
        path.join(inferyardTopoDir, "topology.json"),
        JSON.stringify(inferyardTopo, null, 2),
        "utf8",
      );
      await writeFile(
        path.join(inferyardTopoDir, "topology.schema.json"),
        `${realSchema}\n`,
        "utf8",
      );
      await expect(
        verifyTopologyCrossRepoContracts(path.join(work, "website"), path.join(work, "inferyard")),
      ).rejects.toThrow(/topology\.schema\.json differs/);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });
});

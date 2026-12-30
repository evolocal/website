import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  buildDeepLinkRoundtripCases,
  verifyCrossRepoRoundtrip,
} from "../scripts/lib/cross-repo-roundtrip";

const SIBLING_INFERYARD_DIR = path.resolve(process.cwd(), "..", "inferyard-2");

describe("cross-repo roundtrip contract helpers and bridge", () => {
  it("builds valid multi-engine inferyard://launch deep links with tuning metadata", () => {
    const cases = buildDeepLinkRoundtripCases();
    expect(cases.length).toBeGreaterThanOrEqual(6);
    const engines = cases.map((c) => c.expected.engine);
    expect(engines).toEqual(
      expect.arrayContaining(["llama-cpp", "mlx-lm", "vllm", "strata", "splash", "ninfer"]),
    );
    for (const item of cases) {
      expect(item.url.startsWith("inferyard://launch?")).toBe(true);
      const parsed = new URL(item.url);
      expect(parsed.searchParams.get("artifact_id")).toBe(item.expected.artifact_id);
      expect(parsed.searchParams.get("engine")).toBe(item.expected.engine);
    }
  });

  it.skipIf(!existsSync(SIBLING_INFERYARD_DIR))(
    "executes Go projection -> Edge/Zod validation -> EmbeddedPostgres .5 aggregation -> Go unmarshal & deep-link roundtrip",
    async () => {
      const result = await verifyCrossRepoRoundtrip(process.cwd(), SIBLING_INFERYARD_DIR);
      expect(result.emittedCount).toBeGreaterThanOrEqual(7);
      expect(result.suites).toEqual([
        "agent-interaction",
        "zh-core",
        "zh-os-ops",
        "zh-svg-pelican",
        "zh-vision",
      ]);
      expect(result.aggregateCount).toBeGreaterThanOrEqual(4);
      expect(result.deepLinkCount).toBeGreaterThanOrEqual(6);
    },
    120_000,
  );
});

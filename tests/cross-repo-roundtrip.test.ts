import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  buildDeepLinkRoundtripCases,
  verifyCrossRepoRoundtrip,
  verifyHardwareSpecParity,
  verifyNulByteRejectionParity,
} from "../scripts/lib/cross-repo-roundtrip";
import {
  verifyAgentSkillEndpointContract,
  verifySkillConfigBindEndpoint,
} from "../scripts/verify-inferyard-contract";

const SIBLING_INFERYARD_DIR = path.resolve(process.cwd(), "..", "inferyard-2");

describe("cross-repo roundtrip contract helpers and bridge", () => {
  it("validates SKILL.md config bind --endpoint without /v1 and enforces NUL-byte rejection parity", () => {
    expect(() =>
      verifySkillConfigBindEndpoint(
        "inferyard config bind --candidate ./ws/candidate/candidate.toml --pid 1234 --endpoint http://127.0.0.1:18080 --out ./ws/bound",
      ),
    ).not.toThrow();
    expect(() =>
      verifySkillConfigBindEndpoint(
        "inferyard config bind --candidate ./ws/candidate/candidate.toml --pid 1234 --endpoint http://127.0.0.1:18080/v1 --out ./ws/bound",
      ),
    ).toThrow(/\/v1/);
    expect(() => verifySkillConfigBindEndpoint("no bind command here")).toThrow(/missing config bind/);
    expect(() => verifyAgentSkillEndpointContract()).not.toThrow();

    expect(() => verifyNulByteRejectionParity()).not.toThrow();
  });

  it("enforces HardwareSpec parity including Apple Title Case and fractional GB", () => {
    expect(() => verifyHardwareSpecParity()).not.toThrow();
  });

  it("builds valid multi-engine inferyard://launch deep links with tuning metadata and memory_override=1", () => {
    const cases = buildDeepLinkRoundtripCases();
    expect(cases.length).toBeGreaterThanOrEqual(6);
    const engines = cases.map((c) => c.expected.engine);
    expect(engines).toEqual(
      expect.arrayContaining(["llama-cpp", "mlx-lm", "vllm", "strata", "splash", "ninfer"]),
    );
    expect(cases.some((c) => c.expected.memory_override)).toBe(true);
    for (const item of cases) {
      expect(item.url.startsWith("inferyard://launch?")).toBe(true);
      const parsed = new URL(item.url);
      expect(parsed.searchParams.get("artifact_id")).toBe(item.expected.artifact_id);
      expect(parsed.searchParams.get("engine")).toBe(item.expected.engine);
      if (item.expected.memory_override) {
        expect(parsed.searchParams.get("memory_override")).toBe("1");
      }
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

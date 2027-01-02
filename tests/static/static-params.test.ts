import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { listStaticToolSlugs } from "@/modules/static/static-params";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("listStaticToolSlugs", () => {
  it("reads published slugs directly from exported public/data/tools.json", async () => {
    const work = await mkdtemp(path.join(tmpdir(), "evolocal-static-params-"));
    try {
      await mkdir(path.join(work, "public", "data"), { recursive: true });
      await writeFile(
        path.join(work, "public", "data", "tools.json"),
        JSON.stringify({
          tools: [
            { slug: "inferyard" },
            { slug: "ollama", published: true },
            { slug: "hidden-draft", published: false },
          ],
        }),
        "utf8",
      );

      expect(await listStaticToolSlugs(work)).toEqual([
        { slug: "inferyard" },
        { slug: "ollama" },
      ]);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });

  it("falls back to seed files outside STATIC_EXPORT and throws in STATIC_EXPORT when snapshot and DB are missing", async () => {
    const work = await mkdtemp(path.join(tmpdir(), "evolocal-static-params-seed-"));
    try {
      await mkdir(path.join(work, "content", "seed", "tools"), { recursive: true });
      await writeFile(
        path.join(work, "content", "seed", "tools", "sample.json"),
        JSON.stringify({
          tools: [
            { slug: "vllm", published: true },
            { slug: "draft-tool", published: false },
            { slug: "llama-cpp" },
          ],
        }),
        "utf8",
      );

      vi.stubEnv("DATABASE_URL", "");
      vi.stubEnv("STATIC_EXPORT", "");
      expect(await listStaticToolSlugs(work)).toEqual([
        { slug: "llama-cpp" },
        { slug: "vllm" },
      ]);

      vi.stubEnv("STATIC_EXPORT", "1");
      await expect(listStaticToolSlugs(work)).rejects.toThrow(/Missing public\/data\/tools\.json/);
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });
});

import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { asc } from "drizzle-orm";
import { z } from "zod";

import { getDatabase, tools } from "@/db";
import { publishedTool } from "@/modules/search/search-queries";

const toolSlugListSchema = z.object({
  tools: z.array(
    z.object({
      slug: z.string().min(1),
      published: z.boolean().optional(),
    }),
  ),
});

function extractSlugs(raw: unknown): string[] | null {
  const parsed = toolSlugListSchema.safeParse(raw);
  if (!parsed.success) return null;
  return parsed.data.tools
    .filter((entry) => entry.published !== false)
    .map((entry) => entry.slug);
}

async function readExportedToolSlugs(rootDir: string): Promise<string[] | null> {
  try {
    const raw = await readFile(path.join(rootDir, "public", "data", "tools.json"), "utf8");
    return extractSlugs(JSON.parse(raw));
  } catch {
    return null;
  }
}

async function readSeedToolSlugs(rootDir: string): Promise<string[]> {
  const seedDir = path.join(rootDir, "content", "seed", "tools");
  try {
    const entries = (await readdir(seedDir)).filter((name) => name.endsWith(".json")).sort();
    const slugs: string[] = [];
    for (const name of entries) {
      const raw = await readFile(path.join(seedDir, name), "utf8");
      const found = extractSlugs(JSON.parse(raw));
      if (found) slugs.push(...found);
    }
    return [...new Set(slugs)].sort();
  } catch {
    return [];
  }
}

export async function listStaticToolSlugs(
  rootDir = process.cwd(),
): Promise<Array<{ slug: string }>> {
  const fromSnapshot = await readExportedToolSlugs(rootDir);
  if (fromSnapshot !== null) {
    return fromSnapshot.map((slug) => ({ slug }));
  }

  if (process.env.DATABASE_URL?.trim()) {
    try {
      const rows = await getDatabase()
        .select({ slug: tools.slug })
        .from(tools)
        .where(publishedTool)
        .orderBy(asc(tools.slug));
      return rows.map((row) => ({ slug: row.slug }));
    } catch (error) {
      if (process.env.STATIC_EXPORT === "1") throw error;
    }
  }

  if (process.env.STATIC_EXPORT === "1") {
    throw new Error("Missing public/data/tools.json and DATABASE_URL for static tool slug generation.");
  }

  const fromSeed = await readSeedToolSlugs(rootDir);
  return fromSeed.map((slug) => ({ slug }));
}

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { SEARCH_LIMITS } from "@/modules/content/contracts";
import type { ToolFilters } from "@/modules/content/filters";
import { loadSeedBundle } from "@/modules/content/seed-runner";
import { seedToolsFileSchema } from "@/modules/content/seed-schema";
import {
  getToolEnglishSearchFields,
  getToolEnOverlay,
  listToolEnOverlaySlugs,
} from "@/modules/i18n/catalog";
import { parseQuery, type ParsedQuery } from "@/modules/search/relevance";
import {
  mergeSearchFields,
  normalizeQueryText,
  scoreSearchRecord,
} from "@/modules/search/tokenize";
import { queryStaticTools, searchStaticSite } from "@/modules/static/client-query";
import type { StaticToolRecord } from "@/modules/static/types";

const SEED_DIR = path.join(process.cwd(), "content/seed");
const SEED_TOOLS_DIR = path.join(SEED_DIR, "tools");
const I18N_TOOLS_DIR = path.join(process.cwd(), "content/i18n/tools");

const overlayEntrySchema = z.object({
  tagline: z.string().trim().min(1),
  summary: z.string().trim().min(1),
  bestFor: z.string().trim().min(1),
  highlights: z.array(z.string().trim().min(1)),
  hardwareNote: z.string().trim().min(1).optional(),
  license: z.string().trim().min(1).optional(),
});

const overlayFileSchema = z.record(z.string(), overlayEntrySchema);

const ASCII_ALNUM = /^[a-z0-9]+$/;

interface DynamicToolRow {
  slug: string;
  name: string;
  category: StaticToolRecord["category"];
  platforms: StaticToolRecord["platforms"];
  isOpenSource: boolean;
  pricing: StaticToolRecord["pricing"];
  hardware: StaticToolRecord["hardware"];
  stars: number | null;
  featured: boolean;
  published: boolean;
  verifiedAt: Date | null;
  searchTitle: string;
  searchBody: string;
}

// Evaluates the exact tsquery expression produced by parseQuery() with PostgreSQL 'simple' prefix matching.
function matchesTsquery(row: { searchTitle: string; searchBody: string }, tsquery: string): boolean {
  const lexemes = `${row.searchTitle} ${row.searchBody}`.split(/\s+/).filter(Boolean);
  const clauses = tsquery.split(" & ");
  return clauses.every((clause) => {
    const inner = clause.startsWith("(") && clause.endsWith(")") ? clause.slice(1, -1) : clause;
    const predicates = inner.split(" | ");
    return predicates.some((predicate) => {
      expect(predicate.endsWith(":*"), `unexpected tsquery predicate: ${predicate}`).toBe(true);
      const prefix = predicate.slice(0, -2);
      return lexemes.some((word) => word.startsWith(prefix));
    });
  });
}

function isExactDynamicMatch(row: Pick<DynamicToolRow, "name" | "slug">, raw: string): boolean {
  return raw.length > 0 && (normalizeQueryText(row.name) === raw || row.slug === raw);
}

// Mirrors nameFamilyMatch / toolSearchCondition / toolOrder in src/modules/search/search-queries.ts.
function runDynamicSemanticSearch(
  rows: readonly DynamicToolRow[],
  filters: ToolFilters,
  parsed: ParsedQuery,
): DynamicToolRow[] {
  const scoped = rows.filter((row) => {
    if (!row.published) return false;
    if (filters.category && row.category !== filters.category) return false;
    if (filters.platform && !row.platforms.includes(filters.platform)) return false;
    if (filters.pricing && row.pricing !== filters.pricing) return false;
    if (filters.hardware && row.hardware !== filters.hardware) return false;
    if (filters.open && row.isOpenSource !== (filters.open === "true")) return false;
    return true;
  });

  const hasExactInScope = scoped.some((row) => isExactDynamicMatch(row, parsed.raw));
  const matched = scoped.filter((row) => {
    if (!hasExactInScope) return matchesTsquery(row, parsed.tsquery);
    if (isExactDynamicMatch(row, parsed.raw)) return true;
    const normalizedName = row.name.normalize("NFKC").toLowerCase();
    const asciiWords = new Set(normalizedName.split(/[^a-z0-9]+/).filter(Boolean));
    const slugParts = new Set(row.slug.split("-").filter(Boolean));
    return parsed.groups.every((group) =>
      group.some((token) =>
        ASCII_ALNUM.test(token)
          ? asciiWords.has(token) || slugParts.has(token)
          : normalizedName.includes(token),
      ),
    );
  });

  return matched.sort((a, b) => {
    const exactDiff = Number(isExactDynamicMatch(b, parsed.raw)) - Number(isExactDynamicMatch(a, parsed.raw));
    if (exactDiff !== 0) return exactDiff;
    const scoreDiff = scoreSearchRecord(b, parsed.groups) - scoreSearchRecord(a, parsed.groups);
    if (scoreDiff !== 0) return scoreDiff;
    const aStars = a.stars ?? -1;
    const bStars = b.stars ?? -1;
    if (aStars !== bStars) return bStars - aStars;
    return a.slug.localeCompare(b.slug);
  });
}

function buildRealCatalogs() {
  const bundle = loadSeedBundle(SEED_DIR);
  const dynamicRows: DynamicToolRow[] = bundle.tools.map((row) => ({
    slug: row.slug,
    name: row.name,
    category: row.category,
    platforms: row.platforms ?? [],
    isOpenSource: row.isOpenSource ?? true,
    pricing: row.pricing,
    hardware: row.hardware,
    stars: null,
    featured: row.featured ?? false,
    published: row.published ?? true,
    verifiedAt: row.verifiedAt ?? null,
    searchTitle: row.searchTitle ?? "",
    searchBody: row.searchBody ?? "",
  }));

  const staticTools: StaticToolRecord[] = bundle.tools
    .filter((row) => row.published !== false)
    .map((row) => {
      const enSearch = getToolEnglishSearchFields(row.slug, row.name);
      return {
        slug: row.slug,
        name: row.name,
        tagline: row.tagline,
        category: row.category,
        platforms: row.platforms ?? [],
        license: row.license,
        isOpenSource: row.isOpenSource ?? true,
        pricing: row.pricing,
        hardware: row.hardware,
        stars: null,
        featured: row.featured ?? false,
        verifiedAt: row.verifiedAt?.toISOString() ?? null,
        searchTitle: mergeSearchFields(row.searchTitle, enSearch.searchTitle),
        searchBody: mergeSearchFields(row.searchBody, enSearch.searchBody),
      };
    });

  return { bundle, dynamicRows, staticTools };
}

describe("real seed & English overlay integrity", () => {
  it("validates every sharded content/seed/tools/*.json and content/i18n/tools/*.en.json with unique slugs and zero orphans", () => {
    const seedFiles = fs
      .readdirSync(SEED_TOOLS_DIR)
      .filter((name) => name.endsWith(".json"))
      .sort();
    expect(seedFiles.length).toBeGreaterThanOrEqual(8);

    const seedSlugOwners = new Map<string, string>();
    for (const file of seedFiles) {
      const expectedCategory = file.replace(/(?:-\d+)?\.json$/, "");
      const parsed = seedToolsFileSchema.safeParse(
        JSON.parse(fs.readFileSync(path.join(SEED_TOOLS_DIR, file), "utf8")),
      );
      expect(parsed.success, `seed schema failed for ${file}`).toBe(true);
      if (!parsed.success) continue;

      for (const tool of parsed.data.tools) {
        expect(
          seedSlugOwners.has(tool.slug),
          `duplicate slug "${tool.slug}" in ${file} and ${seedSlugOwners.get(tool.slug) ?? ""}`,
        ).toBe(false);
        seedSlugOwners.set(tool.slug, file);
        expect(tool.category, `${tool.slug} category mismatch in ${file}`).toBe(expectedCategory);
      }
    }

    const overlayFiles = fs
      .readdirSync(I18N_TOOLS_DIR)
      .filter((name) => name.endsWith(".en.json"))
      .sort();
    expect(overlayFiles.length).toBeGreaterThanOrEqual(8);

    const overlaySlugOwners = new Map<string, string>();
    for (const file of overlayFiles) {
      const parsed = overlayFileSchema.safeParse(
        JSON.parse(fs.readFileSync(path.join(I18N_TOOLS_DIR, file), "utf8")),
      );
      expect(parsed.success, `i18n overlay schema failed for ${file}`).toBe(true);
      if (!parsed.success) continue;

      for (const slug of Object.keys(parsed.data)) {
        expect(
          overlaySlugOwners.has(slug),
          `duplicate English overlay slug "${slug}" in ${file} and ${overlaySlugOwners.get(slug) ?? ""}`,
        ).toBe(false);
        overlaySlugOwners.set(slug, file);
      }
    }

    const seedSlugs = [...seedSlugOwners.keys()].sort();
    const diskOverlaySlugs = [...overlaySlugOwners.keys()].sort();
    expect(diskOverlaySlugs).toEqual(seedSlugs);
    expect(listToolEnOverlaySlugs().sort()).toEqual(seedSlugs);

    const bundle = loadSeedBundle(SEED_DIR);
    expect(bundle.tools.map((tool) => tool.slug).sort()).toEqual(seedSlugs);
    for (const slug of seedSlugs) {
      expect(getToolEnOverlay(slug)?.tagline.length ?? 0, `overlay loaded for ${slug}`).toBeGreaterThan(0);
    }
  });
});

describe("real-seed dynamic vs static search parity", () => {
  const { dynamicRows, staticTools } = buildRealCatalogs();

  it("produces identical bilingual searchTitle and searchBody tokens between DB seed values and static export", () => {
    expect(dynamicRows.length).toBe(staticTools.length);
    const staticBySlug = new Map(staticTools.map((tool) => [tool.slug, tool]));

    for (const row of dynamicRows) {
      const exported = staticBySlug.get(row.slug);
      expect(exported?.slug).toBe(row.slug);
      expect(row.searchTitle.length, `${row.slug} searchTitle non-empty`).toBeGreaterThan(0);
      expect(row.searchBody.length, `${row.slug} searchBody non-empty`).toBeGreaterThan(0);
      expect(exported?.searchTitle, `${row.slug} searchTitle parity`).toBe(row.searchTitle);
      expect(exported?.searchBody, `${row.slug} searchBody parity`).toBe(row.searchBody);

      const enTokens = getToolEnglishSearchFields(row.slug, row.name);
      const titleTokens = new Set(row.searchTitle.split(" "));
      const bodyTokens = new Set(row.searchBody.split(" "));
      for (const tok of enTokens.searchTitle.split(" ").filter(Boolean)) {
        expect(titleTokens.has(tok), `${row.slug} missing EN title token "${tok}"`).toBe(true);
      }
      for (const tok of enTokens.searchBody.split(" ").filter(Boolean)) {
        expect(bodyTokens.has(tok), `${row.slug} missing EN body token "${tok}"`).toBe(true);
      }
    }
  });

  it("matches identical non-empty hit sets and ordering across single-word, multi-word English AND, and mixed queries", () => {
    const queries = [
      "vllm",
      "ollama",
      "whisper",
      "vllm serving",
      "whisper speech",
      "ollama downloads",
      "vllm 部署",
      "ollama 量化",
    ];

    for (const term of queries) {
      const parsed = parseQuery(term);
      expect(parsed?.tsquery.length ?? 0, `parseQuery("${term}")`).toBeGreaterThan(0);
      if (!parsed) continue;

      const filters: ToolFilters = { q: term, sort: "recommended", page: 1 };
      const dynamicHits = runDynamicSemanticSearch(dynamicRows, filters, parsed);
      const staticDir = queryStaticTools(staticTools, filters, 200);
      const staticSite = searchStaticSite({ tools: staticTools, feed: [] }, { q: term, page: 1 });

      expect(dynamicHits.length, `non-empty hits for "${term}"`).toBeGreaterThan(0);
      expect(staticDir.total, `dir total parity for "${term}"`).toBe(dynamicHits.length);
      expect(staticDir.items.map((item) => item.slug), `dir order parity for "${term}"`).toEqual(
        dynamicHits.map((item) => item.slug),
      );
      expect(staticSite.tools.map((item) => item.slug), `site search parity for "${term}"`).toEqual(
        dynamicHits.slice(0, SEARCH_LIMITS.tools).map((item) => item.slug),
      );
    }

    // Verify multi-word AND narrows strictly compared with each individual broad term.
    const servingOnly = queryStaticTools(staticTools, { q: "serving", sort: "recommended", page: 1 }, 200);
    const vllmServing = queryStaticTools(staticTools, { q: "vllm serving", sort: "recommended", page: 1 }, 200);
    expect(vllmServing.total).toBeGreaterThan(0);
    expect(vllmServing.total).toBeLessThan(servingOnly.total);
  });

  it("maintains dynamic/static parity when combining multi-word queries with directory facet filters", () => {
    const filteredCases: Array<Omit<ToolFilters, "sort" | "page">> = [
      { q: "vllm serving", category: "inference", platform: "linux", open: "true", hardware: "gpu" },
      { q: "ollama downloads", category: "inference", hardware: "cpu", open: "true" },
      { q: "vllm 部署", category: "av" },
    ];

    for (const caseFilters of filteredCases) {
      const filters: ToolFilters = { ...caseFilters, sort: "recommended", page: 1 };
      const parsed = parseQuery(filters.q);
      expect(parsed?.tsquery.length ?? 0).toBeGreaterThan(0);
      if (!parsed) continue;

      const dynamicHits = runDynamicSemanticSearch(dynamicRows, filters, parsed);
      const staticDir = queryStaticTools(staticTools, filters, 200);

      expect(dynamicHits.length, `filtered non-empty: ${JSON.stringify(caseFilters)}`).toBeGreaterThan(0);
      expect(staticDir.total, `filtered total parity: ${JSON.stringify(caseFilters)}`).toBe(dynamicHits.length);
      expect(staticDir.items.map((item) => item.slug), `filtered order parity: ${JSON.stringify(caseFilters)}`).toEqual(
        dynamicHits.map((item) => item.slug),
      );
    }
  });
});

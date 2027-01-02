import { readFileSync } from "node:fs";
import path from "node:path";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mountedState = vi.hoisted(() => ({ mounted: false }));
const toolFixtures = vi.hoisted(() => ({
  bySlug: new Map<string, Record<string, unknown>>(),
}));

vi.mock("@/lib/mounted", () => ({
  useMounted: () => mountedState.mounted,
}));

vi.mock("@/modules/content/queries", () => ({
  getTool: async (slug: string) => toolFixtures.bySlug.get(slug) ?? null,
  getRelatedTools: async () => [],
  getToolFeed: async () => [],
}));

import {
  InferYardPlatformLinks,
  InferYardPlatformLinksView,
  resolveInferYardDownloadTarget,
} from "@/components/site/inferyard-download";
import { getCommunityMessages } from "@/lib/i18n/messages/community";
import { INFERYARD_DOWNLOAD_URL } from "@/lib/site";
import {
  detectStudioPlatform,
  fetchInferYardReleaseBrowser,
  parseInferYardReleaseManifest,
  resetInferYardReleaseCache,
  STUDIO_PLATFORM_LABELS,
} from "@/modules/community/inferyard-release";
import { hasDistinctRepoUrl, ToolDetailBody } from "@/views/tool-detail-page";

const ROOT = process.cwd();

function makeToolFixture(overrides: Record<string, unknown>): Record<string, unknown> {
  const now = new Date("2026-12-13T00:00:00.000Z");
  return {
    id: 1,
    slug: "sample-tool",
    name: "Sample Tool",
    tagline: "Local AI sample tool",
    summary: "Sample local AI summary.",
    bestFor: "Local developers",
    highlights: ["Runs locally"],
    category: "resources",
    platforms: ["macos", "windows", "linux"],
    license: "MIT",
    isOpenSource: true,
    pricing: "open",
    hardware: "cpu",
    hardwareNote: null,
    websiteUrl: "https://example.org/sample",
    repoUrl: "https://github.com/example/sample",
    repoFullName: "example/sample",
    docsUrl: null,
    stars: 42,
    starsFetchedAt: now,
    featured: false,
    published: true,
    verifiedAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe("newcomer UX shift-left invariants", () => {
  beforeEach(() => {
    mountedState.mounted = false;
    resetInferYardReleaseCache();
    toolFixtures.bySlug.clear();
  });

  it("keeps /me deleteWarning aligned with the immutable withdrawn_submission_tombstones DB invariant", () => {
    const migrationSql = readFileSync(
      path.join(ROOT, "drizzle/0022_harden_rules_and_invariants.sql"),
      "utf8",
    );
    const deleteFnIdx = migrationSql.indexOf("delete_withdrawn_submission");
    expect(deleteFnIdx).toBeGreaterThan(-1);
    const deleteFnEnd = migrationSql.indexOf("$body$;", deleteFnIdx);
    const deleteFnBody = migrationSql.slice(deleteFnIdx, deleteFnEnd > deleteFnIdx ? deleteFnEnd : undefined);
    expect(deleteFnBody).toContain('INSERT INTO "public"."withdrawn_submission_tombstones"');

    const enWarning = getCommunityMessages("en").submissionCard.deleteWarning;
    const zhWarning = getCommunityMessages("zh").submissionCard.deleteWarning;

    expect(enWarning.toLowerCase()).not.toContain("re-upload the same benchmark");
    expect(enWarning.toLowerCase()).toContain("cannot be re-submitted");
    expect(zhWarning).not.toContain("重新上传同一份测评");
    expect(zhWarning).toContain("不可再次提交");
  });

  it("declares explicit CPU architecture in Studio platform labels and refuses incompatible ARM64 Linux/Windows UAs", () => {
    expect(STUDIO_PLATFORM_LABELS.macos).toMatch(/apple silicon|arm64/i);
    expect(STUDIO_PLATFORM_LABELS.windows).toMatch(/x64|x86_64/i);
    expect(STUDIO_PLATFORM_LABELS.linux).toMatch(/x64|x86_64/i);

    expect(detectStudioPlatform("Mozilla/5.0 (X11; Linux aarch64)", "Linux aarch64")).toBeNull();
    expect(detectStudioPlatform("Mozilla/5.0 (X11; Linux arm64)", "Linux arm64")).toBeNull();
    expect(detectStudioPlatform("Mozilla/5.0 (Windows NT 10.0; ARM64)", "WinARM64")).toBeNull();
  });

  it("renders data-fallback-url on platform links and propagates manifest fetch failure to clickable Releases links after mount", async () => {
    const release = parseInferYardReleaseManifest({
      tag_name: "v0.10.0",
      html_url: "https://github.com/evolocal/inferyard/releases/tag/v0.10.0",
      assets: [
        {
          name: "inferyard-studio-v0.10.0-darwin-arm64.dmg",
          browser_download_url:
            "https://updates.evolocal.ai/releases/v0.10.0/inferyard-studio-v0.10.0-darwin-arm64.dmg",
          fallback_download_url:
            "https://github.com/evolocal/inferyard/releases/download/v0.10.0/inferyard-studio-v0.10.0-darwin-arm64.dmg",
          size: 100,
        },
        {
          name: "inferyard-studio-v0.10.0-windows-amd64.exe",
          browser_download_url:
            "https://updates.evolocal.ai/releases/v0.10.0/inferyard-studio-v0.10.0-windows-amd64.exe",
          size: 100,
        },
        {
          name: "inferyard-studio-v0.10.0-linux-amd64.tar.gz",
          browser_download_url:
            "https://updates.evolocal.ai/releases/v0.10.0/inferyard-studio-v0.10.0-linux-amd64.tar.gz",
          size: 100,
        },
      ],
    })!;

    const target = resolveInferYardDownloadTarget(release, "macos", "en");
    expect(target.title).toContain("Apple Silicon");

    const $loaded = load(
      renderToStaticMarkup(
        createElement(InferYardPlatformLinksView, {
          release,
          platform: "macos",
          locale: "en",
          className: "v-inferyard__platforms",
        }),
      ),
    );
    expect($loaded(`a[href="${release.assets.macos!.url}"]`).attr("data-fallback-url")).toBe(
      release.assets.macos!.fallbackUrl,
    );
    expect($loaded(`a[href="${release.assets.windows!.url}"]`).attr("data-fallback-url")).toBe(
      release.assets.windows!.fallbackUrl,
    );
    expect($loaded(`a[href="${release.assets.linux!.url}"]`).attr("data-fallback-url")).toBe(
      release.assets.linux!.fallbackUrl,
    );

    const failingFetch = vi.fn(async () => new Response("unavailable", { status: 503 }));
    const fetched = await fetchInferYardReleaseBrowser({
      fetchImpl: failingFetch as unknown as typeof fetch,
    });
    expect(fetched).toBeNull();

    mountedState.mounted = false;
    const $ssr = load(
      renderToStaticMarkup(
        createElement(InferYardPlatformLinks, {
          locale: "en",
          className: "v-inferyard__platforms",
        }),
      ),
    );
    expect($ssr("a")).toHaveLength(0);

    mountedState.mounted = true;
    for (const locale of ["en", "zh"] as const) {
      const $mountedFailed = load(
        renderToStaticMarkup(
          createElement(InferYardPlatformLinks, {
            locale,
            className: "v-inferyard__platforms",
          }),
        ),
      );
      expect($mountedFailed(`a[href="${INFERYARD_DOWNLOAD_URL}"]`).length).toBe(1);
    }
  });

  it("renders Studio download CTA on /tools/inferyard and deduplicates identical websiteUrl/repoUrl across header and sidebar", async () => {
    const resourcesDoc = JSON.parse(
      readFileSync(path.join(ROOT, "content/seed/tools/resources.json"), "utf8"),
    ) as { tools: Array<Record<string, unknown>> };
    const inferyardSeed = resourcesDoc.tools.find((item) => item.slug === "inferyard");
    expect(inferyardSeed).toBeDefined();

    const inferyardFixture = makeToolFixture({
      ...inferyardSeed,
      verifiedAt: new Date(String(inferyardSeed!.verifiedAt)),
    });
    const sameUrlFixture = makeToolFixture({
      slug: "same-url-tool",
      name: "Same URL Tool",
      websiteUrl: "https://github.com/example/same-repo/",
      repoUrl: "https://GITHUB.COM/example/same-repo",
      docsUrl: "https://docs.example.org/same",
    });
    const distinctUrlFixture = makeToolFixture({
      slug: "distinct-url-tool",
      name: "Distinct URL Tool",
      websiteUrl: "https://distinct.example.org",
      repoUrl: "https://github.com/example/distinct-repo",
    });

    toolFixtures.bySlug.set("inferyard", inferyardFixture);
    toolFixtures.bySlug.set("same-url-tool", sameUrlFixture);
    toolFixtures.bySlug.set("distinct-url-tool", distinctUrlFixture);

    expect(hasDistinctRepoUrl("https://github.com/a/b/", "https://GITHUB.COM/a/b")).toBe(false);
    expect(hasDistinctRepoUrl("https://a.example.org", "https://github.com/a/b")).toBe(true);

    for (const locale of ["en", "zh"] as const) {
      const $inferyard = load(
        renderToStaticMarkup(
          await ToolDetailBody({ params: Promise.resolve({ slug: "inferyard" }), locale }),
        ),
      );
      expect($inferyard(`header a[href="${INFERYARD_DOWNLOAD_URL}"]`).length).toBe(1);
      expect($inferyard("header").text()).toContain("macOS (Apple Silicon)");
      expect($inferyard('header a[href="https://github.com/evolocal/inferyard"]').length).toBe(1);
      expect($inferyard('aside a[href="https://github.com/evolocal/inferyard"]').length).toBe(1);

      const $same = load(
        renderToStaticMarkup(
          await ToolDetailBody({ params: Promise.resolve({ slug: "same-url-tool" }), locale }),
        ),
      );
      expect($same('header a[href="https://github.com/example/same-repo/"]').length).toBe(1);
      expect($same('header a[href="https://GITHUB.COM/example/same-repo"]').length).toBe(0);
      expect($same('aside a[href="https://github.com/example/same-repo/"]').length).toBe(1);
      expect($same('aside a[href="https://GITHUB.COM/example/same-repo"]').length).toBe(0);

      const $distinct = load(
        renderToStaticMarkup(
          await ToolDetailBody({ params: Promise.resolve({ slug: "distinct-url-tool" }), locale }),
        ),
      );
      expect($distinct('header a[href="https://distinct.example.org"]').length).toBe(1);
      expect($distinct('header a[href="https://github.com/example/distinct-repo"]').length).toBe(1);
      expect($distinct('aside a[href="https://distinct.example.org"]').length).toBe(1);
      expect($distinct('aside a[href="https://github.com/example/distinct-repo"]').length).toBe(1);
    }
  });
});

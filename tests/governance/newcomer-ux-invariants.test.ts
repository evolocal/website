import { readFileSync } from "node:fs";
import path from "node:path";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  InferYardPlatformLinksView,
  resolveInferYardDownloadTarget,
} from "@/components/site/inferyard-download";
import { getCommunityMessages } from "@/lib/i18n/messages/community";
import { INFERYARD_DOWNLOAD_URL } from "@/lib/site";
import {
  detectStudioPlatform,
  parseInferYardReleaseManifest,
  STUDIO_PLATFORM_LABELS,
} from "@/modules/community/inferyard-release";

const ROOT = process.cwd();

describe("newcomer UX shift-left invariants", () => {
  it("keeps /me deleteWarning aligned with the immutable withdrawn_submission_tombstones DB invariant", () => {
    const migrationSql = readFileSync(
      path.join(ROOT, "drizzle/0022_harden_rules_and_invariants.sql"),
      "utf8",
    );
    const deleteFnIdx = migrationSql.indexOf("delete_withdrawn_submission");
    expect(deleteFnIdx).toBeGreaterThan(-1);
    const deleteFnSlice = migrationSql.slice(deleteFnIdx, deleteFnIdx + 1200);
    const writesPermanentTombstone = deleteFnSlice.includes(
      'INSERT INTO "public"."withdrawn_submission_tombstones"',
    );
    expect(writesPermanentTombstone).toBe(true);

    const enWarning = getCommunityMessages("en").submissionCard.deleteWarning;
    const zhWarning = getCommunityMessages("zh").submissionCard.deleteWarning;

    expect(enWarning.toLowerCase()).not.toContain("re-upload the same benchmark");
    expect(zhWarning).not.toContain("重新上传同一份测评");
  });

  it("declares explicit CPU architecture in Studio platform labels and refuses incompatible ARM64 Linux/Windows UAs", () => {
    expect(STUDIO_PLATFORM_LABELS.macos).toMatch(/apple silicon|arm64/i);
    expect(STUDIO_PLATFORM_LABELS.windows).toMatch(/x64|x86_64/i);
    expect(STUDIO_PLATFORM_LABELS.linux).toMatch(/x64|x86_64/i);

    expect(detectStudioPlatform("Mozilla/5.0 (X11; Linux aarch64)", "Linux aarch64")).toBeNull();
    expect(detectStudioPlatform("Mozilla/5.0 (X11; Linux arm64)", "Linux arm64")).toBeNull();
    expect(detectStudioPlatform("Mozilla/5.0 (Windows NT 10.0; ARM64)", "WinARM64")).toBeNull();
  });

  it("exposes visible platform/version target metadata and clickable Releases fallback on unavailable manifest", () => {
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

    const $unavailable = load(
      renderToStaticMarkup(
        createElement(InferYardPlatformLinksView, {
          release: null,
          platform: null,
          locale: "en",
          className: "v-inferyard__platforms",
          ...({ unavailable: true } as Record<string, unknown>),
        }),
      ),
    );
    expect($unavailable(`a[href="${INFERYARD_DOWNLOAD_URL}"]`).length).toBeGreaterThanOrEqual(1);

    const downloadComponentSrc = readFileSync(
      path.join(ROOT, "src/components/site/inferyard-download.tsx"),
      "utf8",
    );
    expect(downloadComponentSrc).toContain("fallbackUrl");
  });

  it("wires Studio download CTAs into /tools/inferyard and deduplicates identical websiteUrl/repoUrl links", () => {
    const toolDetailSrc = readFileSync(path.join(ROOT, "src/views/tool-detail-page.tsx"), "utf8");
    expect(toolDetailSrc).toContain("InferYardDownloadButton");
    expect(toolDetailSrc).toContain("InferYardPlatformLinks");

    const resourcesDoc = JSON.parse(
      readFileSync(path.join(ROOT, "content/seed/tools/resources.json"), "utf8"),
    ) as { tools: Array<{ slug: string; websiteUrl: string; repoUrl?: string | null }> };
    const inferyardEntry = resourcesDoc.tools.find((item) => item.slug === "inferyard");
    expect(inferyardEntry).toBeDefined();
    expect(inferyardEntry?.websiteUrl).toBe(inferyardEntry?.repoUrl);

    expect(toolDetailSrc).toContain("hasDistinctRepoUrl");
  });
});

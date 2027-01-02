import { readFileSync } from "node:fs";
import path from "node:path";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/admin",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

import AdminError from "@/app/(en)/admin/error";
import AdminRootLayout from "@/app/(en)/admin/layout";
import { AdminLoginCard } from "@/components/admin/admin-login-card";
import { hasVisibleToolMatch, ToolRow } from "@/components/site/tool-row";
import {
  COMMUNITY_LOAD_FAILED,
  resolveCommunityErrorMessage,
} from "@/components/site/use-benchmark-data";
import { UserSpaceView } from "@/components/site/user-space-view";
import { LocaleProvider, useLocale } from "@/lib/i18n/context";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import type { ToolListItem } from "@/modules/content/queries";

const SRC_DIR = path.resolve(process.cwd(), "src");

describe("website-2 UI, i18n, and hygiene regression tests", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("wraps /admin in Chinese LocaleProvider and renders AdminError entirely in Chinese", () => {
    function LocaleProbe() {
      return createElement("span", { "data-locale": useLocale() }, useLocale());
    }

    const wrappedHtml = renderToStaticMarkup(
      createElement(
        LocaleProvider,
        { locale: "en" },
        createElement(AdminRootLayout, null, createElement(LocaleProbe)),
      ),
    );
    expect(load(wrappedHtml)("span").attr("data-locale")).toBe("zh");

    const errorHtml = renderToStaticMarkup(
      createElement(
        LocaleProvider,
        { locale: "en" },
        createElement(AdminError, { error: new Error("boom"), reset: () => {} }),
      ),
    );
    const zhError = getCommonMessages("zh").error;
    expect(errorHtml).toContain(zhError.title);
    expect(errorHtml).toContain(zhError.badge);
    expect(errorHtml).toContain(zhError.defaultServerMessage);
    expect(errorHtml).toContain(zhError.retry);
    expect(errorHtml).not.toContain("Unable to load this section");
    expect(errorHtml).not.toContain("Reload");
  });

  it("keeps admin unauthenticated, error, and dashboard views free of internal schema and secret names", () => {
    const forbiddenTerms = [
      "admin_github_accounts",
      "admin-api",
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "GITHUB_DEPLOY_TOKEN",
      "GITHUB_DEPLOY_REPO",
      "Edge Function",
    ];
    const adminFiles = [
      "components/admin/admin-gate.tsx",
      "components/admin/admin-login-card.tsx",
      "components/admin/views/dashboard-view.tsx",
    ];
    for (const rel of adminFiles) {
      const source = readFileSync(path.join(SRC_DIR, rel), "utf8");
      for (const term of forbiddenTerms) {
        expect(source, `${rel} must not expose ${term}`).not.toContain(term);
      }
    }

    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "");
    const loginHtml = renderToStaticMarkup(createElement(AdminLoginCard));
    expect(loginHtml).toContain("当前环境尚未启用管理后台登录服务");
    expect(loginHtml).not.toContain("NEXT_PUBLIC_SUPABASE");
    expect(loginHtml).not.toContain("Supabase");
  });

  it("uses a neutral example login in UserSpaceView empty state instead of a personal handle", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_test");

    const enHtml = renderToStaticMarkup(createElement<{ locale?: "en" | "zh" }>(UserSpaceView, { locale: "en" }));
    expect(enHtml).toContain("/u?login=evolocal");
    expect(enHtml).not.toContain("sunny0826");

    const zhHtml = renderToStaticMarkup(createElement<{ locale?: "en" | "zh" }>(UserSpaceView, { locale: "zh" }));
    expect(zhHtml).toContain("/zh/u?login=evolocal");
    expect(zhHtml).not.toContain("sunny0826");
  });

  it("uses a structured sentinel instead of Chinese literals for community benchmark load failures", () => {
    const enFallback = getBenchmarksMessages("en").community.loadErrorFallback;
    const zhFallback = getBenchmarksMessages("zh").community.loadErrorFallback;

    expect(resolveCommunityErrorMessage(COMMUNITY_LOAD_FAILED, enFallback)).toBe(enFallback);
    expect(resolveCommunityErrorMessage(COMMUNITY_LOAD_FAILED, zhFallback)).toBe(zhFallback);
    expect(resolveCommunityErrorMessage(null, enFallback)).toBe(enFallback);
    expect(resolveCommunityErrorMessage("HTTP 503", enFallback)).toBe("HTTP 503");

    const hookSource = readFileSync(path.join(SRC_DIR, "components/site/use-benchmark-data.ts"), "utf8");
    const shellSource = readFileSync(path.join(SRC_DIR, "components/site/benchmarks-shell.tsx"), "utf8");
    const subsSource = readFileSync(path.join(SRC_DIR, "components/site/benchmarks-submissions-view.tsx"), "utf8");
    expect(hookSource).not.toContain("加载社区实测数据失败");
    expect(shellSource).not.toContain("LEGACY_COMMUNITY_ERROR_ZH");
    expect(shellSource).not.toContain("加载社区实测数据失败");
    expect(subsSource).not.toContain("LEGACY_COMMUNITY_ERROR_ZH");
    expect(subsSource).not.toContain("加载社区实测数据失败");
  });

  it("renders localized English tool name for self-llm in ToolRow and matches visible English query", () => {
    const selfLlm: ToolListItem = {
      slug: "self-llm",
      name: "self-llm（开源大模型食用指南）",
      tagline: "Datawhale 的中文教程，教你本地部署和微调开源大模型",
      category: "resources",
      platforms: ["web"],
      hardware: "none",
      pricing: "open",
      isOpenSource: true,
      license: "Apache-2.0",
      stars: null,
      featured: false,
      verifiedAt: null,
    };

    const enHtml = renderToStaticMarkup(
      createElement("ul", null, createElement(ToolRow, { tool: selfLlm, locale: "en" })),
    );
    expect(enHtml).toContain("self-llm (Open-Source LLM Guide)");
    expect(enHtml).not.toContain("开源大模型食用指南");
    expect(hasVisibleToolMatch(selfLlm, "Open-Source LLM Guide", "en")).toBe(true);

    const zhHtml = renderToStaticMarkup(
      createElement("ul", null, createElement(ToolRow, { tool: selfLlm, locale: "zh" })),
    );
    expect(zhHtml).toContain("self-llm（开源大模型食用指南）");
  });
});

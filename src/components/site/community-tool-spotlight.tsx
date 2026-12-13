import Link from "next/link";
import { ArrowUpRight, Star } from "lucide-react";

import { ToolLogo } from "@/components/site/tool-logo";
import { platformSummary, shortLicense } from "@/components/site/tool-row";
import { ButtonAnchor, ButtonLink } from "@/components/ui/button";
import { CropMarks } from "@/components/ui/crop-marks";
import { asRoute } from "@/lib/routes";
import type { Platform } from "@/modules/content/contracts";

export const COMMUNITY_SPOTLIGHT_SLUG = "inferyard";

export interface CommunitySpotlightTool {
  slug: string;
  name: string;
  tagline: string;
  license: string;
  platforms: readonly Platform[];
  websiteUrl: string;
  repoUrl: string | null;
  stars: number | null;
}

export const COMMUNITY_SPOTLIGHT_FALLBACK: CommunitySpotlightTool = {
  slug: COMMUNITY_SPOTLIGHT_SLUG,
  name: "InferYard",
  tagline: "本社区开源的本地大模型评测与推理管理工作台，纯 Go 原生跨平台",
  license: "MIT",
  platforms: ["macos", "windows", "linux"],
  websiteUrl: "https://github.com/sunny0826/inferyard",
  repoUrl: "https://github.com/sunny0826/inferyard",
  stars: null,
};

const SPOTLIGHT_PILLARS = [
  "纯 Go 零 Python 依赖",
  "冻结中文题集规则评分",
  "硬件推荐与社区测评榜联动",
] as const;

export function CommunityToolSpotlight({ tool }: { tool: CommunitySpotlightTool | null }) {
  const item = tool ?? COMMUNITY_SPOTLIGHT_FALLBACK;
  const hasDetailPage = tool !== null;
  const detailHref = asRoute(`/tools/${item.slug}`);
  const repoHref = item.repoUrl ?? item.websiteUrl;

  return (
    <section
      aria-label="本社区开源项目推荐"
      className="relative mt-7 border border-ink px-5 py-5 sm:px-7 sm:py-6"
    >
      <CropMarks />
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
        <div className="tool-logo-trigger flex min-w-0 items-start gap-4">
          <ToolLogo slug={item.slug} name={item.name} size="lg" eager />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h2 className="font-display text-[22px] leading-7 tracking-[-0.02em] text-ink">
                {hasDetailPage ? (
                  <Link href={detailHref} className="transition-colors duration-150 hover:text-seal">
                    {item.name}
                  </Link>
                ) : (
                  item.name
                )}
              </h2>
              <span className="bg-ink px-1.5 py-0.5 font-mono text-[11px] leading-4 tracking-[0.08em] text-paper">
                社区出品
              </span>
              <span className="font-mono text-xs leading-5 tracking-[0.06em] text-seal">
                开源免费 · {shortLicense(item.license)}
              </span>
            </div>

            <p className="mt-1.5 max-w-[60ch] text-[15px] leading-relaxed text-ink-2 text-pretty">
              {item.tagline}
            </p>

            <ul className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs leading-5 text-ink-3">
              <li>{platformSummary(item.platforms)}</li>
              {SPOTLIGHT_PILLARS.map((pillar) => (
                <li key={pillar} className="inline-flex items-center gap-1.5">
                  <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-seal-pale" aria-hidden />
                  <span>{pillar}</span>
                </li>
              ))}
              {item.stars !== null && (
                <li className="inline-flex items-center gap-1 text-ink-2">
                  <Star className="h-3.5 w-3.5 text-seal" strokeWidth={1.5} aria-hidden />
                  <span>{item.stars.toLocaleString("en-US")}</span>
                </li>
              )}
            </ul>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 lg:shrink-0">
          {hasDetailPage && (
            <ButtonLink href={detailHref} variant="solid" size="sm">
              查看详情
            </ButtonLink>
          )}
          <ButtonLink href="/benchmarks" variant="outline" size="sm">
            社区测评榜
          </ButtonLink>
          <ButtonAnchor href={repoHref} variant={hasDetailPage ? "ghost" : "solid"} size="sm">
            GitHub
            <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden />
          </ButtonAnchor>
        </div>
      </div>
    </section>
  );
}

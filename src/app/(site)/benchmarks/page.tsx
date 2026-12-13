import type { Metadata } from "next";
import Link from "next/link";

import { InferYardGuide } from "@/components/site/benchmarks-inferyard";
import { BenchmarksView } from "@/components/site/benchmarks-view";
import { fetchOfficialCatalogData } from "@/modules/community/official-catalog";

export const metadata: Metadata = {
  title: "实测榜单",
  description:
    "汇总 InferYard 官方基线实测与社区成员提交的本地大模型真实硬件推理速度与题集通过率。",
};

export default async function BenchmarksPage() {
  const { benchmarks: officialBenchmarks, artifactMeta } = await fetchOfficialCatalogData();

  return (
    <section className="page-container pt-4 pb-10 sm:pt-8 lg:pt-10 lg:pb-14">
      <header className="@container mb-3 grid gap-2 sm:mb-5 sm:gap-4 lg:grid-cols-2 lg:gap-0">
        <div className="self-start lg:border-r lg:border-rule-strong lg:py-4 lg:pr-8">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 sm:justify-start sm:gap-x-5">
            <h1 className="text-[28px] leading-[1.2] font-normal tracking-[-0.02em] text-balance text-ink sm:text-[36px]">
              本地 AI 实测榜单
            </h1>
            <Link
              href="/benchmarks/pelican"
              className="shrink-0 font-mono text-xs text-ink-3 hover:text-seal hover:underline"
            >
              鹈鹕画廊 →
            </Link>
          </div>
          <p className="mt-1 max-w-[60ch] text-sm leading-5 text-pretty text-ink-2 sm:mt-2 sm:leading-relaxed">
            汇总 InferYard 官方基线与社区实测。
          </p>
        </div>
        <InferYardGuide />
      </header>
      <BenchmarksView officialBenchmarks={officialBenchmarks} artifactMeta={artifactMeta} />
    </section>
  );
}

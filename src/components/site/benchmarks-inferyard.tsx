import { ChevronDown, Download, Star } from "lucide-react";
import Link from "next/link";

import { ToolLogo } from "@/components/site/tool-logo";
import { ButtonAnchor } from "@/components/ui/button";
import { INFERYARD_DOWNLOAD_URL, INFERYARD_REPO_URL } from "@/lib/site";

export function InferYardGuide() {
  return (
    <aside
      aria-labelledby="inferyard-guide"
      className="min-w-0 border-t border-rule pt-2 lg:border-t-0 lg:pt-0 lg:pl-8"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="tool-logo-trigger flex min-w-0 items-center gap-2 sm:gap-3">
          <ToolLogo slug="inferyard" name="InferYard" size="md" eager className="max-[375px]:size-8" />
          <div className="min-w-0">
            <h2 id="inferyard-guide" className="text-base leading-snug tracking-[-0.01em] text-ink sm:text-lg">
              用 InferYard 参与实测
            </h2>
            <a
              href={INFERYARD_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="block font-mono text-xs break-all text-seal no-underline hover:underline max-[360px]:text-[11px] max-[340px]:text-[10px]"
            >
              {INFERYARD_REPO_URL.replace("https://", "")}
              <span className="sr-only">（在新标签页打开）</span>
            </a>
          </div>
        </div>
        <ButtonAnchor
          href={INFERYARD_REPO_URL}
          title="Star InferYard on GitHub"
          variant="ghost"
          size="sm"
          className="h-11 shrink-0 gap-1.5 px-0 text-xs tracking-normal text-ink-2 normal-case hover:bg-transparent hover:underline lg:h-8"
        >
          <Star size={15} strokeWidth={1.5} aria-hidden />
          <span>
            <span className="max-sm:sr-only">GitHub </span>Star
          </span>
        </ButtonAnchor>
      </div>
      <p className="mt-1 text-sm leading-5 text-pretty text-ink-2 sm:mt-2 sm:leading-relaxed">
        社区开源工具，测本地模型速度和答题质量。
        <span className="hidden sm:inline">分享结果，帮用同款硬件的人选模型。</span>
      </p>
      <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-5 sm:mt-3">
        <ButtonAnchor
          href={INFERYARD_DOWNLOAD_URL}
          size="sm"
          variant="solid"
          className="h-11 gap-1.5 tracking-normal normal-case lg:h-9"
        >
          <Download size={16} strokeWidth={1.5} aria-hidden />
          <span>
            下载 <span className="max-sm:sr-only">InferYard </span>Studio
          </span>
        </ButtonAnchor>
        <details className="group">
          <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 text-[13px] text-seal underline-offset-4 hover:underline lg:min-h-9 [&::-webkit-details-marker]:hidden">
            如何测评并上传
            <ChevronDown
              size={15}
              strokeWidth={1.5}
              aria-hidden
              className="transition-transform duration-150 group-open:rotate-180"
            />
          </summary>
          <div className="flex justify-end pt-4">
            <div className="w-[100cqw] shrink-0 border-t border-rule pt-4">
              <ol className="grid gap-4 text-sm leading-relaxed text-pretty text-ink-2 md:grid-cols-3 md:gap-8">
                <li>
                  <h3 className="mb-1 text-[15px] text-ink">
                    <span aria-hidden className="mr-2 font-mono text-xs text-seal">01</span>安装 Studio
                  </h3>
                  在下载页的 Assets 中找以{" "}
                  <code className="font-mono text-[13px] whitespace-nowrap text-ink">inferyard-studio</code>{" "}
                  开头的安装包。<span className="whitespace-nowrap">macOS 选 .dmg</span>，
                  <span className="whitespace-nowrap">Windows 选 .exe</span>，
                  <span className="whitespace-nowrap">Linux 选 .tar.gz</span>。
                </li>
                <li>
                  <h3 className="mb-1 text-[15px] text-ink">
                    <span aria-hidden className="mr-2 font-mono text-xs text-seal">02</span>运行测评
                  </h3>
                  打开 Studio，在<span className="whitespace-nowrap">「模型 → 推荐」</span>安装模型和引擎。
                  点击<span className="whitespace-nowrap text-ink">「新建测评」</span>，运行默认中文题集。
                </li>
                <li>
                  <h3 className="mb-1 text-[15px] text-ink">
                    <span aria-hidden className="mr-2 font-mono text-xs text-seal">03</span>上传测评摘要
                  </h3>
                  在测评报告中用 GitHub 登录，选择署名或匿名，再点击
                  <span className="whitespace-nowrap text-ink">「推送到社区」</span>。
                </li>
              </ol>
              <p className="mt-4 text-[13px] leading-relaxed text-pretty text-ink-2">
                完整报告留在本机，测评摘要经核实后上榜。可在
                <Link href="/me" className="whitespace-nowrap text-seal hover:underline">
                  「我的空间」
                </Link>
                查看进度。
              </p>
            </div>
          </div>
        </details>
      </div>
    </aside>
  );
}

import { ArrowRight, Cpu, Download, Layers, Star } from "lucide-react";
import Link from "next/link";

import { ToolLogo } from "@/components/site/tool-logo";
import { ButtonAnchor } from "@/components/ui/button";
import { INFERYARD_DOWNLOAD_URL, INFERYARD_REPO_URL } from "@/lib/site";

const FEATURES = [
  {
    icon: <Cpu aria-hidden />,
    title: "按硬件推荐模型",
    detail: "结合可用内存、显存和实测表现，为编程、长文本处理等任务推荐合适的模型。",
  },
  {
    icon: <Layers aria-hidden />,
    title: "运行多种推理引擎",
    detail: "按设备选用 llama.cpp、mlx-lm、vLLM 等引擎，实测不同配置的速度和内存占用。",
  },
  {
    icon: <span className="v-inferyard__magpie" aria-hidden />,
    title: "通过插件接入 Magpie",
    detail: "在 Studio 一键打开接入向导。配置好 InferYard 插件后，Magpie 会自动发现本机运行的模型，供 Agent 直接调用。",
  },
] as const;

export function LandingInferYard() {
  return (
    <section id="inferyard" className="v-inferyard v-container" aria-labelledby="inferyard-title">
      <div className="v-inferyard__grid">
        <div>
          <div className="v-inferyard__title @container">
            <ToolLogo slug="inferyard" name="InferYard" size="lg" />
            <h2 id="inferyard-title">InferYard</h2>
            <ButtonAnchor
              href={INFERYARD_REPO_URL}
              title="Star InferYard on GitHub"
              className="h-11 gap-1.5 border-rule-strong px-2 font-sans text-sm tracking-normal text-seal normal-case hover:border-seal hover:bg-seal-tint hover:text-seal @md:px-3"
            >
              <Star aria-hidden />
              <span>
                Star<span className="@max-md:sr-only"> on GitHub</span>
              </span>
            </ButtonAnchor>
          </div>
          <p>
            InferYard 是 EvoLocal Lab 社区开发的开源 AI 工作台。用它挑选模型、启动本地推理服务，还能把实测结果分享给使用同款硬件的人。
          </p>
          <div className="v-inferyard__actions">
            <a href={INFERYARD_DOWNLOAD_URL} className="v-btn">
              <Download aria-hidden />
              <span>下载 <span className="sr-only">InferYard </span>Studio</span>
            </a>
            <Link href="/benchmarks" className="v-text-link">
              查看实测榜单 <ArrowRight aria-hidden />
            </Link>
          </div>
          <div className="v-inferyard__platforms">macOS · Windows · Linux</div>
        </div>
        <dl className="v-inferyard__features">
          {FEATURES.map(({ icon, title, detail }) => (
            <div key={title}>
              <dt>{icon}{title}</dt>
              <dd>{detail}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

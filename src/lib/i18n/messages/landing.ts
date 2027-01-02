import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";

export interface LandingMessages {
  metaTitle: string;
  skipToMain: string;
  hero: {
    line1Prefix: string;
    line1Accent: string;
    line1Suffix: string;
    line2: string;
    exploreDirectory: string;
    benchmarks: string;
  };
  entriesAria: string;
  inferyard: {
    description: string;
    starTitle: string;
    starLabel: string;
    starSuffix: string;
    downloadPrefix: string;
    downloadProduct: string;
    projectDetails: string;
    viewBenchmarks: string;
    features: {
      recommendTitle: string;
      recommendDetail: string;
      enginesTitle: string;
      enginesDetail: string;
      endpointTitle: string;
      endpointDetail: string;
    };
  };
  hardware: {
    sectionTitle: string;
    bottleneckLabel: string;
    backendsLabel: string;
    guideTitle: string;
    guideLink: string;
    showAllHardware: string;
    showLessHardware: string;
  };
}

const LANDING_MESSAGES: Record<Locale, LandingMessages> = {
  en: {
    metaTitle: "Run AI on Your Own Hardware",
    skipToMain: "Skip to main content",
    hero: {
      line1Prefix: "Run ",
      line1Accent: "AI",
      line1Suffix: " on",
      line2: "Your Own Hardware",
      exploreDirectory: "Explore Directory",
      benchmarks: "Benchmarks",
    },
    entriesAria: "Start here",
    inferyard: {
      description:
        "InferYard is an open-source local AI workbench built by the EvoLocal Lab community. Pick models for your machine, launch local inference servers, and share real benchmark results with peers on similar hardware. Studio ships with the matching inferyard CLI, kept in sync automatically.",
      starTitle: "Star InferYard on GitHub",
      starLabel: "Star",
      starSuffix: " on GitHub",
      downloadPrefix: "Download",
      downloadProduct: "Studio",
      projectDetails: "Project Details",
      viewBenchmarks: "View Benchmarks",
      features: {
        recommendTitle: "Hardware-Aware Recommendations",
        recommendDetail:
          "Matches available RAM, VRAM, and real benchmark data to recommend models for coding, long-context work, and everyday chat.",
        enginesTitle: "Multiple Inference Engines",
        enginesDetail:
          "Runs llama.cpp, mlx-lm, vLLM, and more depending on your hardware, measuring speed and memory footprint across configs.",
        endpointTitle: "Local OpenAI API & MCP Endpoint",
        endpointDetail:
          "Expose a single local OpenAI-compatible API and MCP endpoint so coding agents, IDE assistants, and chat apps can connect directly.",
      },
    },
    hardware: {
      sectionTitle: "Memory First, Bandwidth Next",
      bottleneckLabel: "Primary limit",
      backendsLabel: "Common stack",
      guideTitle: "Three questions before choosing",
      guideLink: "Calculate VRAM & bandwidth from Hugging Face",
      showAllHardware: "Show all hardware comparisons",
      showLessHardware: "Show less",
    },
  },
  zh: {
    metaTitle: "把 AI 跑在自己的设备上",
    skipToMain: "跳到正文",
    hero: {
      line1Prefix: "把 ",
      line1Accent: "AI",
      line1Suffix: " 跑在",
      line2: "自己的设备上",
      exploreDirectory: "探索工具目录",
      benchmarks: "实测榜单",
    },
    entriesAria: "从这里开始",
    inferyard: {
      description:
        "InferYard 是 EvoLocal Lab 社区开发的开源 AI 工作台。用它挑选模型、启动本地推理服务，还能把实测结果分享给使用同款硬件的人。下载 Studio 即内置同版本 inferyard CLI，随更新自动同步。",
      starTitle: "在 GitHub 上为 InferYard 标星",
      starLabel: "标星",
      starSuffix: " · GitHub",
      downloadPrefix: "下载",
      downloadProduct: "Studio",
      projectDetails: "项目详情",
      viewBenchmarks: "查看实测榜单",
      features: {
        recommendTitle: "按硬件推荐模型",
        recommendDetail: "结合可用内存、显存和实测表现，为编程、长文本处理等任务推荐合适的模型。",
        enginesTitle: "运行多种推理引擎",
        enginesDetail: "按设备选用 llama.cpp、mlx-lm、vLLM 等引擎，实测不同配置的速度和内存占用。",
        endpointTitle: "统一本地 OpenAI API 与 MCP 网关",
        endpointDetail:
          "一键暴露本地 OpenAI 兼容 API 与 MCP 接口，让编程客户端、IDE 助手和聊天应用直接接入本机模型。",
      },
    },
    hardware: {
      sectionTitle: "先看内存，再看带宽",
      bottleneckLabel: "主要限制",
      backendsLabel: "常用技术",
      guideTitle: "选型前的三个问题",
      guideLink: "从 Hugging Face 算清显存与带宽",
      showAllHardware: "展开全部硬件对比",
      showLessHardware: "收起",
    },
  },
};

export function getLandingMessages(locale: Locale = DEFAULT_LOCALE): LandingMessages {
  return LANDING_MESSAGES[locale];
}

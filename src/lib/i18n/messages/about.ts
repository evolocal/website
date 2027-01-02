import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";

export interface AboutStageCopy {
  index: string;
  name: string;
  gateLabel: string;
  desc: string;
}

export interface AboutMessages {
  metaTitle: string;
  metaDescription: string;
  heroLine1: string;
  heroLine2: string;
  heroLead: (siteName: string) => string;
  pillarsHeading: string;
  pillarsNote: string;
  pillars: ReadonlyArray<{
    index: string;
    href: "/directory" | "/benchmarks" | "/blog" | "/feed";
    title: string;
    description: string;
  }>;
  qualityHeading: string;
  qualityNote: string;
  qualityCanvasAria: string;
  qualityStages: readonly AboutStageCopy[];
  polarityAria: string;
  inclusionTitle: string;
  inclusionTag: string;
  inclusionGates: ReadonlyArray<{ index: string; title: string; desc: string }>;
  refusalsTitle: string;
  refusalsTag: string;
  refusals: ReadonlyArray<{ index: string; title: string; desc: string }>;
  followHeading: string;
  followSub: string;
  socialAria: string;
  channels: {
    feedbackName: string;
    feedbackDesc: string;
    rssName: string;
    rssDesc: string;
    rssSr: string;
    issuesName: string;
    issuesDesc: string;
    repoName: string;
    repoDesc: string;
  };
}

const ABOUT_MESSAGES: Record<Locale, AboutMessages> = {
  en: {
    metaTitle: "About",
    metaDescription:
      "EvoLocal Lab focuses on local and self-hosted AI: what we include, how facts are verified, and what we intentionally leave out.",
    heroLine1: "Run AI on your own hardware,",
    heroLine2: "with the evidence laid flat on the table.",
    heroLead: (siteName) =>
      `${siteName} is our community site and public benchmark hub for local and self-hosted AI, paired with InferYard — our open-source desktop and CLI workbench for running and benchmarking local LLMs. Browse verified tools, compare real-world hardware runs, read original technical essays, and follow curated open-source updates.`,
    pillarsHeading: "What's Here",
    pillarsNote: "SITE STRUCTURE",
    pillars: [
      {
        index: "01",
        href: "/directory",
        title: "Directory",
        description:
          "Curated inference engines, chat clients, local RAG stacks, coding agents, image, and speech tools — filterable by category, platform, hardware tier, pricing, and open-source status.",
      },
      {
        index: "02",
        href: "/benchmarks",
        title: "Benchmarks",
        description:
          "Official and community benchmark runs collected with InferYard (our open-source local LLM workbench). Filter by hardware, model, or engine to compare generation speed, pass rates, and memory footprint.",
      },
      {
        index: "03",
        href: "/blog",
        title: "Blog",
        description:
          "Original deep dives into VRAM math, memory bandwidth, quantization formats, and runtime internals, with a dedicated RSS feed.",
      },
      {
        index: "04",
        href: "/feed",
        title: "Feed",
        description:
          "Ongoing updates from official blogs, GitHub releases, papers, and technical discussions — filterable by source and type, plus RSS.",
      },
    ],
    qualityHeading: "How Entries Are Verified",
    qualityNote: "SIGNAL PIPELINE",
    qualityCanvasAria: "Interactive signal filtering workflow diagram",
    qualityStages: [
      {
        index: "01",
        name: "Curated Source Pool",
        gateLabel: "SOURCE GATE",
        desc: "Feed items update on a schedule from a vetted source list rather than scanning the open web indiscriminately.",
      },
      {
        index: "02",
        name: "Tiered Publishing & Summaries",
        gateLabel: "TRIAGE",
        desc: "Core official release channels publish directly; other items are reviewed and summarized before appearing.",
      },
      {
        index: "03",
        name: "Dated Verification & Upstream Links",
        gateLabel: "ATTRIBUTION",
        desc: "Every directory entry records the date its facts were checked against official documentation, linking directly to the website, repository, and docs.",
      },
    ],
    polarityAria: "Inclusion criteria and non-goals",
    inclusionTitle: "Inclusion Criteria",
    inclusionTag: "INCLUDED",
    inclusionGates: [
      {
        index: "01",
        title: "Local or Self-Hosted Only",
        desc: "Projects must directly support running AI locally or in a self-hosted environment. Cloud-only services are excluded.",
      },
      {
        index: "02",
        title: "Actively Maintained",
        desc: "Projects with active commits or releases. Abandoned or long-unmaintained repositories are not listed.",
      },
      {
        index: "03",
        title: "Verifiable Facts",
        desc: "Licenses, supported platforms, and positioning must be verifiable from official sites, repositories, or documentation.",
      },
      {
        index: "04",
        title: "Quality Over Volume",
        desc: "Selected for practical usability and maintenance quality rather than padding entry counts.",
      },
    ],
    refusalsTitle: "What We Don't Do",
    refusalsTag: "BOUNDARIES",
    refusals: [
      {
        index: "01",
        title: "No Full-Text Reposting",
        desc: "We provide structured guides and comparisons while keeping original docs and announcements at their official sources.",
      },
      {
        index: "02",
        title: "No One-Size-Fits-All Verdict",
        desc: "Different hardware and workflows have real trade-offs. We lay out facts and measurements so readers can decide.",
      },
      {
        index: "03",
        title: "No Unverified Numbers",
        desc: "VRAM requirements, context limits, and licenses follow official documentation — never guesswork.",
      },
      {
        index: "04",
        title: "No Hype Chasing",
        desc: "We skip unverified rumors and reserve space for reproducible local setups and real measurements.",
      },
    ],
    followHeading: "Stay in the loop — feedback welcome.",
    followSub:
      "Follow updates via RSS or our social channels, or submit corrections and tool suggestions on GitHub or through the feedback form.",
    socialAria: "EvoLocal Lab social channels",
    channels: {
      feedbackName: "Site Feedback",
      feedbackDesc: "Sign in to submit bug reports, feature ideas, or model requests and track status",
      rssName: "RSS Feed",
      rssDesc: "Subscribe to all published local AI updates",
      rssSr: " (RSS XML feed)",
      issuesName: "GitHub Issues",
      issuesDesc: "Report catalog corrections or suggest a local AI tool",
      repoName: "Open Source Repo",
      repoDesc: "Inspect site source code and revision history",
    },
  },
  zh: {
    metaTitle: "关于本站",
    metaDescription: "EvoLocal Lab 关注本地与自托管 AI：这里收录什么、如何核实事实，以及明确不做什么。",
    heroLine1: "把 AI 跑在自己的设备上，",
    heroLine2: "把选型依据摊在台面上。",
    heroLead: (siteName) =>
      `${siteName} 是专注于本地与自托管 AI 的社区站点与公开实测中心；InferYard 则是本社区开源的本地大模型推理与实测工作台（提供桌面端 Studio 与 CLI）。你可以在工具目录里挑选应用，在实测榜单上对比模型表现，也可以阅读原创博客、追踪最新动态。`,
    pillarsHeading: "这里有什么",
    pillarsNote: "站内结构",
    pillars: [
      {
        index: "01",
        href: "/directory",
        title: "工具目录",
        description:
          "收录推理引擎、聊天客户端、本地知识库、编程助手、图像与语音等应用，支持按分类、平台、算力门槛、收费方式与开源状态筛选。",
      },
      {
        index: "02",
        href: "/benchmarks",
        title: "实测榜单",
        description:
          "汇集 InferYard（本社区开源的本地大模型推理与实测工作台）官方和社区的实测结果。按硬件、模型或推理引擎筛选，对比生成速度、测评集通过率和资源占用。",
      },
      {
        index: "03",
        href: "/blog",
        title: "博客",
        description:
          "本站独家原创长文与实战拆解，围绕显存、带宽、量化与推理细节算清真实边界，并提供独立 RSS 订阅。",
      },
      {
        index: "04",
        href: "/feed",
        title: "最新动态",
        description:
          "持续跟进官方博客、版本发布、论文与社区讨论，支持按来源和类型筛选，并提供 RSS 订阅。",
      },
    ],
    qualityHeading: "核实与筛选流程",
    qualityNote: "信息质控",
    qualityCanvasAria: "信息筛选流程交互示意",
    qualityStages: [
      {
        index: "01",
        name: "固定来源跟进",
        gateLabel: "来源筛选",
        desc: "动态仅从持续维护的来源列表定时更新，不面向全网泛收资讯。",
      },
      {
        index: "02",
        name: "分级发布与整理",
        gateLabel: "审核整理",
        desc: "少数官方核心渠道的更新直接发布；其余内容经筛选核对后上线，补充中文标题与导读。",
      },
      {
        index: "03",
        name: "标明核实日期与出处",
        gateLabel: "回链呈现",
        desc: "每个工具条目均标注对照官方资料核对的日期。项目信息会随版本变化，详情页始终保留官网、仓库与文档链接，以原文为准。",
      },
    ],
    polarityAria: "收录标准与不做事项",
    inclusionTitle: "收录标准",
    inclusionTag: "收录门槛",
    inclusionGates: [
      {
        index: "01",
        title: "仅限本地或自托管",
        desc: "项目须直接服务于在本地设备或自托管环境运行 AI，纯云端服务不收。",
      },
      {
        index: "02",
        title: "保持活跃维护",
        desc: "仍有持续提交或版本发布，不收录长期停更或无人维护的项目。",
      },
      {
        index: "03",
        title: "事实可查证",
        desc: "许可证、支持平台与核心定位都能对照官网、仓库或官方文档确认。",
      },
      {
        index: "04",
        title: "同类择优",
        desc: "按实际可用性与维护质量取舍，不为扩充条目数凑量。",
      },
    ],
    refusalsTitle: "这个站不做什么",
    refusalsTag: "边界声明",
    refusals: [
      {
        index: "01",
        title: "不搬运原文",
        desc: "站内只提供中文导览与对比，原文与项目资料始终保留在官方出处。",
      },
      {
        index: "02",
        title: "不给唯一结论",
        desc: "不同硬件与场景各有取舍，差异与实测数据摊在台面上，结论留给读者判断。",
      },
      {
        index: "03",
        title: "不发无据数字",
        desc: "显存门槛、上下文与授权条款均以官方文档为准，不凭印象估数。",
      },
      {
        index: "04",
        title: "不追短期传闻",
        desc: "不为制造热度反复转载未经验证的消息，把版面留给可复现的本地实践。",
      },
    ],
    followHeading: "保持关注，欢迎反馈。",
    followSub: "可以通过 RSS 或社交媒体持续跟进更新，也可以在 GitHub 或站内反馈提交条目勘误与工具收录建议。",
    socialAria: "EvoLocal Lab 社交媒体渠道",
    channels: {
      feedbackName: "站内反馈",
      feedbackDesc: "登录后提交问题反馈、功能建议或模型需求并跟踪处理进展",
      rssName: "RSS 订阅",
      rssDesc: "订阅站内已发布的全部动态",
      rssSr: "（RSS XML 订阅源）",
      issuesName: "GitHub Issues",
      issuesDesc: "提交条目勘误或工具收录建议",
      repoName: "开源仓库",
      repoDesc: "查看站点源码与维护记录",
    },
  },
};

export function getAboutMessages(locale: Locale = DEFAULT_LOCALE): AboutMessages {
  return ABOUT_MESSAGES[locale];
}

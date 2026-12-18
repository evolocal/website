import type { BenchmarksMessages, ResolvedGroupBy } from "@/lib/i18n/messages/benchmarks";
import type { BenchmarkTab } from "@/modules/community/benchmark-rows";

function zhRowUnit(tab: BenchmarkTab): string {
  return tab === "aggregates" ? "组" : "条";
}

function zhGroupUnit(groupBy: ResolvedGroupBy, kind: BenchmarkTab = "official"): string {
  if (groupBy === "model") return "个模型";
  if (groupBy === "hardware") return "种硬件";
  if (groupBy === "engine") return "种引擎";
  if (groupBy === "quant") return "种量化";
  return zhRowUnit(kind);
}

export const BENCHMARKS_ZH_MESSAGES: BenchmarksMessages = {
  page: {
    metaTitle: "实测榜单",
    metaDescription:
      "汇总 InferYard 官方基线实测与社区成员提交的本地大模型真实硬件推理速度与题集通过率。",
    heading: "本地 AI 实测榜单",
    pelicanLink: "鹈鹕画廊 →",
    subtitle: "汇总 InferYard 官方基线与社区实测。",
  },
  pelicanPage: {
    metaTitle: "鹈鹕画廊",
    metaDescription: "社区成员用本地大模型跑 zh-svg-pelican 题包生成的 SVG 作品：一只骑自行车的鹈鹕。",
    heading: "鹈鹕画廊",
    introBeforePrompt: "同一道题交给不同的本地模型：",
    promptText: "Generate an animated SVG of a pelican riding a bicycle",
    introAfterPrompt: "。这道题只展示作品，不打分。点击作品可以放大查看动画。",
    backToBenchmarks: "← 返回实测榜单",
  },
  pelicanGallery: {
    zoomAria: (caption) => `放大查看：${caption}`,
    reasoningOn: "推理 ON",
    anonymous: "匿名",
    verifiedDate: (date) => `核实 ${date}`,
    loadErrorFallback: "加载作品失败",
    unconfigured: "当前环境未配置 Supabase 客户端变量，社区作品将在配置完成后自动加载。",
    loadingSr: "正在加载社区作品",
    empty:
      "还没有已核实的作品。用 InferYard 跑一次 zh-svg-pelican 题包并分享到社区，核实后作品就会出现在这里。",
    countSummary: (total) => `共 ${total} 幅 · 按核实时间排序`,
    loadingMore: "加载中...",
    loadMore: (shown, total) => `加载更多（已显示 ${shown}${total !== null ? ` / ${total}` : ""}）`,
  },
  inferyardGuide: {
    heading: "用 InferYard 参与实测",
    opensInNewTabSr: "（在新标签页打开）",
    starTitle: "Star InferYard on GitHub",
    starPrefixSr: "GitHub ",
    starLabel: "Star",
    descriptionMain: "社区开源工具，测本地模型速度和答题质量。",
    descriptionExtra: "分享结果，帮用同款硬件的人选模型。",
    downloadPrefix: "下载 ",
    downloadProductSr: "InferYard ",
    downloadProduct: "Studio",
    projectDetails: "项目详情",
    howToSummary: "如何测评并上传",
    step1Title: "安装 Studio",
    step1BeforeCode: "在下载页的 Assets 中找以 ",
    step1AfterCode: " 开头的安装包。",
    step1Mac: "macOS 选 .dmg",
    step1Win: "Windows 选 .exe",
    step1Linux: "Linux 选 .tar.gz",
    step1Sep: "，",
    step1End: "。安装包已内置同版本 inferyard CLI，随 Studio 更新自动同步。",
    step2Title: "运行测评",
    step2BeforeNav: "打开 Studio，在",
    step2Nav: "「模型 → 推荐」",
    step2Between: "安装模型和引擎。点击",
    step2Action: "「新建测评」",
    step2AfterAction: "，运行默认中文题集。",
    step3Title: "上传测评摘要",
    step3BeforeAction: "在测评报告中用 GitHub 登录，选择署名或匿名，再点击",
    step3Action: "「推送到社区」",
    step3AfterAction: "。",
    footerBeforeLink: "完整报告留在本机，测评摘要经核实后上榜。可在",
    footerLinkLabel: "「我的空间」",
    footerAfterLink: "查看进度。",
  },
  summary: {
    noRecords: "暂无记录",
    totalRunsLabel: "收录实测",
    totalRunsNote: (official, community) => `官方 ${official} · 社区 ${community}`,
    modelsLabel: "覆盖模型",
    modelsNote: (hardware, engines, quants) =>
      `${hardware} 种硬件 · ${engines} 种引擎 · ${quants} 种量化`,
    bestPassLabel: "最高通过率",
    bestSpeedLabel: "最高速度",
    lowestMemoryLabel: "最低资源占用",
    ramPrefix: "内存",
    vramPrefix: "显存",
    bestLatencyLabel: "最低延迟 P50",
  },
  toolbar: {
    searchAria: "搜索实测记录",
    searchPlaceholder: "搜索模型、作者、仓库、平台、量化、硬件或引擎...",
    manageSubmissions: "管理我的提交",
    hardwareFilterAria: "按硬件筛选",
    allHardware: "全部硬件",
    engineFilterAria: "按引擎筛选",
    allEngines: "全部引擎",
    quantFilterAria: "按量化筛选",
    allQuants: "全部量化",
    suiteFilterAria: "按测评套件筛选",
    allSuites: "全部套件",
    allOptionLabel: (allLabel, kinds, total) => `${allLabel} · ${kinds} 种 (${total})`,
    allTriggerMeta: (kinds) => `${kinds} 种`,
    unlabeledQuant: "未标注量化",
    groupLabel: "分组",
    groupAria: "分组维度",
    groupByLabels: {
      auto: "默认",
      model: "按模型",
      hardware: "按硬件",
      engine: "按引擎",
      quant: "按量化",
      none: "不分组",
    },
    platformLabel: "平台",
    platformAll: "全部",
    reasoningLabel: "推理",
    reasoningAll: "不限",
    reasoningOff: "关闭",
    reasoningOn: "开启",
    sortLabel: "排序",
    sortLabels: {
      pass_rate: "通过率",
      speed: "速度",
      memory: "占用",
      latency: "延迟",
      date: "日期",
      os_windows: "Windows",
      os_linux: "Linux",
      os_macos: "macOS",
    },
    sortActiveAria: (label, dir) => `${label}，${dir === "asc" ? "升序" : "降序"}，点击切换`,
    reset: "重置",
  },
  tabs: {
    tablistAria: "实测数据来源",
    items: {
      official: {
        tab: "官方基线",
        title: "官方目录基线实测",
        empty: "没有符合当前条件的官方基线实测记录。",
      },
      aggregates: {
        tab: "社区聚合",
        title: "社区同硬件聚合中位数",
        empty:
          "暂无符合条件的社区聚合实测。在 InferYard Studio 或 CLI 登录并分享已封存测评后，经核实即可在此汇总。",
      },
      submissions: {
        tab: "社区明细",
        title: "最新收录社区实测",
        empty: "暂无符合条件的社区单条实测记录。",
      },
    },
  },
  community: {
    unconfigured: "当前环境未配置 Supabase 客户端变量，社区实测数据将在配置完成后自动加载。",
    loading: "正在加载社区实测数据...",
    loadErrorFallback: "加载社区实测数据失败",
    partialLoadedNotice: (total, loaded) =>
      `社区记录共 ${total} 条，本页已加载最近的 ${loaded} 条，筛选与统计仅基于已加载部分。`,
    clearAllFilters: "清除全部条件",
  },
  columns: {
    official: { pass: "通过率", speed: "速度", memory: "内存 / 显存", latency: "延迟", trailing: "实测日期" },
    aggregates: {
      pass: "中位通过率",
      speed: "中位速度",
      memory: "中位内存 / 显存",
      latency: "中位延迟",
      trailing: "样本 / 更新",
    },
    submissions: {
      pass: "通过率",
      speed: "速度",
      memory: "内存 / 显存",
      latency: "延迟",
      trailing: "贡献者 / 日期",
    },
  },
  table: {
    modelAuthor: "模型 / 作者",
    hardwareEngine: "硬件 / 引擎",
    sameModel: "↳ 同一模型",
    collapse: "收起",
    expandMore: (count, groupBy) => {
      if (groupBy === "model") return `另有 ${count} 个硬件 / 引擎配置`;
      if (groupBy === "hardware") return `另有 ${count} 个同硬件记录`;
      if (groupBy === "engine") return `另有 ${count} 个同引擎记录`;
      if (groupBy === "quant") return `另有 ${count} 个同量化记录`;
      return `另有 ${count} 个记录`;
    },
    groupHeadingPrefix: { hardware: "硬件", engine: "引擎", quant: "量化" },
    groupHeadingCount: (count) => `${count} 条`,
    formatRowCount: (tab, count) => `${count} ${zhRowUnit(tab)}`,
    formatGroupCount: (groupBy, count) => `${count} ${zhGroupUnit(groupBy)}`,
    shown: (shown, total, kind, groupBy) => `已显示 ${shown} / ${total} ${zhGroupUnit(groupBy, kind)}`,
    shownWithUnit: (shown, total, unit) => `已显示 ${shown} / ${total} ${unit}`,
    showMore: (count, kind, groupBy) => `再显示 ${count} ${zhGroupUnit(groupBy, kind)}`,
    showMoreWithUnit: (count, unit) => `再显示 ${count} ${unit}`,
    showAll: "全部显示",
    detailsColumn: "详情",
    showDetails: "详情",
    hideDetails: "收起",
    mobileShowDetails: "查看测试条件与分项",
    mobileHideDetails: "收起详情",
    detailsToggleAria: (open, model) =>
      `${open ? "收起" : "详情"}：${model} 测试条件与分项得分`,
    mobileDetailsToggleAria: (open, model) =>
      `${open ? "收起详情" : "查看测试条件与分项"}：${model}`,
  },
  rowDetail: {
    conditionsHeading: "测试条件与口径摘要",
    categoriesHeading: "题类分项得分",
    suiteBundleLabel: "题集 / 题包版本",
    scorerLabel: "评分器版本",
    engineBackendLabel: "引擎 / 后端",
    reasoningLabel: "推理模式",
    reasoningOn: "开启",
    reasoningOff: "关闭",
    contextLabel: "上下文长度",
    speedLabel: "速度指标明细",
    primaryMetric: (metric) => `主指标 ${metric}`,
    decodePrefix: "解码",
    outputPrefix: "端到端",
    iqrPrefix: "四分位 P25–P75",
    latencyLabel: "延迟细项",
    memoryLabel: "峰值资源",
    ramPrefix: "内存",
    vramPrefix: "显存",
    hardwareLabel: "测试硬件",
    artifactIdLabel: "制品 ID",
    samplesLabel: "聚合样本",
    dateLabels: {
      official: "实测时间",
      aggregates: "更新时间",
      submissions: "核实时间",
    },
    categoryLabels: {
      instruction: "指令遵循",
      extraction: "信息提取",
      qa: "知识问答",
      math: "数学计算",
      classification: "文本分类",
      structured: "结构化输出",
      os_windows: "Windows",
      os_linux: "Linux",
      os_macos: "macOS",
    },
    summaryBoundaryNote:
      "当前页展示经核实的测评摘要，完整逐题明细与本地报告保留在运行设备本机。",
  },
  hardware: {
    unknownLabel: "未识别硬件",
    unknownNote: "未采集到设备型号，仅供参考且不参与同硬件聚合",
  },
  cells: {
    ram: "内存",
    vram: "显存",
    reasoningOn: "推理 ON",
    aggregateSamples: (samples, contributors) => `n=${samples} · ${contributors} 人`,
    anonymousContributor: "匿名贡献者",
  },
  modelCells: {
    platformTitle: (full, repo) => `${full}：${repo}`,
    platformSr: (full, repo) => `（${full} 模型主页 ${repo}，在新标签页打开）`,
    quantByPrefix: " · 量化 ",
  },
};

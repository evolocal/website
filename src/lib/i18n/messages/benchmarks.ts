import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { BENCHMARKS_ZH_MESSAGES } from "@/lib/i18n/messages/benchmarks-zh";
import { PELICAN_EN_MESSAGES } from "@/lib/i18n/messages/pelican";
import type { GroupBy } from "@/modules/community/benchmark-dimensions";
import {
  isUnknownHardware,
  type BenchmarkTab,
  type SortDir,
  type SortKey,
} from "@/modules/community/benchmark-rows";
import type {
  LaunchTuningAnswerClass,
  LaunchTuningMode,
  LaunchTuningSource,
} from "@/modules/community/launch-config";

export type ResolvedGroupBy = Exclude<GroupBy, "auto">;

export interface BenchmarkColumnLabels {
  pass: string;
  speed: string;
  memory: string;
  latency: string;
  trailing: string;
}

export interface BenchmarkTabCopy {
  tab: string;
  title: string;
  empty: string;
}

function pluralEn(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function enRowUnit(tab: BenchmarkTab, count: number): string {
  return tab === "aggregates"
    ? count === 1 ? "group" : "groups"
    : count === 1 ? "run" : "runs";
}

function enGroupUnit(groupBy: ResolvedGroupBy, count: number, kind: BenchmarkTab = "official"): string {
  if (groupBy === "model") return count === 1 ? "model" : "models";
  if (groupBy === "hardware") return count === 1 ? "device" : "devices";
  if (groupBy === "engine") return count === 1 ? "engine" : "engines";
  if (groupBy === "quant") return count === 1 ? "quant" : "quants";
  return enRowUnit(kind, count);
}

function typedRecord<K extends string, V>(record: Record<K, V>): Record<K, V> {
  return record;
}

const EN_MESSAGES = {
  page: {
    metaTitle: "Benchmarks",
    metaDescription:
      "Official InferYard baselines and community-submitted local LLM benchmarks comparing real hardware throughput, pass rates, memory footprint, and latency.",
    heading: "Local AI Benchmarks",
    pelicanLink: "Pelican Gallery →",
    subtitle: "Official InferYard baselines and verified community runs.",
  },
  pelicanPage: PELICAN_EN_MESSAGES.pelicanPage,
  pelicanGallery: PELICAN_EN_MESSAGES.pelicanGallery,
  inferyardGuide: {
    heading: "Benchmark with InferYard",
    opensInNewTabSr: " (opens in a new tab)",
    starTitle: "Star InferYard on GitHub",
    starPrefixSr: "GitHub ",
    starLabel: "Star",
    descriptionMain: "Open-source tool to measure local inference speed and deterministic task pass rates.",
    descriptionExtra: " Share results to help peers on matching hardware choose models.",
    downloadPrefix: "Download ",
    downloadProductSr: "InferYard ",
    downloadProduct: "Studio",
    projectDetails: "Project details",
    howToSummary: "How to benchmark & upload",
    step1Title: "Install Studio",
    step1BeforeCode: "Download the installer starting with ",
    step1AfterCode: ". Pick ",
    step1Mac: ".dmg for macOS",
    step1Win: ".exe for Windows",
    step1Linux: ".tar.gz for Linux",
    step1Sep: ", ",
    step1End:
      ". The package includes the matching inferyard CLI, kept in sync automatically with Studio updates.",
    step2Title: "Run a benchmark",
    step2BeforeNav: "Open Studio and install a model and engine under ",
    step2Nav: "Models → Recommended",
    step2Between: ". Click ",
    step2Action: "New Benchmark",
    step2AfterAction: " and run the default zh-core suite.",
    step3Title: "Upload summary",
    step3BeforeAction:
      "Sign in with GitHub on the report page, choose public or anonymous attribution, then click ",
    step3Action: "Push to Community",
    step3AfterAction: ".",
    footerBeforeLink:
      "Full reports stay on your machine; summaries appear on the leaderboard after verification. Track status in ",
    footerLinkLabel: "My Space",
    footerAfterLink: ".",
    agentSkillTitle: "Run & Submit via AI Coding Agent (Skill)",
    agentSkillShortTitle: "Agent Skill",
    agentSkillDesc:
      "Give this skill to your coding agent to install InferYard CLI, run a compliant formal benchmark, and upload results with launch parameters.",
    agentSkillCopyPrompt: "Copy Agent Prompt",
    agentSkillCopyCli: "Copy CLI Install",
    agentSkillCopyCliUnix: "CLI (sh)",
    agentSkillCopyCliWin: "CLI (ps1)",
    agentSkillCopied: "Copied",
    agentSkillPrompt: (skillUrl: string) =>
      `Read ${skillUrl} and follow it to install InferYard CLI (if missing), run a formal benchmark on my local model, and upload the verified result to the EvoLocal Lab community leaderboard.`,
  },
  summary: {
    noRecords: "No records",
    loading: "Loading...",
    totalRunsLabel: "Total Runs",
    totalRunsNote: (official: number, community: number) => `Official ${official} · Community ${community}`,
    officialScopeNote: "Official baselines",
    submissionsScopeNote: "Community runs",
    aggregatesScopeNote: (groups: number) => `Community · ${pluralEn(groups, "group")}`,
    modelsLabel: "Models",
    modelsNote: (hardware: number, engines: number, quants: number) =>
      `${pluralEn(hardware, "device")} · ${pluralEn(engines, "engine")} · ${pluralEn(quants, "quant")}`,
    bestPassLabel: "Top Pass Rate",
    bestSpeedLabel: "Top Speed",
    lowestMemoryLabel: "Lowest Footprint",
    ramPrefix: "RAM",
    vramPrefix: "VRAM",
    bestLatencyLabel: "Lowest Latency P50",
    tunedSummaryLabel: "Auto-Tuning",
    tunedCountNote: (tuned: number, exact: number) =>
      exact > 0 ? `${tuned} tuned (${exact} exact)` : `${tuned} tuned`,
    bestExactGainLabel: "Top exact gain",
    bestTunedGainLabel: "Top tuned gain",
    filterTunedOnly: "Tuned only",
    filterShowAll: "Show all",
  },
  toolbar: {
    searchAria: "Search benchmark runs",
    searchPlaceholder: "Search models, authors, repos, hosts, quant, hardware, or engines...",
    manageSubmissions: "Manage Submissions",
    hardwareFilterAria: "Filter by hardware",
    allHardware: "All hardware",
    engineFilterAria: "Filter by engine",
    allEngines: "All engines",
    quantFilterAria: "Filter by quantization",
    allQuants: "All quants",
    suiteFilterAria: "Filter by benchmark suite",
    allSuites: "All suites",
    agentFilterAria: "Filter by agent",
    allAgents: "All agents",
    agentLabel: "Agent",
    contextTierFilterAria: "Filter by context tier",
    allContextTiers: "All context tiers",
    contextTierLabel: "Context",
    allOptionLabel: (allLabel: string, kinds: number, total: number) => `${allLabel} · ${kinds} (${total})`,
    allTriggerMeta: (kinds: number) => String(kinds),
    unlabeledQuant: "Unlabeled",
    groupLabel: "Group",
    groupAria: "Group by",
    groupByLabels: typedRecord<GroupBy, string>({
      auto: "Default",
      model: "By model",
      hardware: "By hardware",
      engine: "By engine",
      quant: "By quant",
      none: "Flat",
    }),
    platformLabel: "Host",
    platformAll: "All",
    reasoningLabel: "Reasoning",
    reasoningAll: "Any",
    reasoningOff: "Off",
    reasoningOn: "On",
    tuningLabel: "Tuning",
    tuningAll: "All",
    tuningTuned: "Tuned",
    tuningExact: "Exact only",
    sortLabel: "Sort",
    sortLabels: typedRecord<SortKey, string>({
      pass_rate: "Pass rate",
      speed: "Speed",
      tuning_gain: "Tuning gain",
      memory: "Memory",
      latency: "Latency",
      date: "Date",
      os_windows: "Windows",
      os_linux: "Linux",
      os_macos: "macOS",
      vision_ocr: "Document OCR",
      vision_chart: "Chart Reading",
      vision_struct: "Structural",
      vision_spatial: "Spatial",
      vision_dev_multi: "Dev Multi-Image",
      cold_prefill: "Cold Prefill",
      warm_ttft: "Warm TTFT",
      cache_hit: "KV Cache Hit",
      tool_valid: "Tool Valid",
    }),
    sortActiveAria: (label: string, dir: SortDir) =>
      `${label}, ${dir === "asc" ? "ascending" : "descending"}, click to toggle`,
    reset: "Reset",
  },
  tabs: {
    tablistAria: "Benchmark data sources",
    items: typedRecord<BenchmarkTab, BenchmarkTabCopy>({
      official: {
        tab: "Official Baselines",
        title: "Official Catalog Baselines",
        empty: "No official baseline records match the current filters.",
      },
      aggregates: {
        tab: "Community Medians",
        title: "Community Hardware Medians",
        empty:
          "No matching community medians yet. Sign in via InferYard Studio or CLI to share sealed runs — verified results aggregate here.",
      },
      submissions: {
        tab: "Community Runs",
        title: "Latest Verified Community Runs",
        empty: "No individual community runs match the current filters.",
      },
    }),
  },
  community: {
    unconfigured:
      "Supabase client variables are not configured in this environment. Community benchmark data will load automatically once configured.",
    loading: "Loading community benchmark data...",
    loadErrorFallback: "Failed to load community benchmark data",
    partialLoadedNotice: (total: number, loaded: number) =>
      `Showing the latest ${loaded} of ${total} community records. Filters and summary stats apply to loaded rows only.`,
    clearAllFilters: "Clear all filters",
  },
  columns: typedRecord<BenchmarkTab, BenchmarkColumnLabels>({
    official: { pass: "Pass Rate", speed: "Speed", memory: "RAM / VRAM", latency: "Latency", trailing: "Measured" },
    aggregates: {
      pass: "Median Pass",
      speed: "Median Speed",
      memory: "Median Mem",
      latency: "Median Lat.",
      trailing: "Samples / Updated",
    },
    submissions: {
      pass: "Pass Rate",
      speed: "Speed",
      memory: "RAM / VRAM",
      latency: "Latency",
      trailing: "Contributor / Date",
    },
  }),
  table: {
    modelAuthor: "Model / Author",
    hardwareEngine: "Hardware / Engine",
    sameModel: "↳ Same model",
    collapse: "Collapse",
    expandMore: (count: number, groupBy: ResolvedGroupBy) => {
      if (groupBy === "model") return pluralEn(count, "more config");
      if (groupBy === "hardware") return `${count} more on this hardware`;
      if (groupBy === "engine") return `${count} more on this engine`;
      if (groupBy === "quant") return `${count} more with this quant`;
      return pluralEn(count, "more run");
    },
    expandMoreAgentModel: (count: number) => pluralEn(count, "more config"),
    groupHeadingPrefix: typedRecord<Exclude<ResolvedGroupBy, "model" | "none">, string>({
      hardware: "Hardware",
      engine: "Engine",
      quant: "Quant",
    }),
    groupHeadingCount: (count: number) => pluralEn(count, "run"),
    formatRowCount: (tab: BenchmarkTab, count: number) => `${count} ${enRowUnit(tab, count)}`,
    formatGroupCount: (groupBy: ResolvedGroupBy, count: number) => `${count} ${enGroupUnit(groupBy, count)}`,
    shown: (shown: number, total: number, kind: BenchmarkTab, groupBy: ResolvedGroupBy) =>
      `Showing ${shown} / ${total} ${enGroupUnit(groupBy, total, kind)}`,
    shownWithUnit: (shown: number, total: number, unit: string) => `Showing ${shown} / ${total} ${unit}`,
    showMore: (count: number, kind: BenchmarkTab, groupBy: ResolvedGroupBy) =>
      `Show ${count} more ${enGroupUnit(groupBy, count, kind)}`,
    showMoreWithUnit: (count: number, unit: string) => `Show ${count} more ${unit}`,
    showAll: "Show all",
    detailsColumn: "Details",
    showDetails: "Details",
    hideDetails: "Hide",
    mobileShowDetails: "Test conditions & breakdown",
    mobileHideDetails: "Hide details",
    detailsToggleAria: (open: boolean, model: string) =>
      `${open ? "Hide" : "Details"}: ${model} test conditions & breakdown`,
    mobileDetailsToggleAria: (open: boolean, model: string) =>
      `${open ? "Hide details" : "Test conditions & breakdown"}: ${model}`,
  },
  rowDetail: {
    conditionsHeading: "Test Conditions & Scope",
    categoriesHeading: "Category Breakdown",
    suiteBundleLabel: "Suite / Bundle",
    scorerLabel: "Scorer",
    engineBackendLabel: "Engine / Backend",
    reasoningLabel: "Reasoning",
    reasoningOn: "On",
    reasoningOff: "Off",
    contextLabel: "Context",
    speedLabel: "Speed Metrics",
    primaryMetric: (metric: string) => `Primary: ${metric}`,
    decodePrefix: "Decode",
    outputPrefix: "Output",
    iqrPrefix: "P25–P75",
    latencyLabel: "Latency",
    memoryLabel: "Peak Memory",
    ramPrefix: "RAM",
    vramPrefix: "VRAM",
    hardwareLabel: "Hardware",
    publisherLabel: "Publisher",
    derivedFromLabel: "Derived From",
    artifactIdLabel: "Artifact ID",
    samplesLabel: "Samples",
    dateLabels: typedRecord<BenchmarkTab, string>({
      official: "Measured",
      aggregates: "Updated",
      submissions: "Verified",
    }),
    categoryLabels: typedRecord<string, string>({
      instruction: "Instruction",
      extraction: "Extraction",
      qa: "QA",
      math: "Math",
      classification: "Classification",
      structured: "Structured",
      os_windows: "Windows",
      os_linux: "Linux",
      os_macos: "macOS",
      vision_ocr: "Document OCR",
      vision_chart: "Chart Reading",
      vision_struct: "Structural Understanding",
      vision_spatial: "Spatial Reasoning",
      vision_dev_multi: "Dev & Multi-Image",
    }),
    launchConfigHeading: "Launch Command & Parameters",
    recommendedLaunchHeading: "Recommended Launch Config",
    copyCommand: "Copy Command",
    copiedCommand: "Copied",
    launchInInferYard: "Launch in InferYard",
    launchInInferYardHint: "Opens InferYard Studio with this model and launch parameters prefilled",
    reproduceInInferYard: "Reproduce",
    reproduceInInferYardHint: "Opens InferYard Studio prefilled to re-run this benchmark suite",
    reproduceCliLabel: "Reproduce via CLI",
    copyReproduceCommand: "Copy eval CLI",
    modelPlaceholderHint: "Replace <model> with your local model path.",
    configPlaceholderHint: "Replace <config> with your local Strata model config file path.",
    mmprojPlaceholderHint: "Replace <mmproj> with your local multimodal projector file path.",
    launchArgsLabel: "Args",
    launchEnvLabel: "Env",
    launchRequestParamsLabel: "Request",
    tuningDiffLegend: "Δ changed by tuning",
    launchFallbackNotice:
      "InferYard Studio didn't open (not installed or an older version without inferyard:// support).",
    launchFallbackDownload: "Download / Update Studio",
    launchFallbackDismiss: "Dismiss notice",
    summaryBoundaryNote:
      "This page displays verified benchmark summaries; full per-case breakdowns and local reports stay on the device that ran them.",
  },
  hardware: {
    unknownLabel: "Unidentified hardware",
    unknownNote: "Hardware model not captured; reference only, excluded from hardware aggregates",
  },
  tuning: {
    badgeGeneric: "Tuned",
    badgeByClass: typedRecord<LaunchTuningAnswerClass, string>({
      exact: "Tuned · Exact",
      placement: "Tuned · Placement",
      nonrepeatable: "Tuned · Non-repeatable",
      quality: "Tuned · Lossy",
    }),
    classLabel: typedRecord<LaunchTuningAnswerClass, string>({
      exact: "Exact",
      placement: "Placement",
      nonrepeatable: "Non-repeatable",
      quality: "Lossy",
    }),
    sourceLabel: typedRecord<LaunchTuningSource, string>({
      strata_auto: "Strata Auto-Tune",
      splash_auto: "Splash Auto-Tune",
      llama_cpp_auto: "llama.cpp Auto-Tune",
      mlx_lm_auto: "mlx-lm Auto-Tune",
      vllm_auto: "vLLM Auto-Tune",
      inferyard_sweep: "InferYard Sweep",
      manual: "Manual Tune",
    }),
    modeLabel: typedRecord<LaunchTuningMode, string>({
      quick: "Quick mode",
      thorough: "Thorough mode",
    }),
    tooltipGeneric: "Run used tuned launch parameters.",
    tooltipByClass: typedRecord<LaunchTuningAnswerClass, string>({
      exact: "Tuned for speed without changing model answers compared to standard settings.",
      placement:
        "Tuned layer placement or memory layout; answers may differ slightly from standard settings.",
      nonrepeatable:
        "Tuned with non-deterministic runtime optimizations; repeated runs on the same prompt may vary slightly.",
      quality:
        "Tuned with quality-trading optimizations; answers may differ noticeably from standard settings.",
    }),
    formatTooltipMeta: (parts: readonly string[]) => ` (${parts.join(", ")})`,
    panelHeading: "Tuning Comparison",
    baselineLabel: "Baseline",
    tunedLabel: "Tuned",
    strategyMetaLabel: "Strategy: ",
    consistencyMetaLabel: "Answer parity: ",
    changedCountMeta: (count: number) => `Changed params: ${count}`,
    aggregateComparisonNote:
      "Recommended recipe and tuning comparison come from the best tuned submission in this bucket; table speed and pass rate are bucket medians.",
  },
  cells: {
    ram: "RAM",
    vram: "VRAM",
    reasoningOn: "Reasoning ON",
    aggregateSamples: (samples: number, contributors: number) =>
      `n=${samples} · ${pluralEn(contributors, "user")}`,
    anonymousContributor: "Anonymous",
  },
  modelCells: {
    platformTitle: (full: string, repo: string) => `${full}: ${repo}`,
    platformSr: (full: string, repo: string) => ` (${full} model page ${repo}, opens in a new tab)`,
    quantByPrefix: " · Quant ",
    derivedFrom: (model: string) => `Based on ${model}`,
  },
  security: {
    revokedHeading: "Security Notice · Model Revoked",
    launchDisabledLabel: "Launch disabled for security",
    advisoryIdLabel: "Advisory",
    viewAdvisory: "View security advisory",
  },
  memoryOverride: {
    badge: "Mem override",
    tooltip: "Memory limit overridden",
    detailLabel: "Memory Limit",
  },
  launchHint: {
    peakLabel: "Peak",
    medianPeakLabel: "Median peak",
    recommended: (gb: number, unit: string) => `Rec. ${gb} GB+ ${unit}`,
    refHardware: (hw: string) => `Ref. ${hw}`,
    units: { unified: "unified", vram: "VRAM", ram: "RAM" },
  },
};

export type BenchmarksMessages = typeof EN_MESSAGES;

const BENCHMARKS_MESSAGES: Record<Locale, BenchmarksMessages> = {
  en: EN_MESSAGES,
  zh: BENCHMARKS_ZH_MESSAGES,
};

export function getBenchmarksMessages(locale: Locale = DEFAULT_LOCALE): BenchmarksMessages {
  return BENCHMARKS_MESSAGES[locale];
}

export function formatHardwareDisplay(
  hardwareKey: string,
  hardwareLabel?: string | null,
  locale: Locale = DEFAULT_LOCALE,
): string {
  if (isUnknownHardware(hardwareKey, hardwareLabel)) {
    return getBenchmarksMessages(locale).hardware.unknownLabel;
  }
  return hardwareLabel?.trim() || hardwareKey;
}

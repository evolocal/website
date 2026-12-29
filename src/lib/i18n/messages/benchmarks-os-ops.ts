import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksAgentInteractionMessages } from "@/lib/i18n/messages/benchmarks-agent-interaction";
import { AGENT_INTERACTION_SUITE, VISION_SUITE } from "@/modules/community/suites";
import { OS_OPS_SUITE, type OsOpsKey } from "@/modules/community/os-ops";

export interface BenchmarksOsOpsMessages {
  suiteLabels: Record<string, string>;
  summaryTopLabels: Record<OsOpsKey, string>;
  breakdownAria: string;
}

const EN_OS_OPS_MESSAGES: BenchmarksOsOpsMessages = {
  suiteLabels: {
    [OS_OPS_SUITE]: "zh-os-ops · OS Ops",
    [VISION_SUITE]: "zh-vision · Vision",
    [AGENT_INTERACTION_SUITE]: getBenchmarksAgentInteractionMessages("en").suiteLabel,
  },
  summaryTopLabels: {
    os_windows: "Top Windows",
    os_linux: "Top Linux",
    os_macos: "Top macOS",
  },
  breakdownAria: "Pass rate by operating system",
};

const ZH_OS_OPS_MESSAGES: BenchmarksOsOpsMessages = {
  suiteLabels: {
    [OS_OPS_SUITE]: "zh-os-ops · 系统运维",
    [VISION_SUITE]: "zh-vision · 视觉多模态",
    [AGENT_INTERACTION_SUITE]: getBenchmarksAgentInteractionMessages("zh").suiteLabel,
  },
  summaryTopLabels: {
    os_windows: "Windows 最高通过率",
    os_linux: "Linux 最高通过率",
    os_macos: "macOS 最高通过率",
  },
  breakdownAria: "分系统通过率",
};

const MESSAGES: Record<Locale, BenchmarksOsOpsMessages> = {
  en: EN_OS_OPS_MESSAGES,
  zh: ZH_OS_OPS_MESSAGES,
};

export function getBenchmarksOsOpsMessages(
  locale: Locale = DEFAULT_LOCALE,
): BenchmarksOsOpsMessages {
  return MESSAGES[locale];
}

export function formatSuiteOptionLabel(
  suiteKey: string,
  fallbackLabel: string,
  locale: Locale = DEFAULT_LOCALE,
): string {
  return MESSAGES[locale].suiteLabels[suiteKey] ?? fallbackLabel;
}

"use client";

import { useState, useSyncExternalStore } from "react";
import { Check, Copy, ExternalLink, Terminal } from "lucide-react";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { SITE_URL } from "@/lib/site";

const SKILL_PATH = "/.well-known/agent-skills/benchmark-and-submit-model/SKILL.md";
const CLI_INSTALL_SH = "curl -fsSL https://updates.evolocal.ai/install.sh | sh";
const CLI_INSTALL_PS1 = "irm https://updates.evolocal.ai/install.ps1 | iex";

const noopSubscribe = () => () => {};
const getClientIsWindows = () =>
  typeof navigator !== "undefined" && /windows/i.test(navigator.userAgent);
const getServerIsWindows = () => false;

export function BenchmarksAgentSkillBar({ locale = DEFAULT_LOCALE }: { locale?: Locale }) {
  const [copiedMode, setCopiedMode] = useState<"prompt" | "cli" | null>(null);
  const isWindows = useSyncExternalStore(
    noopSubscribe,
    getClientIsWindows,
    getServerIsWindows,
  );

  const t = getBenchmarksMessages(locale).inferyardGuide;
  const skillUrl = `${SITE_URL.replace(/\/+$/, "")}${SKILL_PATH}`;
  const agentPrompt = t.agentSkillPrompt(skillUrl);
  const cliCmd = isWindows ? CLI_INSTALL_PS1 : CLI_INSTALL_SH;
  const cliLabel = isWindows ? t.agentSkillCopyCliWin : t.agentSkillCopyCliUnix;

  const copyText = async (mode: "prompt" | "cli", value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedMode(mode);
      setTimeout(() => setCopiedMode((cur) => (cur === mode ? null : cur)), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-rule pt-2 text-xs">
      <span className="inline-flex items-center gap-1 font-medium text-ink-2">
        <Terminal size={13} strokeWidth={1.5} aria-hidden className="shrink-0 text-seal" />
        <span>{t.agentSkillShortTitle}</span>
      </span>
      <button
        type="button"
        onClick={() => copyText("prompt", agentPrompt)}
        title={t.agentSkillDesc}
        className="inline-flex h-7 cursor-pointer items-center gap-1 border border-rule bg-surface px-2 text-xs font-medium text-ink transition-colors hover:border-ink"
      >
        {copiedMode === "prompt" ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
        <span>{copiedMode === "prompt" ? t.agentSkillCopied : t.agentSkillCopyPrompt}</span>
      </button>
      <button
        type="button"
        onClick={() => copyText("cli", cliCmd)}
        title={cliCmd}
        className="inline-flex h-7 cursor-pointer items-center gap-1 border border-rule bg-surface px-2 font-mono text-xs text-ink-2 transition-colors hover:border-ink hover:text-ink"
      >
        {copiedMode === "cli" ? <Check size={12} aria-hidden /> : <Copy size={12} aria-hidden />}
        <span>{copiedMode === "cli" ? t.agentSkillCopied : cliLabel}</span>
      </button>
      <a
        href={SKILL_PATH}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 font-mono text-xs text-seal no-underline hover:underline"
      >
        <span>SKILL.md</span>
        <ExternalLink size={11} strokeWidth={1.5} aria-hidden />
      </a>
    </div>
  );
}

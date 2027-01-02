"use client";

import { Check, Copy, Terminal } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { INFERYARD_INSTALL_COMMAND } from "@/lib/site";
import { cn } from "@/lib/utils";

export function CliInstallSnippet({
  locale = DEFAULT_LOCALE,
  className,
}: {
  locale?: Locale;
  className?: string;
}) {
  const copy = getCommonMessages(locale).inferyardDownload;
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = () => {
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) return;
    void navigator.clipboard
      .writeText(INFERYARD_INSTALL_COMMAND)
      .then(() => {
        setCopied(true);
        if (timerRef.current !== null) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setCopied(false), 1800);
      })
      .catch(() => {});
  };

  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-between gap-rel-tight border border-rule bg-surface-subtle px-inset-nested-sm py-inset-control-compact-y",
        className,
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-rel-tight">
        <span className="inline-flex shrink-0 items-center gap-rel-atomic font-mono text-xs text-ink-3">
          <Terminal className="h-3.5 w-3.5 text-seal" strokeWidth={1.5} aria-hidden="true" />
          <span>{copy.cliInstallLabel}</span>
        </span>
        <code className="min-w-0 break-all font-mono text-xs text-ink">
          {INFERYARD_INSTALL_COMMAND}
        </code>
      </div>
      <button
        type="button"
        onClick={handleCopy}
        aria-label={copied ? copy.copiedCommand : copy.copyCommand}
        className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-rel-atomic rounded-none border border-rule-strong bg-transparent px-inset-micro-x font-mono text-xs text-ink-2 transition-colors hover:border-ink hover:bg-ink hover:text-paper"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 text-seal" strokeWidth={1.5} aria-hidden="true" />
        ) : (
          <Copy className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
        )}
        <span>{copied ? copy.copiedCommand : copy.copyCommand}</span>
      </button>
    </div>
  );
}

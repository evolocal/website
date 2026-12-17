"use client";

import { AlertTriangle, Check, ChevronDown, ChevronUp, Copy, Terminal } from "lucide-react";
import { useState } from "react";

import { ScrollArea } from "@/components/ui/scroll-area";

import { extractDiagnosticsSummary } from "./feedback-diagnostics";

export function FeedbackDiagnosticsBox({
  diagnostics,
  onCopyError,
}: {
  diagnostics: Record<string, unknown>;
  onCopyError: (message: string) => void;
}) {
  const summary = extractDiagnosticsSummary(diagnostics);
  const [showRawJson, setShowRawJson] = useState(() => !summary?.hasStructuredContent);
  const [copiedKey, setCopiedKey] = useState<"json" | "log" | null>(null);

  if (!summary) return null;

  const copyText = async (text: string, key: "json" | "log") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2000);
    } catch {
      onCopyError("复制失败，请手动选中诊断内容复制。");
    }
  };

  return (
    <section aria-label="诊断信息" className="border border-rule bg-ink/[0.02]">
      <div className="flex flex-wrap items-center justify-between gap-rel-tight border-b border-rule px-inset-nested py-inset-row-y">
        <div className="flex items-center gap-2 font-mono text-xs text-ink-2">
          <Terminal size={14} strokeWidth={1.5} className="text-ink-3" aria-hidden="true" />
          <span>诊断信息</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void copyText(JSON.stringify(diagnostics, null, 2), "json")}
            className="inline-flex cursor-pointer items-center gap-1 border border-rule-strong bg-paper px-2 py-1 font-mono text-[11px] text-ink transition-colors duration-150 hover:border-ink hover:bg-seal-tint hover:text-seal"
          >
            {copiedKey === "json" ? (
              <>
                <Check size={14} strokeWidth={1.5} aria-hidden="true" />
                已复制 JSON
              </>
            ) : (
              <>
                <Copy size={14} strokeWidth={1.5} aria-hidden="true" />
                复制 JSON
              </>
            )}
          </button>

          <button
            type="button"
            aria-expanded={showRawJson}
            onClick={() => setShowRawJson((prev) => !prev)}
            className="inline-flex cursor-pointer items-center gap-1 border border-rule px-2 py-1 font-mono text-[11px] text-ink-2 transition-colors duration-150 hover:border-ink hover:text-ink"
          >
            <span>原始 JSON</span>
            {showRawJson ? (
              <ChevronUp size={14} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <ChevronDown size={14} strokeWidth={1.5} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {summary.hasStructuredContent && (
        <div className="space-y-rel-cluster p-inset-nested">
          {summary.errorHeadline && (
            <div className="flex items-start gap-rel-group border-l-2 border-l-amber bg-amber/[0.08] px-inset-nested-sm py-inset-row-compact-y text-sm leading-relaxed text-ink">
              <AlertTriangle
                size={15}
                strokeWidth={1.5}
                className="mt-rel-atomic shrink-0 text-amber"
                aria-hidden="true"
              />
              <span className="break-words">{summary.errorHeadline}</span>
            </div>
          )}

          {summary.limitations.length > 0 && (
            <div>
              <p className="font-mono text-[11px] tracking-[0.06em] text-ink-3">限制原因</p>
              <ul className="mt-rel-tight list-disc space-y-rel-atomic pl-4 text-[13px] leading-relaxed text-ink-2">
                {summary.limitations.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          )}

          {summary.errorDetailText && (
            <div>
              <p className="font-mono text-[11px] tracking-[0.06em] text-ink-3">错误详情</p>
              <p className="mt-rel-tight break-words border border-rule bg-paper px-inset-nested-sm py-inset-row-compact-y font-mono text-xs leading-5 text-ink">
                {summary.errorDetailText}
              </p>
            </div>
          )}

          {summary.errorDetails.length > 0 && (
            <div>
              <p className="font-mono text-[11px] tracking-[0.06em] text-ink-3">错误详情</p>
              <dl className="mt-rel-tight grid gap-x-rel-cluster gap-y-rel-tight sm:grid-cols-2">
                {summary.errorDetails.map((entry) => (
                  <div key={entry.key} className="min-w-0 font-mono text-xs">
                    <dt className="inline text-ink-3">{entry.label}：</dt>
                    <dd className="inline break-all text-ink">{entry.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          {summary.logTail && (
            <div>
              <div className="flex items-center justify-between gap-2">
                <p className="font-mono text-[11px] tracking-[0.06em] text-ink-3">日志尾部</p>
                <button
                  type="button"
                  onClick={() => void copyText(summary.logTail!, "log")}
                  className="inline-flex cursor-pointer items-center gap-1 font-mono text-[11px] text-ink-3 transition-colors duration-150 hover:text-ink"
                >
                  {copiedKey === "log" ? (
                    <>
                      <Check size={14} strokeWidth={1.5} aria-hidden="true" />
                      已复制日志
                    </>
                  ) : (
                    <>
                      <Copy size={14} strokeWidth={1.5} aria-hidden="true" />
                      复制日志
                    </>
                  )}
                </button>
              </div>
              <ScrollArea
                axis="y"
                overscrollContain
                className="mt-rel-tight border border-rule bg-paper"
                viewportClassName="max-h-52 py-inset-nested-sm pl-inset-nested-sm"
              >
                <pre className="font-mono text-xs leading-5 break-words whitespace-pre-wrap text-ink">
                  {summary.logTail}
                </pre>
              </ScrollArea>
            </div>
          )}

          {summary.extraEnv.length > 0 && (
            <dl className="flex flex-wrap gap-x-rel-cluster gap-y-rel-atomic border-t border-rule/80 pt-rel-group font-mono text-[11px] text-ink-3">
              {summary.extraEnv.map((entry) => (
                <div key={entry.key}>
                  <dt className="inline">{entry.label} </dt>
                  <dd className="inline text-ink-2">{entry.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}

      {showRawJson && (
        <ScrollArea
          axis="both"
          overscrollContain
          className={`bg-paper ${summary.hasStructuredContent ? "border-t border-rule" : ""}`}
          viewportClassName="max-h-80 p-4"
        >
          <pre className="w-max min-w-full font-mono text-xs leading-5 text-ink-2">
            {JSON.stringify(diagnostics, null, 2)}
          </pre>
        </ScrollArea>
      )}
    </section>
  );
}

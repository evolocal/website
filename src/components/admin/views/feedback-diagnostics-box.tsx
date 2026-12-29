"use client";

import { AlertTriangle, Check, ChevronDown, ChevronUp, Copy, Terminal } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { FactGrid } from "@/components/ui/fact-grid";
import { IconButton } from "@/components/ui/icon-button";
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
  const { logTail } = summary;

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
    <section aria-label="诊断信息" className="border-t border-rule pt-rel-block">
      <div className="flex flex-wrap items-center justify-between gap-rel-tight">
        <div className="flex items-center gap-rel-tight font-mono text-xs text-ink-2">
          <Terminal size={14} strokeWidth={1.5} className="text-ink-3" aria-hidden="true" />
          <span>诊断信息</span>
        </div>

        <div className="flex items-center gap-rel-atomic">
          <IconButton
            variant="ghost"
            size="sm"
            label={copiedKey === "json" ? "已复制 JSON" : "复制诊断 JSON"}
            className="max-sm:min-h-11 max-sm:min-w-11"
            onClick={async () => {
              await copyText(JSON.stringify(diagnostics, null, 2), "json");
            }}
          >
            {copiedKey === "json" ? (
              <Check size={14} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <Copy size={14} strokeWidth={1.5} aria-hidden="true" />
            )}
          </IconButton>

          <Button
            variant="ghost"
            size="sm"
            aria-expanded={showRawJson}
            onClick={() => setShowRawJson((prev) => !prev)}
            className="text-xs text-ink-2 max-sm:min-h-11"
          >
            <span>原始 JSON</span>
            {showRawJson ? (
              <ChevronUp size={14} strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <ChevronDown size={14} strokeWidth={1.5} aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>

      {summary.hasStructuredContent && (
        <div className="mt-rel-cluster space-y-rel-cluster">
          {summary.errorHeadline && (
            <div className="flex items-start gap-rel-group border-s-2 border-s-amber bg-amber/[0.08] px-inset-nested-sm py-inset-row-compact-y text-sm leading-relaxed text-ink">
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
              <ul className="mt-rel-tight list-disc space-y-rel-atomic ps-4 text-[13px] leading-relaxed text-ink-2">
                {summary.limitations.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </div>
          )}

          {summary.errorDetailText && (
            <div>
              <p className="font-mono text-[11px] tracking-[0.06em] text-ink-3">错误详情</p>
              <p className="mt-rel-tight break-words bg-surface-subtle px-inset-nested-sm py-inset-row-compact-y font-mono text-xs leading-5 text-ink">
                {summary.errorDetailText}
              </p>
            </div>
          )}

          {summary.errorDetails.length > 0 && (
            <div>
              <p className="mb-rel-tight font-mono text-[11px] tracking-[0.06em] text-ink-3">
                错误详情
              </p>
              <FactGrid
                columns={2}
                density="compact"
                items={summary.errorDetails.map((entry) => ({
                  key: entry.key,
                  label: entry.label,
                  value: entry.value,
                  mono: true,
                }))}
              />
            </div>
          )}

          {logTail && (
            <div>
              <div className="flex items-center justify-between gap-rel-tight">
                <p className="font-mono text-[11px] tracking-[0.06em] text-ink-3">日志尾部</p>
                <IconButton
                  variant="ghost"
                  size="sm"
                  label={copiedKey === "log" ? "已复制日志" : "复制日志"}
                  className="max-sm:min-h-11 max-sm:min-w-11"
                  onClick={async () => {
                    await copyText(logTail, "log");
                  }}
                >
                  {copiedKey === "log" ? (
                    <Check size={14} strokeWidth={1.5} aria-hidden="true" />
                  ) : (
                    <Copy size={14} strokeWidth={1.5} aria-hidden="true" />
                  )}
                </IconButton>
              </div>
              <ScrollArea
                axis="y"
                overscrollContain
                label="诊断日志尾部"
                className="mt-rel-atomic bg-surface-subtle"
                viewportClassName="max-h-52 py-inset-nested-sm ps-inset-nested-sm"
              >
                <pre className="font-mono text-xs leading-5 break-words whitespace-pre-wrap text-ink">
                  {logTail}
                </pre>
              </ScrollArea>
            </div>
          )}

          {summary.extraEnv.length > 0 && (
            <FactGrid
              columns={3}
              density="compact"
              className="border-t border-rule pt-rel-group"
              items={summary.extraEnv.map((entry) => ({
                key: entry.key,
                label: entry.label,
                value: entry.value,
                mono: true,
              }))}
            />
          )}
        </div>
      )}

      {showRawJson && (
        <ScrollArea
          axis="both"
          overscrollContain
          label="诊断原始 JSON"
          className={
            summary.hasStructuredContent
              ? "mt-rel-cluster bg-surface-subtle"
              : "mt-rel-tight bg-surface-subtle"
          }
          viewportClassName="max-h-80 p-inset-nested"
        >
          <pre className="w-max min-w-full font-mono text-xs leading-5 text-ink-2">
            {JSON.stringify(diagnostics, null, 2)}
          </pre>
        </ScrollArea>
      )}
    </section>
  );
}

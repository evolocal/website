"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";

interface ExpandableErrorCellOptionalProps {
  label?: string;
  maxPreviewChars?: number;
}

interface ExpandableErrorCellProps extends ExpandableErrorCellOptionalProps {
  text: string | null;
}

const DEFAULT_PREVIEW_CHARS = 56;

export function ExpandableErrorCell({
  text,
  label = "异常详情",
  maxPreviewChars = DEFAULT_PREVIEW_CHARS,
}: ExpandableErrorCellProps) {
  const [expanded, setExpanded] = useState(false);

  if (!text) {
    return <span className="font-mono text-xs text-ink-3">—</span>;
  }

  const trimmed = text.trim();
  if (!trimmed) {
    return <span className="font-mono text-xs text-ink-3">—</span>;
  }

  if (trimmed.length <= maxPreviewChars && !trimmed.includes("\n")) {
    return <span className="break-words font-mono text-xs text-red">{trimmed}</span>;
  }

  const firstLine = trimmed.split(/\r?\n/)[0] ?? trimmed;
  const preview =
    firstLine.length > maxPreviewChars
      ? `${firstLine.slice(0, maxPreviewChars)}…`
      : `${firstLine}…`;

  return (
    <div className="min-w-0 max-w-sm">
      <button
        type="button"
        aria-expanded={expanded}
        aria-label={`${expanded ? "收起" : "展开"}${label}`}
        onClick={() => setExpanded((prev) => !prev)}
        className="inline-flex max-w-full cursor-pointer items-center gap-1 py-1 text-start font-mono text-xs text-red transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-seal max-sm:min-h-11"
      >
        <span className="min-w-0 truncate">{expanded ? "收起异常详情" : preview}</span>
        {expanded ? (
          <ChevronUp size={14} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
        ) : (
          <ChevronDown size={14} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
        )}
      </button>

      {expanded && (
        <pre className="mt-1 overflow-x-auto border border-red/35 bg-red-tint p-2 font-mono text-xs leading-5 break-words whitespace-pre-wrap text-red">
          {trimmed}
        </pre>
      )}
    </div>
  );
}

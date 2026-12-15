import type {
  AdminFeedbackTicket,
  FeedbackCategory,
  FeedbackStatus,
} from "@/modules/community/feedback-contracts";

export interface DiagnosticEntry {
  key: string;
  label: string;
  value: string;
}

export interface ExtractedDiagnostics {
  errorHeadline: string | null;
  limitations: string[];
  errorDetailText: string | null;
  errorDetails: DiagnosticEntry[];
  logTail: string | null;
  extraEnv: DiagnosticEntry[];
  hasStructuredContent: boolean;
}

export interface TicketPreview {
  text: string;
  kind: "description" | "diagnostic" | "empty";
}

export const FEEDBACK_CATEGORY_SHORT_LABEL: Record<FeedbackCategory, string> = {
  bug: "Bug",
  feature: "建议",
  model_request: "模型需求",
  other: "其他",
};

export const FEEDBACK_STATUS_STYLE: Record<
  FeedbackStatus,
  {
    dot: string;
    badge: string;
    segmentActive: string;
  }
> = {
  open: {
    dot: "bg-amber",
    badge: "border-amber/45 bg-amber/10 text-amber",
    segmentActive: "border-amber bg-amber text-paper",
  },
  investigating: {
    dot: "bg-seal",
    badge: "border-seal/45 bg-seal-tint/70 text-seal",
    segmentActive: "border-seal bg-seal text-paper",
  },
  resolved: {
    dot: "bg-ink",
    badge: "border-ink/40 bg-ink/[0.06] text-ink",
    segmentActive: "border-ink bg-ink text-paper",
  },
  closed: {
    dot: "bg-ink-3/60",
    badge: "border-rule-strong bg-ink/[0.03] text-ink-3",
    segmentActive: "border-ink-2 bg-ink-2 text-paper",
  },
};

const EXTRA_ENV_FIELDS: Array<{ key: string; label: string; format?: (value: unknown) => string | null }> = [
  { key: "studio_version", label: "Studio" },
  { key: "cli_version", label: "CLI" },
  { key: "git_commit", label: "Commit" },
  { key: "os_version", label: "系统版本" },
  { key: "cpu", label: "CPU" },
  {
    key: "memory_gb",
    label: "内存",
    format: (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? `${v} GB` : null),
  },
  {
    key: "gpus",
    label: "GPU",
    format: (v) => {
      if (!Array.isArray(v)) return null;
      const items = v.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((x) => x.trim());
      return items.length > 0 ? items.join(", ") : null;
    },
  },
  {
    key: "exit_code",
    label: "退出码",
    format: (v) => (typeof v === "number" && Number.isFinite(v) ? String(v) : null),
  },
];

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function formatDetailValue(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    const parts = value.map(formatDetailValue).filter((v): v is string => v !== null);
    return parts.length > 0 ? parts.join(", ") : null;
  }
  try {
    const serialized = JSON.stringify(value);
    return serialized && serialized !== "{}" ? serialized : null;
  } catch {
    return null;
  }
}

export function extractDiagnosticsSummary(
  diagnostics: Record<string, unknown> | null | undefined,
): ExtractedDiagnostics | null {
  if (!diagnostics || typeof diagnostics !== "object" || Object.keys(diagnostics).length === 0) {
    return null;
  }

  const errorHeadline = nonEmptyString(diagnostics.error_headline);

  const limitations: string[] = [];
  if (Array.isArray(diagnostics.limitations)) {
    const seen = new Set<string>();
    for (const entry of diagnostics.limitations) {
      const text = nonEmptyString(entry);
      if (text && !seen.has(text)) {
        seen.add(text);
        limitations.push(text);
      }
    }
  }

  let errorDetailText: string | null = null;
  const errorDetails: DiagnosticEntry[] = [];
  const rawDetails = diagnostics.error_details;
  if (typeof rawDetails === "string") {
    errorDetailText = nonEmptyString(rawDetails);
  } else if (rawDetails && typeof rawDetails === "object" && !Array.isArray(rawDetails)) {
    for (const [key, val] of Object.entries(rawDetails as Record<string, unknown>)) {
      const formatted = formatDetailValue(val);
      if (formatted) {
        errorDetails.push({ key, label: key, value: formatted });
      }
    }
  }

  const logTail = typeof diagnostics.log_tail === "string" && diagnostics.log_tail.trim().length > 0
    ? diagnostics.log_tail.trimEnd()
    : null;

  const extraEnv: DiagnosticEntry[] = [];
  for (const spec of EXTRA_ENV_FIELDS) {
    if (!(spec.key in diagnostics)) continue;
    const raw = diagnostics[spec.key];
    const formatted = spec.format ? spec.format(raw) : nonEmptyString(raw);
    if (formatted) {
      extraEnv.push({ key: spec.key, label: spec.label, value: formatted });
    }
  }

  const hasStructuredContent = Boolean(
    errorHeadline ||
      limitations.length > 0 ||
      errorDetailText ||
      errorDetails.length > 0 ||
      logTail ||
      extraEnv.length > 0,
  );

  return {
    errorHeadline,
    limitations,
    errorDetailText,
    errorDetails,
    logTail,
    extraEnv,
    hasStructuredContent,
  };
}

export function getTicketPreview(
  item: Pick<AdminFeedbackTicket, "description" | "diagnostics">,
): TicketPreview {
  const desc = item.description.replace(/\s+/g, " ").trim();
  if (desc) {
    return { text: desc, kind: "description" };
  }

  const diag = extractDiagnosticsSummary(item.diagnostics);
  if (diag?.errorHeadline) {
    return { text: diag.errorHeadline, kind: "diagnostic" };
  }
  if (diag && diag.limitations.length > 0) {
    return { text: diag.limitations[0], kind: "diagnostic" };
  }
  if (diag?.errorDetailText) {
    return { text: diag.errorDetailText, kind: "diagnostic" };
  }

  return { text: "未填写文字说明", kind: "empty" };
}

export function formatCompactHardware(
  item: Pick<AdminFeedbackTicket, "hardware_label" | "hardware_class">,
): string {
  const label = item.hardware_label.trim();
  if (label) return label;
  return item.hardware_class.trim();
}

export function formatCompactRelativeTime(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);

  const pad = (n: number) => String(n).padStart(2, "0");
  const diffMs = now.getTime() - d.getTime();
  if (diffMs >= 0 && diffMs < 60_000) return "刚刚";
  if (diffMs >= 0 && diffMs < 3_600_000) return `${Math.floor(diffMs / 60_000)} 分钟前`;

  const hhmm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const isSameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (isSameDay) return hhmm;

  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const isYesterday =
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate();
  if (isYesterday) return `昨天 ${hhmm}`;

  if (d.getFullYear() === now.getFullYear()) {
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";

const GIB = 1024 ** 3;
const MIB = 1024 ** 2;

function isValidMemoryBytes(bytes: number | null | undefined): bytes is number {
  return typeof bytes === "number" && Number.isFinite(bytes) && bytes >= 0;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!isValidMemoryBytes(bytes)) return "—";
  if (bytes >= GIB) return `${(bytes / GIB).toFixed(1)} GB`;
  return `${Math.round(bytes / MIB)} MB`;
}

export function formatLatency(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function formatContext(tokens: number | null | undefined): string | null {
  if (tokens === null || tokens === undefined || !Number.isFinite(tokens) || tokens <= 0) {
    return null;
  }
  return tokens >= 1024 && tokens % 1024 === 0 ? `${tokens / 1024}K ctx` : `${tokens} ctx`;
}

export function formatResourceSummary(
  metrics: {
    peak_mem_bytes?: number | null;
    peak_gpu_mem_bytes?: number | null;
  },
  locale: Locale = DEFAULT_LOCALE,
): string {
  const ramLabel = locale === "zh" ? "内存" : "RAM";
  const vramLabel = locale === "zh" ? "显存" : "VRAM";
  const parts = [];
  if (isValidMemoryBytes(metrics.peak_mem_bytes)) {
    parts.push(`${ramLabel} ${formatBytes(metrics.peak_mem_bytes)}`);
  }
  if (isValidMemoryBytes(metrics.peak_gpu_mem_bytes)) {
    parts.push(`${vramLabel} ${formatBytes(metrics.peak_gpu_mem_bytes)}`);
  }
  return parts.join(" · ") || "—";
}

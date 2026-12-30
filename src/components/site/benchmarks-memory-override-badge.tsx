import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { cn } from "@/lib/utils";
import type { LaunchConfigRecord } from "@/modules/community/launch-config";

export function hasMemoryOverride(
  launchConfig: LaunchConfigRecord | null | undefined,
): boolean {
  return launchConfig?.memory_override === true;
}

interface MemoryOverrideTargetProps {
  launchConfig?: LaunchConfigRecord | null;
}

interface MemoryOverrideDisplayProps {
  compact?: boolean;
  locale?: Locale;
  className?: string;
}

type MemoryOverrideBadgeProps = MemoryOverrideTargetProps & MemoryOverrideDisplayProps;

export function MemoryOverrideBadge({
  launchConfig,
  compact = false,
  locale = DEFAULT_LOCALE,
  className,
}: MemoryOverrideBadgeProps) {
  if (!hasMemoryOverride(launchConfig)) return null;
  const t = getBenchmarksMessages(locale).memoryOverride;
  return (
    <span
      data-memory-override="true"
      title={t.tooltip}
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-rel-atomic border border-amber/40 bg-amber/10 py-0 font-mono text-[11px] leading-4 text-amber whitespace-nowrap",
        compact ? "px-inset-micro-tight-x" : "px-inset-micro-x",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="h-[7px] w-[7px] shrink-0 rounded-full bg-amber"
      />
      <span className="optical-trim">{t.badge}</span>
    </span>
  );
}

"use client";

import { ArrowRight, X } from "lucide-react";
import Link from "next/link";

import { EngineInline } from "@/components/site/benchmarks-engine-logo";
import { useBenchmarkCompare } from "@/components/site/use-benchmark-compare";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksHubMessages } from "@/lib/i18n/messages/benchmarks-hub";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import {
  encodeCompareKeys,
  MAX_COMPARE_ITEMS,
} from "@/modules/community/benchmark-compare";
import { modelLabel } from "@/modules/community/benchmark-rows";
import type { UnifiedBenchmarkRow } from "@/modules/community/benchmark-unified";

export function BenchmarksCompareTray({
  rowsByKey,
  locale = DEFAULT_LOCALE,
}: {
  rowsByKey: ReadonlyMap<string, UnifiedBenchmarkRow>;
  locale?: Locale;
}) {
  const { keys, remove, clear } = useBenchmarkCompare();
  const t = getBenchmarksHubMessages(locale).compare;

  if (keys.length === 0) return null;

  const compareHref = `${localizePath("/benchmarks/compare", locale)}?ids=${encodeCompareKeys(keys)}`;

  return (
    <div
      data-compare-tray="true"
      className="sticky bottom-0 z-40 mt-6 border border-ink border-t-2 bg-paper"
    >
      <div className="flex flex-wrap items-center justify-between gap-rel-group px-inset-nested py-inset-row-y">
        <div className="flex min-w-0 flex-wrap items-center gap-rel-tight">
          <span className="token-label text-ink-3">
            {t.trayLabel(keys.length, MAX_COMPARE_ITEMS)}
          </span>
          {keys.map((key) => {
            const row = rowsByKey.get(key);
            const label = row ? `${modelLabel(row)} · ${row.engine}` : key;
            return (
              <span
                key={key}
                className="inline-flex h-8 max-sm:h-auto max-sm:min-h-11 max-w-72 items-center gap-rel-atomic border border-rule-strong bg-surface-subtle ps-inset-micro-x pe-1 py-0 font-mono text-xs leading-4 text-ink"
              >
                {row ? (
                  <>
                    <span className="truncate">{modelLabel(row)}</span>
                    <span aria-hidden="true" className="shrink-0 text-ink-3">·</span>
                    <EngineInline engine={row.engine} size="xs" className="shrink-0" />
                  </>
                ) : (
                  <span className="truncate">{key}</span>
                )}
                <button
                  type="button"
                  aria-label={`${t.removeCol}: ${label}`}
                  onClick={() => remove(key)}
                  className="inline-flex size-5 max-sm:min-h-11 max-sm:min-w-11 shrink-0 cursor-pointer items-center justify-center text-ink-3 hover:text-ink"
                >
                  <X size={12} strokeWidth={1.5} aria-hidden="true" />
                </button>
              </span>
            );
          })}
        </div>

        <div className="flex shrink-0 items-center gap-rel-tight">
          <button
            type="button"
            onClick={clear}
            className="inline-flex h-8 max-sm:min-h-11 cursor-pointer items-center px-inset-micro-x font-mono text-xs leading-4 text-ink-2 transition-colors hover:text-ink"
          >
            <span className="optical-trim">{t.trayClear}</span>
          </button>
          <Link
            href={asRoute(compareHref)}
            className="inline-flex h-8 max-sm:min-h-11 items-center gap-rel-atomic bg-ink px-inset-control-compact-x font-mono text-xs leading-4 text-paper no-underline transition-colors hover:bg-transparent hover:text-ink hover:outline hover:outline-ink"
          >
            <span className="optical-trim">{t.trayOpen}</span>
            <ArrowRight size={13} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
          </Link>
        </div>
      </div>
    </div>
  );
}

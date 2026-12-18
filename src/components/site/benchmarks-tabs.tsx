"use client";

import { TabBar, type TabBarButtonItem } from "@/components/ui/tab-bar";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import type { BenchmarkTab } from "@/modules/community/benchmark-rows";

export interface BenchmarkTabItem {
  id: BenchmarkTab;
  label: string;
  count?: number | null;
}

export function benchmarkTabId(tab: BenchmarkTab): string {
  return `benchmarks-tab-${tab}`;
}

export function benchmarkPanelId(tab: BenchmarkTab): string {
  return `benchmarks-panel-${tab}`;
}

export function BenchmarksTabs({
  items,
  active,
  onChange,
  borderless = false,
  className,
  locale: explicitLocale,
}: {
  items: BenchmarkTabItem[];
  active: BenchmarkTab;
  onChange: (tab: BenchmarkTab) => void;
  borderless?: boolean;
  className?: string;
  locale?: Locale;
}) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getBenchmarksMessages(locale).tabs;

  const tabItems: TabBarButtonItem<BenchmarkTab>[] = items.map((item) => ({
    id: item.id,
    label: item.label,
    count: item.count,
    tabElementId: benchmarkTabId(item.id),
    controlsId: benchmarkPanelId(item.id),
  }));

  return (
    <TabBar
      items={tabItems}
      active={active}
      onChange={onChange}
      ariaLabel={t.tablistAria}
      activeAccent="seal"
      className={className}
      listClassName={borderless ? "border-b-0" : undefined}
    />
  );
}

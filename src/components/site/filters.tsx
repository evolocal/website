import Link from "next/link";
import { X } from "lucide-react";
import type { ReactNode } from "react";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { asRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import {
  getHardwareHint,
  getHardwareLabel,
  getPricingLabel,
  HARDWARE_TIERS,
  PLATFORMS,
  PLATFORM_LABELS,
  PRICING_MODELS,
  TOOL_CATEGORIES,
  toolCategory,
} from "@/modules/content/contracts";
import type { ToolFilters } from "@/modules/content/filters";
import type { ToolFacets } from "@/modules/content/queries";
import { localizeTopicName } from "@/modules/i18n/catalog";

export interface FilterOption {
  value: string;
  label: string;
  count?: number;
  href: string;
  hint?: string;
}

export interface FilterGroupData {
  title: string;
  active?: string;
  options: FilterOption[];
}

function FilterGroup({ title, options, active }: FilterGroupData) {
  return (
    <div>
      <h2 className="token-label border-b border-rule pb-rel-tight text-ink-3">{title}</h2>
      <ul>
        {options.map((option) => {
          const isActive = option.value !== "" && active === option.value;
          return (
            <li key={option.value || "all"} className="border-b border-rule last:border-b-0">
              <a
                href={option.href}
                aria-current={isActive ? "true" : undefined}
                title={option.hint}
                className={cn(
                  "flex items-baseline gap-rel-tight py-inset-row-compact-y text-sm leading-6 transition-colors hover:text-seal",
                  isActive ? "font-medium text-ink" : "text-ink-2",
                )}
              >
                <span
                  aria-hidden
                  className={cn("h-[7px] w-[7px] shrink-0 self-center rounded-full", isActive ? "bg-seal-pale" : "bg-transparent")}
                />
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                {option.count !== undefined && (
                  <span className={cn("shrink-0 font-mono text-xs leading-6 tabular-nums", isActive ? "text-ink" : "text-ink-3")}>
                    {option.count}
                  </span>
                )}
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function FilterPanel({ groups, className }: { groups: FilterGroupData[]; className?: string }) {
  return (
    <div className={cn("space-y-rel-section", className)}>
      {groups.map((group) => (
        <FilterGroup key={group.title} {...group} />
      ))}
    </div>
  );
}

export function ActiveFilters({
  chips,
  trailing,
  locale = DEFAULT_LOCALE,
}: {
  chips: Array<{ key: string; label: ReactNode; href: string }>;
  trailing?: ReactNode;
  locale?: Locale;
}) {
  if (chips.length === 0 && !trailing) return null;
  const removeFilterSr = getContentMessages(locale).common.removeFilterSr;

  return (
    <div className="flex max-w-full min-w-0 flex-wrap items-center gap-rel-tight">
      {chips.map((chip) => (
        <a
          key={chip.key}
          href={chip.href}
          className="inline-flex max-w-full min-w-0 items-center gap-rel-atomic bg-seal-tint/70 px-inset-micro-x py-inset-micro-y text-[13px] leading-5 text-ink hover:bg-seal-tint"
        >
          <span className="min-w-0 truncate">{chip.label}</span>
          <X className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden />
          <span className="sr-only">{removeFilterSr}</span>
        </a>
      ))}
      {trailing}
    </div>
  );
}

export function SortLinks({
  label,
  current,
  options,
}: {
  label: string;
  current: string;
  options: Array<{ value: string; label: string; href: string }>;
}) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-rel-atomic">
      {options.map((option) =>
        option.value === current ? (
          <span
            key={option.value}
            aria-current="true"
            className="inline-flex h-8 items-center bg-ink px-inset-control-compact-x font-mono text-[13px] leading-5 text-paper"
          >
            {option.label}
          </span>
        ) : (
          <Link
            key={option.value}
            href={asRoute(option.href)}
            className="inline-flex h-8 items-center px-inset-control-compact-x font-mono text-[13px] leading-5 text-ink-2 transition-colors hover:text-ink"
          >
            {option.label}
          </Link>
        ),
      )}
    </div>
  );
}

export function directoryFilterGroups({
  facets,
  filters,
  hrefFor,
  clearHrefFor,
  topics,
  locale = DEFAULT_LOCALE,
}: {
  facets: ToolFacets;
  filters: ToolFilters;
  hrefFor: (key: string, value: string) => string;
  clearHrefFor: (key: string) => string;
  topics: Array<{ slug: string; name: string }>;
  locale?: Locale;
}): FilterGroupData[] {
  const t = getContentMessages(locale);
  const titles = t.directory.filterGroupTitles;
  const any = { value: "", label: t.common.any };
  const activeOf = (key: string): string | undefined => {
    const value = (filters as unknown as Record<string, unknown>)[key];
    return typeof value === "string" ? value : undefined;
  };

  const group = (title: string, key: string, options: FilterOption[]): FilterGroupData => ({
    title,
    active: activeOf(key),
    options: [{ ...any, href: clearHrefFor(key) }, ...options],
  });

  return [
    group(
      titles.category,
      "category",
      TOOL_CATEGORIES.map((category) => ({
        value: category.id,
        label: toolCategory(category.id, locale).label,
        count: facets.categories[category.id] ?? 0,
        href: hrefFor("category", category.id),
      })),
    ),
    group(
      titles.platform,
      "platform",
      PLATFORMS.map((platform) => ({
        value: platform,
        label: PLATFORM_LABELS[platform],
        count: facets.platforms[platform],
        href: hrefFor("platform", platform),
      })),
    ),
    group(
      titles.hardware,
      "hardware",
      HARDWARE_TIERS.map((tier) => ({
        value: tier,
        label: getHardwareLabel(tier, locale),
        count: facets.hardware[tier],
        hint: getHardwareHint(tier, locale),
        href: hrefFor("hardware", tier),
      })),
    ),
    group(
      titles.pricing,
      "pricing",
      PRICING_MODELS.map((model) => ({
        value: model,
        label: getPricingLabel(model, locale),
        count: facets.pricing[model],
        href: hrefFor("pricing", model),
      })),
    ),
    group(titles.open, "open", [
      { value: "true", label: t.directory.onlyOpenSource, count: facets.open, href: hrefFor("open", "true") },
    ]),
    group(
      titles.topic,
      "topic",
      topics.map((topic) => ({
        value: topic.slug,
        label: localizeTopicName(topic.slug, topic.name, locale),
        href: hrefFor("topic", topic.slug),
      })),
    ),
  ];
}

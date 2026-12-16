import type { ReactNode } from "react";

import { Tag } from "@/components/ui/tag";
import { formatShortDate } from "@/lib/format";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { getFeedItemTypeLabel, localizeSourceName } from "@/modules/content/contracts";
import type { FeedItemListItem } from "@/modules/content/queries";

// 不要直接给 ExternalLink 加 truncate：sr-only 绝对定位会突破 overflow:hidden 撑宽页面，需截断内层 span。
export function ExternalLink({
  href,
  className,
  title,
  locale = DEFAULT_LOCALE,
  children,
}: {
  href: string;
  className?: string;
  title?: string;
  locale?: Locale;
  children: ReactNode;
}) {
  const srText = getContentMessages(locale).common.opensInNewTabSr;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className} title={title}>
      {children}
      <span className="sr-only">{srText}</span>
    </a>
  );
}

export function FeedRow({
  item,
  showSummary = false,
  showSource = false,
  locale = DEFAULT_LOCALE,
}: {
  item: FeedItemListItem;
  showSummary?: boolean;
  showSource?: boolean;
  locale?: Locale;
}) {
  const title = locale === "zh" ? item.titleZh ?? item.title : item.title;
  const summary =
    locale === "zh" ? item.summaryZh ?? item.excerpt : item.excerpt || item.summaryZh || "";
  const sourceName = localizeSourceName(item.sourceName, locale);
  const date = item.publishedAt ? formatShortDate(item.publishedAt, locale) : "";

  return (
    <li className="group border-b border-rule py-inset-row-y">
      <div className="flex items-baseline gap-rel-group">
        <span className="w-20 shrink-0 font-mono text-xs leading-6 tracking-[0.06em] text-ink-3 sm:w-24">
          {getFeedItemTypeLabel(item.itemType, locale)}
        </span>
        <ExternalLink
          href={item.url}
          title={title}
          locale={locale}
          className="block min-w-0 flex-1 text-[15px] leading-6 text-ink group-hover:text-seal group-hover:underline"
        >
          <span className="line-clamp-2 wrap-break-word">{title}</span>
          {showSource && (
            <span className="mt-rel-atomic block font-mono text-xs leading-5 tracking-[0.04em] font-normal text-ink-3 no-underline">
              {sourceName}
            </span>
          )}
        </ExternalLink>
        {date && (
          <time
            dateTime={item.publishedAt?.toISOString()}
            className="shrink-0 font-mono text-xs leading-6 tracking-[0.04em] text-ink-3"
          >
            {date}
          </time>
        )}
      </div>
      {showSummary && (
        <p className="mt-rel-atomic line-clamp-2 max-w-[72ch] pl-[92px] text-sm leading-relaxed text-ink-2 max-sm:pl-0 sm:pl-[108px]">
          <Tag tone="seal">{sourceName}</Tag> {summary}
        </p>
      )}
    </li>
  );
}

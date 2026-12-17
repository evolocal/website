"use client";

import { useEffect, useState } from "react";

import { ScrollArea } from "@/components/ui/scroll-area";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";

import { subscribeActiveHeading } from "./docs-scroll-spy";
import type { DocsHeading } from "./docs-types";

export function DocsOutline({
  headings,
  locale: explicitLocale,
}: {
  headings: readonly DocsHeading[];
  locale?: Locale;
}) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getCommonMessages(locale).docs;
  const [activeId, setActiveId] = useState<string | null>(headings[0]?.id ?? null);

  useEffect(() => {
    return subscribeActiveHeading(headings, setActiveId);
  }, [headings]);

  if (headings.length === 0) {
    return <aside className="docs-outline docs-outline--empty" aria-hidden="true" />;
  }

  return (
    <aside className="docs-outline" aria-label={t.outlineHeading}>
      <ScrollArea
        axis="y"
        overscrollContain
        fill
        className="docs-outline__scroll"
        viewportClassName="docs-outline__viewport"
      >
        <p className="docs-outline__label">{t.outlineHeading}</p>
        <nav aria-label={t.outlineNavAria}>
          <ol className="docs-outline__list">
            {headings.map((heading) => {
              const isCurrent = activeId === heading.id;
              return (
                <li key={heading.id} className="docs-outline__item" data-level={heading.level}>
                  <a
                    href={`#${heading.id}`}
                    aria-current={isCurrent ? "location" : undefined}
                    className="docs-outline__link"
                  >
                    {heading.text}
                  </a>
                </li>
              );
            })}
          </ol>
        </nav>
      </ScrollArea>
    </aside>
  );
}

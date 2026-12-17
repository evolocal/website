"use client";

import Link from "next/link";
import { ChevronUp, List, Search, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type MouseEvent } from "react";

import { asRoute } from "@/lib/routes";
import { ScrollArea } from "@/components/ui/scroll-area";
import { prefersReducedMotion, subscribeActiveHeading } from "./docs-scroll-spy";
import type { DocsHeading, DocsPageGroup } from "./docs-types";

type SheetKind = "pages" | "outline" | null;

export function DocsMobileNav({
  groups,
  currentHref,
  headings,
}: {
  groups: readonly DocsPageGroup[];
  currentHref: string;
  headings: readonly DocsHeading[];
}) {
  const searchId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [openSheet, setOpenSheet] = useState<SheetKind>(null);
  const [activeId, setActiveId] = useState<string | null>(headings[0]?.id ?? null);

  useEffect(() => {
    return subscribeActiveHeading(headings, setActiveId);
  }, [headings]);

  const closeSheet = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    }
    setOpenSheet(null);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (openSheet === null) {
      if (dialog.open) dialog.close();
      return;
    }

    if (!dialog.open) {
      dialog.showModal();
    }

    const frameId = window.requestAnimationFrame(() => {
      const current = dialog.querySelector<HTMLElement>(
        openSheet === "pages" ? '[aria-current="page"]' : '[aria-current="location"]',
      );
      current?.scrollIntoView({ block: "center" });
    });

    return () => window.cancelAnimationFrame(frameId);
  }, [openSheet]);

  const activeHeading = headings.find((heading) => heading.id === activeId) ?? headings[0] ?? null;

  const handleDialogClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) {
      closeSheet();
    }
  };

  const handleOutlineClick = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    event.preventDefault();
    closeSheet();
    const target = document.getElementById(id);
    if (!target) return;
    window.history.replaceState(null, "", `#${id}`);
    window.requestAnimationFrame(() => {
      target.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "start",
      });
    });
  };

  return (
    <>
      <div className="docs-mobile-bar" role="region" aria-label="文档快捷导航">
        <button
          type="button"
          className="docs-mobile-bar__btn docs-mobile-bar__btn--pages"
          aria-haspopup="dialog"
          aria-expanded={openSheet === "pages"}
          onClick={() => setOpenSheet((prev) => (prev === "pages" ? null : "pages"))}
        >
          <List size={16} strokeWidth={1.5} aria-hidden="true" className="docs-mobile-bar__icon" />
          <span className="docs-mobile-bar__label">页面列表</span>
        </button>

        <button
          type="button"
          className="docs-mobile-bar__btn docs-mobile-bar__btn--outline"
          aria-haspopup="dialog"
          aria-expanded={openSheet === "outline"}
          disabled={headings.length === 0}
          onClick={() => setOpenSheet((prev) => (prev === "outline" ? null : "outline"))}
        >
          <span className="docs-mobile-bar__section">
            {activeHeading ? activeHeading.text : "本页大纲"}
          </span>
          <ChevronUp size={15} strokeWidth={1.5} aria-hidden="true" className="docs-mobile-bar__icon" />
        </button>
      </div>

      <dialog
        ref={dialogRef}
        className="docs-sheet"
        aria-label={openSheet === "outline" ? "本文小节" : "页面列表"}
        onClick={handleDialogClick}
        onClose={() => setOpenSheet(null)}
      >
        <div className="docs-sheet__panel">
          <div className="docs-sheet__head">
            <span className="docs-sheet__title">
              {openSheet === "outline" ? "本文小节" : "页面列表"}
            </span>
            <button
              type="button"
              className="docs-sheet__close"
              aria-label="关闭导航抽屉"
              onClick={closeSheet}
            >
              <X size={18} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>

          <ScrollArea
            axis="y"
            variant="menu"
            overscrollContain
            fill
            className="docs-sheet__body-wrap"
            viewportClassName="docs-sheet__body"
          >
            {openSheet === "pages" && (
              <>
                <form action="/search" role="search" className="docs-search docs-search--sheet">
                  <label htmlFor={searchId} className="sr-only">
                    搜索专题与工具
                  </label>
                  <Search className="docs-search__icon" size={15} strokeWidth={1.5} aria-hidden="true" />
                  <input
                    id={searchId}
                    name="q"
                    type="search"
                    placeholder="搜索专题与工具"
                    autoComplete="off"
                    className="docs-search__input docs-search__input--sheet"
                  />
                </form>

                <nav aria-label="移动端页面列表">
                  {groups.map((group) => (
                    <div key={group.id} className="docs-sheet__group">
                      <p className="docs-sheet__group-label">{group.label}</p>
                      <ul className="docs-sheet__list">
                        {group.items.map((item) => {
                          const active = item.href === currentHref;
                          return (
                            <li key={item.href}>
                              <Link
                                href={asRoute(item.href)}
                                aria-current={active ? "page" : undefined}
                                className="docs-sheet__link"
                                onClick={closeSheet}
                              >
                                {item.index && <span className="docs-pagelist__index">{item.index}</span>}
                                <span className="docs-pagelist__text">{item.title}</span>
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                </nav>
              </>
            )}

            {openSheet === "outline" && headings.length > 0 && (
              <nav aria-label="移动端本页大纲">
                <ol className="docs-sheet__outline">
                  {headings.map((heading) => {
                    const isCurrent = activeId === heading.id;
                    return (
                      <li key={heading.id} data-level={heading.level}>
                        <a
                          href={`#${heading.id}`}
                          aria-current={isCurrent ? "location" : undefined}
                          className="docs-sheet__outline-link"
                          onClick={(event) => handleOutlineClick(event, heading.id)}
                        >
                          {heading.text}
                        </a>
                      </li>
                    );
                  })}
                </ol>
              </nav>
            )}
          </ScrollArea>
        </div>
      </dialog>
    </>
  );
}

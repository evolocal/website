"use client";

import Link from "next/link";
import { Search } from "lucide-react";
import { useEffect, useId, useRef } from "react";

import { ScrollArea } from "@/components/ui/scroll-area";
import { asRoute } from "@/lib/routes";
import type { DocsPageGroup } from "./docs-types";

const STORAGE_KEY = "local-ai-docs-pagelist-scroll";

function readSavedScroll(): number | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (raw === null) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  } catch {
    return null;
  }
}

function saveScroll(scrollTop: number): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, String(Math.round(scrollTop)));
  } catch {
    // Ignore storage quota or privacy-mode restrictions
  }
}

export function DocsPageList({
  groups,
  currentHref,
}: {
  groups: readonly DocsPageGroup[];
  currentHref: string;
}) {
  const searchId = useId();
  const scrollRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const saved = readSavedScroll();
    if (saved !== null) {
      el.scrollTop = saved;
    }

    const active = el.querySelector<HTMLElement>('a[aria-current="page"]');
    if (active && el.clientHeight > 0) {
      const containerRect = el.getBoundingClientRect();
      const itemRect = active.getBoundingClientRect();
      const itemTop = itemRect.top - containerRect.top + el.scrollTop;
      const itemBottom = itemTop + itemRect.height;

      if (saved === null) {
        const centered = Math.max(0, itemTop - (el.clientHeight - itemRect.height) / 2);
        el.scrollTop = centered;
      } else if (itemBottom <= el.scrollTop || itemTop >= el.scrollTop + el.clientHeight) {
        const centered = Math.max(0, itemTop - (el.clientHeight - itemRect.height) / 2);
        el.scrollTop = centered;
      }
    }

    saveScroll(el.scrollTop);

    const onScroll = () => {
      saveScroll(el.scrollTop);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("scroll", onScroll);
    };
  }, [currentHref]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const input = searchRef.current;
      if (!input || input.offsetParent === null) return;
      event.preventDefault();
      input.focus();
      input.select();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <aside className="docs-pagelist" aria-label="文档目录">
      <form action="/search" role="search" className="docs-search">
        <label htmlFor={searchId} className="sr-only">
          搜索专题与工具
        </label>
        <Search className="docs-search__icon" size={14} strokeWidth={1.5} aria-hidden="true" />
        <input
          ref={searchRef}
          id={searchId}
          name="q"
          type="search"
          placeholder="搜索专题与工具"
          autoComplete="off"
          className="docs-search__input"
        />
        <kbd className="docs-search__kbd" aria-hidden="true">
          /
        </kbd>
      </form>

      <ScrollArea
        axis="y"
        variant="menu"
        overscrollContain
        fill
        viewportRef={scrollRef}
        className="docs-pagelist__viewport"
        viewportClassName="docs-pagelist__scroll"
      >
        <nav aria-label="页面列表">
          {groups.map((group) => (
            <div key={group.id} className="docs-pagelist__group">
              <p className="docs-pagelist__group-label">{group.label}</p>
              <ul className="docs-pagelist__items">
                {group.items.map((item) => {
                  const active = item.href === currentHref;
                  return (
                    <li key={item.href}>
                      <Link
                        href={asRoute(item.href)}
                        aria-current={active ? "page" : undefined}
                        className="docs-pagelist__link"
                        onClick={() => {
                          if (scrollRef.current) saveScroll(scrollRef.current.scrollTop);
                        }}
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
      </ScrollArea>
    </aside>
  );
}

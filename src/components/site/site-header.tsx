"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

import "./site-chrome.css";
import { AuthNavControl } from "@/components/site/auth-nav-control";
import { ThemeToggle } from "@/components/theme-toggle";
import { BrandLogo, BrandWordmark } from "@/components/ui/brand-logo";
import { useMounted } from "@/lib/mounted";
import { SITE } from "@/lib/site";

const NAV_ITEMS = [
  { href: "/directory", label: "工具目录" },
  { href: "/benchmarks", label: "实测榜单" },
  { href: "/blog", label: "博客" },
  { href: "/feed", label: "最新动态" },
  { href: "/about", label: "关于" },
] as const;

type FloatingState = "none" | "enter-from" | "entering" | "visible" | "exiting";

const ENTER_DURATION_MS = 320;
const EXIT_DURATION_MS = 120;

function isVisibleBox(el: HTMLElement | null): el is HTMLElement {
  if (!el || el.closest("[hidden]")) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function findHeaderBanner(fallback: HTMLElement | null): HTMLElement | null {
  for (const selector of ["[data-header-banner]", ".v-hero", "main header"]) {
    const nodes = document.querySelectorAll<HTMLElement>(selector);
    for (const node of nodes) {
      if (isVisibleBox(node)) return node;
    }
  }
  return isVisibleBox(fallback) ? fallback : null;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function NavLinkList({ pathname }: { pathname: string | null }) {
  return (
    <ul className="v-nav__links">
      {NAV_ITEMS.map((item) => {
        const active =
          pathname !== null && (pathname === item.href || pathname.startsWith(`${item.href}/`));
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className="v-nav__link"
            >
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function MountedNavLinkList() {
  return <NavLinkList pathname={usePathname()} />;
}

function FloatingHeaderController({
  slotRef,
  onFloatingChange,
  onRouteChange,
}: {
  slotRef: RefObject<HTMLDivElement | null>;
  onFloatingChange: (state: FloatingState) => void;
  onRouteChange: () => void;
}) {
  const pathname = usePathname();
  const stateRef = useRef<FloatingState>("none");
  const enterTimerRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);
  const rafEnter1Ref = useRef<number | null>(null);
  const rafEnter2Ref = useRef<number | null>(null);
  const scrollRafRef = useRef<number | null>(null);

  useEffect(() => {
    onRouteChange();

    const clearPending = () => {
      if (enterTimerRef.current !== null) {
        window.clearTimeout(enterTimerRef.current);
        enterTimerRef.current = null;
      }
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
      if (rafEnter1Ref.current !== null) {
        window.cancelAnimationFrame(rafEnter1Ref.current);
        rafEnter1Ref.current = null;
      }
      if (rafEnter2Ref.current !== null) {
        window.cancelAnimationFrame(rafEnter2Ref.current);
        rafEnter2Ref.current = null;
      }
    };

    const commit = (next: FloatingState) => {
      if (stateRef.current === next) return;
      stateRef.current = next;
      onFloatingChange(next);
    };

    const settleEnter = () => {
      enterTimerRef.current = window.setTimeout(() => {
        enterTimerRef.current = null;
        if (stateRef.current === "entering") {
          commit("visible");
        }
      }, ENTER_DURATION_MS);
    };

    const evaluate = (immediate = false) => {
      const banner = findHeaderBanner(slotRef.current);
      const shouldFloat =
        window.scrollY > 0 && banner !== null && banner.getBoundingClientRect().bottom <= 0;
      const current = stateRef.current;
      const reduced = prefersReducedMotion();

      if (shouldFloat) {
        if (current === "visible" || current === "entering") return;

        if (current === "exiting") {
          clearPending();
          if (reduced) {
            commit("visible");
          } else {
            commit("entering");
            settleEnter();
          }
          return;
        }

        if (current === "enter-from") return;

        clearPending();
        if (immediate || reduced) {
          commit("visible");
          return;
        }

        commit("enter-from");
        rafEnter1Ref.current = window.requestAnimationFrame(() => {
          rafEnter1Ref.current = null;
          rafEnter2Ref.current = window.requestAnimationFrame(() => {
            rafEnter2Ref.current = null;
            if (stateRef.current !== "enter-from") return;
            commit("entering");
            settleEnter();
          });
        });
        return;
      }

      if (current === "none" || current === "exiting") return;

      clearPending();
      if (immediate || reduced || current === "enter-from") {
        commit("none");
        return;
      }

      commit("exiting");
      exitTimerRef.current = window.setTimeout(() => {
        exitTimerRef.current = null;
        if (stateRef.current === "exiting") {
          commit("none");
        }
      }, EXIT_DURATION_MS);
    };

    const onScrollOrResize = () => {
      if (scrollRafRef.current !== null) return;
      scrollRafRef.current = window.requestAnimationFrame(() => {
        scrollRafRef.current = null;
        evaluate(false);
      });
    };

    evaluate(true);
    window.addEventListener("scroll", onScrollOrResize, { passive: true });
    window.addEventListener("resize", onScrollOrResize);

    return () => {
      clearPending();
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
      window.removeEventListener("scroll", onScrollOrResize);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [pathname, slotRef, onFloatingChange, onRouteChange]);

  return null;
}

export function SiteHeader() {
  const mounted = useMounted();
  const slotRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [floating, setFloating] = useState<FloatingState>("none");
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  return (
    <div ref={slotRef} className="v-nav-slot">
      {mounted && (
        <FloatingHeaderController
          slotRef={slotRef}
          onFloatingChange={setFloating}
          onRouteChange={closeMenu}
        />
      )}
      <header className="v-nav" data-floating={floating}>
        <div className="v-chrome-container v-nav__inner">
          <Link href="/" className="v-nav__brand group/brand" aria-label={`${SITE.name} 首页`}>
            <BrandLogo size={28} className="v-nav__logo" />
            <BrandWordmark />
          </Link>

          <nav aria-label="主导航">
            {mounted ? <MountedNavLinkList /> : <NavLinkList pathname={null} />}
          </nav>

          <div className="v-nav__end">
            <AuthNavControl />
            <ThemeToggle />
            <button
              type="button"
              className="v-nav__menu-btn"
              aria-expanded={menuOpen}
              aria-controls="v-mobile-drawer"
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              {menuOpen ? "关闭" : "菜单"}
            </button>
          </div>
        </div>

        <div id="v-mobile-drawer" className="v-nav__drawer" data-open={menuOpen ? "true" : "false"}>
          <div className="v-chrome-container">
            <ul className="v-nav__drawer-list">
              {NAV_ITEMS.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="v-nav__drawer-link"
                    onClick={() => setMenuOpen(false)}
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
              <li>
                <Link
                  href="/me"
                  className="v-nav__drawer-link"
                  onClick={() => setMenuOpen(false)}
                >
                  我的空间
                </Link>
              </li>
              <li>
                <Link
                  href="/search"
                  className="v-nav__drawer-link"
                  onClick={() => setMenuOpen(false)}
                >
                  搜索
                </Link>
              </li>
            </ul>
          </div>
        </div>
      </header>
    </div>
  );
}

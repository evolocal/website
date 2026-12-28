"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

import "./site-chrome.css";
import { AuthNavControl } from "@/components/site/auth-nav-control";
import { LanguageToggle } from "@/components/site/language-toggle";
import { ThemeToggle } from "@/components/theme-toggle";
import { BrandLogo } from "@/components/ui/brand-logo";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { writeLocalePreference } from "@/lib/i18n/preference";
import { localizePath, switchLocalePath } from "@/lib/i18n/routing";
import { useMounted } from "@/lib/mounted";
import { asRoute } from "@/lib/routes";

type FloatingEnterState = "enter-from" | "entering";
type FloatingSettledState = "visible" | "exiting";
type FloatingState = "none" | FloatingEnterState | FloatingSettledState;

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

function getNavItems(locale: Locale) {
  const t = getCommonMessages(locale).nav;
  return [
    { href: localizePath("/directory", locale), label: t.directory },
    { href: localizePath("/benchmarks", locale), label: t.benchmarks },
    { href: localizePath("/blog", locale), label: t.blog },
    { href: localizePath("/feed", locale), label: t.feed },
    { href: localizePath("/about", locale), label: t.about },
  ] as const;
}

function NavLinkList({ pathname, locale }: { pathname: string | null; locale: Locale }) {
  const items = getNavItems(locale);
  return (
    <ul className="v-nav__links">
      {items.map((item) => {
        const active =
          pathname !== null && (pathname === item.href || pathname.startsWith(`${item.href}/`));
        return (
          <li key={item.href}>
            <Link
              href={asRoute(item.href)}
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

function MountedNavLinkList({ locale }: { locale: Locale }) {
  return <NavLinkList pathname={usePathname()} locale={locale} />;
}

function MountedDrawerLanguageLink({
  locale,
  onSelect,
}: {
  locale: Locale;
  onSelect: () => void;
}) {
  const pathname = usePathname();
  const t = getCommonMessages(locale);
  const targetLocale: Locale = locale === "zh" ? "en" : "zh";
  const search = typeof window !== "undefined" ? window.location.search : "";
  const hash = typeof window !== "undefined" ? window.location.hash : "";
  const href = switchLocalePath(pathname || "/", targetLocale, search, hash);

  return (
    <Link
      href={asRoute(href)}
      hrefLang={targetLocale === "zh" ? "zh-CN" : "en"}
      className="v-nav__drawer-link"
      onClick={() => {
        writeLocalePreference(targetLocale);
        onSelect();
      }}
    >
      {t.language.switchToLabel}
    </Link>
  );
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

export function SiteHeader({ locale: explicitLocale }: { locale?: Locale }) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getCommonMessages(locale);
  const navItems = getNavItems(locale);
  const mounted = useMounted();
  const slotRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [floating, setFloating] = useState<FloatingState>("none");
  const closeMenu = useCallback(() => setMenuOpen(false), [setMenuOpen]);
  const targetLocale: Locale = locale === "zh" ? "en" : "zh";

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
          <Link
            href={asRoute(localizePath("/", locale))}
            className="v-nav__brand"
            aria-label={t.nav.homeAria}
          >
            <BrandLogo className="v-nav__logo" />
          </Link>

          <nav aria-label={t.nav.primaryAria}>
            {mounted ? (
              <MountedNavLinkList locale={locale} />
            ) : (
              <NavLinkList pathname={null} locale={locale} />
            )}
          </nav>

          <div className="v-nav__end">
            <Link
              href={asRoute(localizePath("/search", locale))}
              className="v-nav__search"
              aria-label={t.footer.siteSearch}
              title={t.footer.siteSearch}
            >
              <Search size={16} strokeWidth={1.5} aria-hidden="true" />
            </Link>
            <LanguageToggle />
            <div className="v-nav__auth">
              <AuthNavControl />
            </div>
            <ThemeToggle />
            <button
              type="button"
              className="v-nav__menu-btn"
              aria-expanded={menuOpen}
              aria-controls="v-mobile-drawer"
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              {menuOpen ? t.nav.close : t.nav.menu}
            </button>
          </div>
        </div>

        <div id="v-mobile-drawer" className="v-nav__drawer" data-open={menuOpen ? "true" : "false"}>
          <ScrollArea
            axis="y"
            overscrollContain
            padEdge={false}
            viewportClassName="v-nav__drawer-scroll"
          >
            <div className="v-chrome-container">
              <ul className="v-nav__drawer-list">
                {navItems.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={asRoute(item.href)}
                      className="v-nav__drawer-link"
                      onClick={() => setMenuOpen(false)}
                    >
                      {item.label}
                    </Link>
                  </li>
                ))}
                <li>
                  <Link
                    href={asRoute(localizePath("/me", locale))}
                    className="v-nav__drawer-link"
                    onClick={() => setMenuOpen(false)}
                  >
                    {t.nav.mySpace}
                  </Link>
                </li>
                {menuOpen && (
                  <li className="border-b border-rule py-2">
                    <AuthNavControl />
                  </li>
                )}
                <li>
                  <Link
                    href={asRoute(localizePath("/search", locale))}
                    className="v-nav__drawer-link"
                    onClick={() => setMenuOpen(false)}
                  >
                    {t.nav.search}
                  </Link>
                </li>
                <li>
                  {mounted ? (
                    <MountedDrawerLanguageLink locale={locale} onSelect={closeMenu} />
                  ) : (
                    <Link
                      href={asRoute(localizePath("/", targetLocale))}
                      hrefLang={targetLocale === "zh" ? "zh-CN" : "en"}
                      className="v-nav__drawer-link"
                      onClick={() => {
                        writeLocalePreference(targetLocale);
                        setMenuOpen(false);
                      }}
                    >
                      {t.language.switchToLabel}
                    </Link>
                  )}
                </li>
              </ul>
            </div>
          </ScrollArea>
        </div>
      </header>
    </div>
  );
}

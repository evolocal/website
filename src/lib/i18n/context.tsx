"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";

import { DEFAULT_LOCALE, htmlLang, type Locale } from "./config";

const LocaleContext = createContext<Locale>(DEFAULT_LOCALE);
const LocaleDepthContext = createContext<number>(0);

const activeLocales = new Map<symbol, { depth: number; locale: Locale }>();

export function resolveActiveHtmlLang(
  entries: Iterable<{ depth: number; locale: Locale }>,
): "en" | "zh-CN" | null {
  let winner: { depth: number; locale: Locale } | null = null;
  for (const entry of entries) {
    if (!winner || entry.depth >= winner.depth) {
      winner = entry;
    }
  }
  return winner ? htmlLang(winner.locale) : null;
}

function syncDocumentLang(): void {
  if (typeof document === "undefined") return;
  const targetLang = resolveActiveHtmlLang(activeLocales.values());
  if (targetLang && document.documentElement.lang !== targetLang) {
    document.documentElement.lang = targetLang;
  }
}

export function LocaleProvider({ locale, children }: { locale: Locale; children?: ReactNode }) {
  const depth = useContext(LocaleDepthContext);

  useEffect(() => {
    const id = Symbol("locale-provider");
    activeLocales.set(id, { depth, locale });
    syncDocumentLang();
    return () => {
      activeLocales.delete(id);
      syncDocumentLang();
    };
  }, [depth, locale]);

  return (
    <LocaleDepthContext.Provider value={depth + 1}>
      <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>
    </LocaleDepthContext.Provider>
  );
}

export function useLocale(): Locale {
  return useContext(LocaleContext);
}

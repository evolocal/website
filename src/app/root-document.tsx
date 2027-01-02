import type { Metadata } from "next";
import localFont from "next/font/local";
import { Suspense, type ReactNode } from "react";

import { LocaleEntryRedirect } from "@/components/site/locale-entry-redirect";
import { WebMcpRegistrarGate } from "@/components/site/webmcp-registrar-gate";
import { ThemeProvider } from "@/components/theme-provider";
import { htmlLang, type Locale } from "@/lib/i18n/config";
import { LocaleProvider } from "@/lib/i18n/context";
import { LOCALE_ENTRY_SCRIPT } from "@/lib/i18n/entry-script";
import { getSiteMeta, SITE_X_HANDLE } from "@/lib/site";
import {
  SEARCH_FOR_AGENTS_DOCS_URL,
  SEARCH_FOR_AGENTS_INSTRUCTIONS,
} from "@/modules/agent-ready/constants";

import "./globals.css";

const grotesk = localFont({
  src: "./fonts/SchibstedGrotesk-latin.woff2",
  variable: "--font-grotesk",
  weight: "400",
  display: "swap",
  adjustFontFallback: "Arial",
});

const geologica = localFont({
  src: "./fonts/Geologica-latin.woff2",
  variable: "--font-geologica",
  weight: "200 500",
  display: "swap",
  adjustFontFallback: "Arial",
});

const jetbrainsMono = localFont({
  src: "./fonts/JetBrainsMono-latin.woff2",
  variable: "--font-jetbrains-mono",
  weight: "100 800",
  display: "swap",
  adjustFontFallback: false,
});

const chakraPetch = localFont({
  src: [
    { path: "./fonts/ChakraPetch-500-latin.woff2", weight: "500", style: "normal" },
    { path: "./fonts/ChakraPetch-600-latin.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-chakra-petch",
  display: "swap",
  adjustFontFallback: "Arial",
});

const CONFIGURED_SITE_URL = process.env.SITE_URL?.trim().replace(/\/+$/, "");
const AGENT_SEARCH_ENDPOINT = CONFIGURED_SITE_URL
  ? `${CONFIGURED_SITE_URL}/.well-known/search?q={query}`
  : "/.well-known/search?q={query}";

export function buildRootMetadata(locale: Locale): Metadata {
  const site = getSiteMeta(locale);
  return {
    title: {
      default: `${site.name} · ${site.title}`,
      template: `%s · ${site.name}`,
    },
    description: site.description,
    applicationName: site.name,
    robots: { index: true, follow: true },
    twitter: { card: "summary", site: SITE_X_HANDLE },
    other: {
      "agent:instructions": SEARCH_FOR_AGENTS_INSTRUCTIONS,
      "agent:endpoint": AGENT_SEARCH_ENDPOINT,
      "agent:method": "GET",
      "agent:documentation": SEARCH_FOR_AGENTS_DOCS_URL,
    },
  };
}

export function RootDocument({ locale, children }: { locale: Locale; children: ReactNode }) {
  return (
    <html
      lang={htmlLang(locale)}
      data-scroll-behavior="smooth"
      suppressHydrationWarning
      className={`${grotesk.variable} ${geologica.variable} ${jetbrainsMono.variable} ${chakraPetch.variable} h-full antialiased`}
    >
      <head>
        <link rel="ai-catalog" href="/.well-known/ai-catalog.json" type="application/ai-catalog+json" />
        <link rel="api-catalog" href="/.well-known/api-catalog" type="application/linkset+json" />
        <link rel="describedby" href="/llms.txt" type="text/plain" />
      </head>
      <body className="flex min-h-full flex-col">
        <script dangerouslySetInnerHTML={{ __html: LOCALE_ENTRY_SCRIPT }} />
        <ThemeProvider>
          <LocaleProvider locale={locale}>
            <Suspense fallback={null}>
              <LocaleEntryRedirect />
            </Suspense>
            <WebMcpRegistrarGate />
            {children}
          </LocaleProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}

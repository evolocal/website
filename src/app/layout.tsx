import type { Metadata } from "next";
import localFont from "next/font/local";
import { Suspense } from "react";

import { LocaleEntryRedirect } from "@/components/site/locale-entry-redirect";
import { WebMcpRegistrar } from "@/components/site/webmcp-registrar";
import { ThemeProvider } from "@/components/theme-provider";
import { PageScrollbar, PageScrollbarProvider } from "@/components/ui/scroll-area";
import { LocaleProvider } from "@/lib/i18n/context";
import { LOCALE_ENTRY_SCRIPT } from "@/lib/i18n/entry-script";
import { getSiteMeta, SITE_X_HANDLE } from "@/lib/site";
import {
  SEARCH_FOR_AGENTS_DOCS_URL,
  SEARCH_FOR_AGENTS_INSTRUCTIONS,
} from "@/modules/agent-ready/constants";

import "./globals.css";

// 仅声明 400 字重并配合 font-synthesis: none，避免拉丁标题触发仿粗。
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

const DEFAULT_SITE = getSiteMeta("en");
const CONFIGURED_SITE_URL = process.env.SITE_URL?.trim().replace(/\/+$/, "");
const AGENT_SEARCH_ENDPOINT = CONFIGURED_SITE_URL
  ? `${CONFIGURED_SITE_URL}/.well-known/search?q={query}`
  : "/.well-known/search?q={query}";

// 根布局会预渲染为静态外壳，此处在未设置 SITE_URL 时回退相对路径。
export const metadata: Metadata = {
  title: {
    default: `${DEFAULT_SITE.name} · ${DEFAULT_SITE.title}`,
    template: `%s · ${DEFAULT_SITE.name}`,
  },
  description: DEFAULT_SITE.description,
  applicationName: DEFAULT_SITE.name,
  robots: { index: true, follow: true },
  // 分享图是 1:1 标志，用小卡片避免被裁成 2:1。
  twitter: { card: "summary", site: SITE_X_HANDLE },
  other: {
    "agent:instructions": SEARCH_FOR_AGENTS_INSTRUCTIONS,
    "agent:endpoint": AGENT_SEARCH_ENDPOINT,
    "agent:method": "GET",
    "agent:documentation": SEARCH_FOR_AGENTS_DOCS_URL,
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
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
          <LocaleProvider locale="en">
            <Suspense fallback={null}>
              <LocaleEntryRedirect />
            </Suspense>
            <PageScrollbarProvider>
              <WebMcpRegistrar />
              {children}
              <PageScrollbar />
            </PageScrollbarProvider>
          </LocaleProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}

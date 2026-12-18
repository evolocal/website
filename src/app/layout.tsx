import type { Metadata } from "next";
import localFont from "next/font/local";

import { ThemeProvider } from "@/components/theme-provider";
import { PageScrollbar, PageScrollbarProvider } from "@/components/ui/scroll-area";
import { LocaleProvider } from "@/lib/i18n/context";
import { getSiteMeta } from "@/lib/site";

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

// 根布局会预渲染为静态外壳，此处不写入依赖部署环境的 SITE_URL。
export const metadata: Metadata = {
  title: {
    default: `${DEFAULT_SITE.name} · ${DEFAULT_SITE.title}`,
    template: `%s · ${DEFAULT_SITE.name}`,
  },
  description: DEFAULT_SITE.description,
  applicationName: DEFAULT_SITE.name,
  robots: { index: true, follow: true },
  // 分享图是 1:1 标志，用小卡片避免被裁成 2:1。
  twitter: { card: "summary" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      suppressHydrationWarning
      className={`${grotesk.variable} ${geologica.variable} ${jetbrainsMono.variable} ${chakraPetch.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <ThemeProvider>
          <LocaleProvider locale="en">
            <PageScrollbarProvider>
              {children}
              <PageScrollbar />
            </PageScrollbarProvider>
          </LocaleProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}

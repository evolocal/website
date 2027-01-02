import type { ReactNode } from "react";

import { NotFoundContent } from "@/components/site/not-found-content";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import type { Locale } from "@/lib/i18n/config";

export function SiteShellLayout({ locale, children }: { locale: Locale; children: ReactNode }) {
  return (
    <>
      <SiteHeader locale={locale} />
      <main className="flex-1">{children}</main>
      <SiteFooter locale={locale} />
    </>
  );
}

export function SiteNotFoundView({ locale }: { locale?: Locale }) {
  return (
    <div className="page-container">
      <NotFoundContent locale={locale} />
    </div>
  );
}

export function RootNotFoundView({ locale = "en" }: { locale?: Locale }) {
  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader locale={locale} />
      <main className="page-container flex-1">
        <NotFoundContent locale={locale} />
      </main>
      <SiteFooter locale={locale} />
    </div>
  );
}

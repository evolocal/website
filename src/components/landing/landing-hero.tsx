import { ArrowRight, ChartNoAxesColumn } from "lucide-react";
import Link from "next/link";

import { VantageCloud } from "@/components/landing/vantage-cloud";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getLandingMessages } from "@/lib/i18n/messages/landing";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { getSiteMeta } from "@/lib/site";

export function LandingHero({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const t = getLandingMessages(locale).hero;
  const site = getSiteMeta(locale);

  return (
    <section className="v-hero" aria-labelledby="hero-title">
      <div className="v-container v-hero__grid">
        <div className="v-hero__copy">
          <h1 id="hero-title">
            {t.line1Prefix}
            <span>{t.line1Accent}</span>
            {t.line1Suffix}
            <br />
            {t.line2}
          </h1>
          <p className="v-hero__lead">{site.description}</p>
          <div className="v-hero__actions">
            <Link href={asRoute(localizePath("/directory", locale))} className="v-btn">
              {t.exploreDirectory} <ArrowRight aria-hidden />
            </Link>
            <Link href={asRoute(localizePath("/benchmarks", locale))} className="v-btn v-btn--line">
              <ChartNoAxesColumn aria-hidden /> {t.benchmarks}
            </Link>
          </div>
        </div>
        <VantageCloud />
      </div>
    </section>
  );
}

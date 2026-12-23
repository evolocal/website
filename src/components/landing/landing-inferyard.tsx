import { ArrowRight, Star } from "lucide-react";
import Link from "next/link";

import {
  InferYardDownloadLink,
  InferYardPlatformLinks,
} from "@/components/site/inferyard-download";
import { ToolLogo } from "@/components/site/tool-logo";
import { ButtonAnchor } from "@/components/ui/button";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getLandingMessages } from "@/lib/i18n/messages/landing";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { INFERYARD_REPO_URL } from "@/lib/site";

export function LandingInferYard({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const t = getLandingMessages(locale).inferyard;
  const features = [
    {
      title: t.features.recommendTitle,
      detail: t.features.recommendDetail,
    },
    {
      title: t.features.enginesTitle,
      detail: t.features.enginesDetail,
    },
    {
      title: t.features.magpieTitle,
      detail: t.features.magpieDetail,
    },
  ] as const;

  return (
    <section id="inferyard" className="v-inferyard v-container" aria-labelledby="inferyard-title">
      <div className="v-inferyard__grid">
        <div>
          <div className="v-inferyard__title @container">
            <ToolLogo slug="inferyard" name="InferYard" size="lg" />
            <h2 id="inferyard-title">InferYard</h2>
            <ButtonAnchor
              href={INFERYARD_REPO_URL}
              title="Star InferYard on GitHub"
              variant="ghost"
              className="h-11 gap-rel-atomic px-inset-micro-x text-ink-2"
            >
              <Star aria-hidden />
              <span>
                Star<span className="@max-md:sr-only"> on GitHub</span>
              </span>
            </ButtonAnchor>
          </div>
          <p>{t.description}</p>
          <div className="v-inferyard__actions">
            <InferYardDownloadLink locale={locale} className="v-btn">
              <span>
                {t.downloadPrefix} <span className="sr-only">InferYard </span>
                {t.downloadProduct}
              </span>
            </InferYardDownloadLink>
            <Link href={asRoute(localizePath("/tools/inferyard", locale))} className="v-text-link">
              {t.projectDetails} <ArrowRight aria-hidden />
            </Link>
            <Link href={asRoute(localizePath("/benchmarks", locale))} className="v-text-link">
              {t.viewBenchmarks} <ArrowRight aria-hidden />
            </Link>
          </div>
          <InferYardPlatformLinks locale={locale} className="v-inferyard__platforms" />
        </div>
        <dl className="v-inferyard__features">
          {features.map(({ title, detail }) => (
            <div key={title}>
              <dt>{title}</dt>
              <dd>{detail}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

import { ArrowRight, Cpu, Download, Layers, Plug, Star } from "lucide-react";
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
      icon: <Cpu aria-hidden />,
      title: t.features.recommendTitle,
      detail: t.features.recommendDetail,
    },
    {
      icon: <Layers aria-hidden />,
      title: t.features.enginesTitle,
      detail: t.features.enginesDetail,
    },
    {
      icon: <Plug aria-hidden />,
      title: t.features.endpointTitle,
      detail: t.features.endpointDetail,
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
              title={t.starTitle}
              locale={locale}
              className="h-11 gap-rel-atomic border-rule-strong px-inset-micro-x font-sans text-sm tracking-normal text-seal normal-case hover:border-seal hover:bg-seal-tint hover:text-seal @md:px-inset-control-compact-x"
            >
              <Star aria-hidden />
              <span>
                {t.starLabel}
                <span className="@max-md:sr-only">{t.starSuffix}</span>
              </span>
            </ButtonAnchor>
          </div>
          <p>{t.description}</p>
          <div className="v-inferyard__actions">
            <InferYardDownloadLink locale={locale} className="v-btn">
              <Download aria-hidden />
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
          {features.map(({ icon, title, detail }) => (
            <div key={title}>
              <dt>
                {icon}
                {title}
              </dt>
              <dd>{detail}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

import { ArrowRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";

import {
  HardwareEffectPlate,
  type PartialFilterSettings,
} from "@/components/landing/hardware-effect-plate";
import { FoldableSection } from "@/components/ui/foldable-section";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getLandingMessages } from "@/lib/i18n/messages/landing";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { getHardwareSpecimens, getMemoryPrinciples } from "@/modules/landing/data";

const PLATE_SETTINGS: {
  light: PartialFilterSettings;
  dark: PartialFilterSettings;
} = {
  light: {
    mask: 22,
    strength: 32,
    size: 0,
    spacing: 0,
    palette: "original",
  },
  dark: {
    mask: 30,
    strength: 34,
    size: 0,
    spacing: 0,
    palette: "original",
  },
};

export function HardwareComparison({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const t = getLandingMessages(locale).hardware;
  const specimens = getHardwareSpecimens(locale);
  const principles = getMemoryPrinciples(locale);

  return (
    <section className="v-hardware v-container" aria-labelledby="stack-title">
      <div className="v-section-head">
        <h2 id="stack-title">{t.sectionTitle}</h2>
      </div>

      <FoldableSection
        mobileOnly
        collapsedHeight={280}
        fadeHeight={64}
        openLabel={t.showAllHardware}
        closeLabel={t.showLessHardware}
        locale={locale}
      >
        <div className="v-specimens">
          {specimens.map((item, index) => (
            <article key={item.id} id={`hw-${item.id}`} className="v-hw-plate">
              <div className="v-hw-caption">
                <span aria-hidden>FIG. {String(index + 1).padStart(2, "0")}</span>
                {item.architecture}
              </div>
              <HardwareEffectPlate
                src={item.imageSrc}
                width={item.imageWidth}
                height={item.imageHeight}
                alt={item.imageAlt}
                objectPosition={item.imagePosition}
                label={item.name}
                lightSettings={PLATE_SETTINGS.light}
                darkSettings={PLATE_SETTINGS.dark}
              />
              <h3>{item.name}</h3>
              <p className="v-hw-summary">{item.summary}</p>
              <dl className="v-hw-specs">
                <div>
                  <dt>{t.bottleneckLabel}</dt>
                  <dd>{item.bottleneck}</dd>
                </div>
                <div>
                  <dt>{t.backendsLabel}</dt>
                  <dd>{item.backends}</dd>
                </div>
              </dl>
              <Link href={asRoute(localizePath(item.directoryHref, locale))} className="v-text-link">
                {item.directoryLabel} <ArrowRight aria-hidden />
              </Link>
            </article>
          ))}
        </div>
      </FoldableSection>

      <div className="v-guide">
        <div>
          <h3>{t.guideTitle}</h3>
          <Link href={asRoute(localizePath("/blog/local-ai-hardware-math", locale))} className="v-text-link">
            {t.guideLink} <ArrowUpRight aria-hidden />
          </Link>
        </div>
        <div>
          {principles.map(({ title, detail }) => (
            <details key={title}>
              <summary>{title}</summary>
              <p>{detail}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

import { ArrowUpRight } from "lucide-react";
import type { CSSProperties } from "react";

import "./partner-communities.css";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { getPartnerCommunities, getPartnerCommunitiesCopy } from "@/lib/partners";

export interface PartnerCommunitiesStripProps {
  locale?: Locale;
  variant?: "landing" | "about";
  revealStagger?: boolean;
}

export function PartnerCommunitiesStrip({
  locale = DEFAULT_LOCALE,
  variant = "landing",
  revealStagger = false,
}: PartnerCommunitiesStripProps) {
  const partners = getPartnerCommunities(locale);
  const copy = getPartnerCommunitiesCopy(locale);
  const common = getContentMessages(locale).common;

  return (
    <ul className="partner-strip" data-variant={variant} aria-label={copy.listAriaLabel}>
      {partners.map((partner, idx) => (
        <li
          key={partner.slug}
          className="partner-strip__item"
          data-reveal={revealStagger ? "stagger" : undefined}
          style={revealStagger ? ({ "--stagger": idx } as CSSProperties) : undefined}
        >
          <a
            href={partner.url}
            target="_blank"
            rel="noopener noreferrer"
            className="partner-strip__link"
          >
            <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" className="partner-strip__arrow" />
            <span className="partner-strip__stage" aria-hidden="true">
              {partner.logoKind === "icon-wordmark" ? (
                <span className="partner-strip__lockup">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={partner.logoSrc}
                    alt=""
                    width={partner.logoWidth}
                    height={partner.logoHeight}
                    loading="lazy"
                    decoding="async"
                    data-tone={partner.logoTone}
                    className="partner-strip__icon"
                  />
                  <span className="partner-strip__wordmark">{partner.wordmarkText ?? partner.name}</span>
                </span>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={partner.logoSrc}
                  alt=""
                  width={partner.logoWidth}
                  height={partner.logoHeight}
                  loading="lazy"
                  decoding="async"
                  data-tone={partner.logoTone}
                  data-scale={partner.logoScale}
                  className="partner-strip__logo"
                />
              )}
            </span>
            <span className="partner-strip__name">{partner.name}</span>
            <span className="sr-only">{common.opensInNewTabSr}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function LandingPartners({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const copy = getPartnerCommunitiesCopy(locale);

  return (
    <section id="partners" className="v-partners v-container" aria-labelledby="partners-title">
      <div className="v-partners__head">
        <h2 id="partners-title">{copy.heading}</h2>
      </div>
      <PartnerCommunitiesStrip locale={locale} variant="landing" />
    </section>
  );
}

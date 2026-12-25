import Link from "next/link";
import { ArrowUpRight, FolderGit2, MessageSquarePlus, MessageSquareWarning, Rss } from "lucide-react";
import type { Metadata } from "next";
import type { CSSProperties } from "react";

import "@/app/(site)/about/about.css";
import "@/app/(site)/about/about-sections.css";
import { AboutMotionController } from "@/components/about/about-motion";
import { AboutSeal } from "@/components/about/about-seal";
import { QualitySignalShowcase } from "@/components/about/signal-filter-canvas";
import { PartnerCommunitiesStrip } from "@/components/site/partner-communities";
import { CropMarks } from "@/components/ui/crop-marks";
import { JsonLd } from "@/components/ui/json-ld";
import { SocialPlatformIcon } from "@/components/ui/social-icons";
import { DEFAULT_LOCALE, ogLocale, type Locale } from "@/lib/i18n/config";
import { getAboutMessages } from "@/lib/i18n/messages/about";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { buildLocaleAlternates, localizePath } from "@/lib/i18n/routing";
import { getPartnerCommunitiesCopy } from "@/lib/partners";
import { asRoute } from "@/lib/routes";
import {
  getSiteMeta,
  shareCardImages,
  SITE_SAME_AS_URLS,
  SITE_SOCIAL_LINKS,
  SITE_URL,
} from "@/lib/site";

export function buildAboutMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  const t = getAboutMessages(locale);
  const site = getSiteMeta(locale);
  const path = localizePath("/about", locale);

  return {
    metadataBase: new URL(SITE_URL),
    title: t.metaTitle,
    description: t.metaDescription,
    alternates: buildLocaleAlternates("/about", locale),
    openGraph: {
      images: shareCardImages(),
      type: "website",
      locale: ogLocale(locale),
      siteName: site.name,
      url: `${SITE_URL}${path}`,
      title: `${t.metaTitle} · ${site.name}`,
      description: t.metaDescription,
    },
  };
}

export function AboutPageView({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const t = getAboutMessages(locale);
  const common = getContentMessages(locale).common;
  const partnersCopy = getPartnerCommunitiesCopy(locale);
  const site = getSiteMeta(locale);

  const exitChannels = [
    {
      href: localizePath("/feedback", locale),
      name: t.channels.feedbackName,
      desc: t.channels.feedbackDesc,
      icon: MessageSquarePlus,
      kind: "internal" as const,
    },
    {
      href: localizePath("/feed.xml", locale),
      name: t.channels.rssName,
      desc: t.channels.rssDesc,
      icon: Rss,
      kind: "rss" as const,
    },
    {
      href: site.issuesUrl,
      name: t.channels.issuesName,
      desc: t.channels.issuesDesc,
      icon: MessageSquareWarning,
      kind: "external" as const,
    },
    {
      href: site.repoUrl,
      name: t.channels.repoName,
      desc: t.channels.repoDesc,
      icon: FolderGit2,
      kind: "external" as const,
    },
  ];

  const orgLd = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: site.name,
    description: site.description,
    url: SITE_URL,
    sameAs: [...SITE_SAME_AS_URLS],
  };

  return (
    <div className="ab-page">
      <JsonLd data={orgLd} />
      <AboutMotionController />

      <header data-header-banner className="ab-hero">
        <div className="ab-hero__copy">
          <h1 className="ab-hero__title">
            <span className="ab-hero__line">
              <span className="ab-hero__line-inner">{t.heroLine1}</span>
            </span>
            <span className="ab-hero__line">
              <span className="ab-hero__line-inner ab-hero__line-inner--accent">{t.heroLine2}</span>
            </span>
          </h1>

          <p className="ab-hero__lead">{t.heroLead(site.name)}</p>
        </div>

        <div className="ab-hero__seal-wrap" aria-hidden="true">
          <CropMarks />
          <AboutSeal className="ab-seal" locale={locale} />
        </div>
      </header>

      <section className="ab-chapter" aria-labelledby="ab-pillars-heading" data-reveal="">
        <div className="ab-chapter__head">
          <h2 id="ab-pillars-heading" className="ab-chapter__title">
            {t.pillarsHeading}
          </h2>
          <span className="ab-chapter__note">{t.pillarsNote}</span>
        </div>

        <ol className="ab-bands">
          {t.pillars.map((band, idx) => (
            <li
              key={band.href}
              className="ab-bands__item"
              data-reveal="stagger"
              style={{ "--stagger": idx } as CSSProperties}
            >
              <Link href={asRoute(localizePath(band.href, locale))} className="ab-band">
                <span className="ab-band__num">{band.index}</span>
                <h3 className="ab-band__title">{band.title}</h3>
                <p className="ab-band__desc">{band.description}</p>
                <ArrowUpRight size={17} strokeWidth={1.5} aria-hidden="true" className="ab-band__arrow" />
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <section className="ab-chapter ab-chapter--ruled" aria-labelledby="ab-quality-heading" data-reveal="">
        <QualitySignalShowcase stages={t.qualityStages} locale={locale} />
      </section>

      <section className="ab-chapter" aria-label={t.polarityAria} data-reveal="">
        <div className="ab-polarity">
          <CropMarks />

          <div className="ab-polarity__pane ab-polarity__pane--in" data-reveal="pane">
            <div className="ab-polarity__head">
              <h2 className="ab-polarity__title">{t.inclusionTitle}</h2>
              <span className="ab-polarity__tag">{t.inclusionTag}</span>
            </div>
            <ol className="ab-polarity__list">
              {t.inclusionGates.map((item) => (
                <li key={item.index} className="ab-polarity__row">
                  <span className="ab-polarity__num">{item.index}</span>
                  <div>
                    <h3 className="ab-polarity__item-title">{item.title}</h3>
                    <p className="ab-polarity__item-desc">{item.desc}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div
            className="ab-polarity__pane ab-polarity__pane--out"
            data-reveal="pane"
            style={{ "--stagger": 1 } as CSSProperties}
          >
            <div className="ab-polarity__head">
              <h2 className="ab-polarity__title">{t.refusalsTitle}</h2>
              <span className="ab-polarity__tag">{t.refusalsTag}</span>
            </div>
            <ol className="ab-polarity__list">
              {t.refusals.map((item) => (
                <li key={item.index} className="ab-polarity__row">
                  <span className="ab-polarity__num">{item.index}</span>
                  <div>
                    <h3 className="ab-polarity__item-title">{item.title}</h3>
                    <p className="ab-polarity__item-desc">{item.desc}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <section className="ab-chapter ab-chapter--ruled" aria-labelledby="ab-partners-heading" data-reveal="">
        <div className="ab-chapter__head">
          <h2 id="ab-partners-heading" className="ab-chapter__title">
            {partnersCopy.heading}
          </h2>
        </div>

        <PartnerCommunitiesStrip locale={locale} variant="about" revealStagger />
      </section>

      <section className="ab-chapter ab-chapter--ruled" aria-labelledby="ab-follow-heading" data-reveal="">
        <div className="ab-close">
          <div>
            <h2 id="ab-follow-heading" className="ab-close__statement">
              {t.followHeading}
            </h2>
            <p className="ab-close__sub">{t.followSub}</p>
            <ul className="ab-close__socials" aria-label={t.socialAria}>
              {SITE_SOCIAL_LINKS.map((item) => (
                <li key={item.id}>
                  <a
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ab-close__social-link"
                    title={`${item.label} (${item.handle})`}
                  >
                    <SocialPlatformIcon platform={item.id} size={14} className="ab-close__social-icon" />
                    <span>{item.label}</span>
                    <ArrowUpRight size={12} strokeWidth={1.5} aria-hidden="true" className="ab-close__social-ext" />
                    <span className="sr-only">{common.opensInNewTabSr}</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <ul className="ab-close__list">
            {exitChannels.map((channel, idx) => {
              const Icon = channel.icon;
              const inner = (
                <>
                  <Icon size={15} strokeWidth={1.5} aria-hidden="true" className="ab-close__icon" />
                  <span className="ab-close__name">{channel.name}</span>
                  <span className="ab-close__desc">{channel.desc}</span>
                  <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" className="ab-close__ext" />
                  {channel.kind === "external" ? (
                    <span className="sr-only">{common.opensInNewTabSr}</span>
                  ) : channel.kind === "rss" ? (
                    <span className="sr-only">{t.channels.rssSr}</span>
                  ) : null}
                </>
              );
              return (
                <li
                  key={channel.href}
                  data-reveal="stagger"
                  style={{ "--stagger": idx } as CSSProperties}
                >
                  {channel.kind === "internal" ? (
                    <Link href={asRoute(channel.href)} className="ab-close__link">
                      {inner}
                    </Link>
                  ) : (
                    <a
                      href={channel.href}
                      target={channel.kind === "external" ? "_blank" : undefined}
                      rel={channel.kind === "external" ? "noopener noreferrer" : undefined}
                      className="ab-close__link"
                    >
                      {inner}
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </section>
    </div>
  );
}

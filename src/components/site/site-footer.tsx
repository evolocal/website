import Link from "next/link";
import { Rss, Search } from "lucide-react";

import "./site-chrome.css";
import { FooterWordmark } from "@/components/site/footer-wordmark";
import { InferYardDownloadLink } from "@/components/site/inferyard-download";
import { BrandLogo } from "@/components/ui/brand-logo";
import { SocialPlatformIcon } from "@/components/ui/social-icons";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { INFERYARD_DOWNLOAD_URL, INFERYARD_REPO_URL, SITE, SITE_SOCIAL_LINKS } from "@/lib/site";

export function SiteFooter({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const t = getCommonMessages(locale).footer;
  const columns = [
    {
      heading: t.navHeading,
      links: [
        { href: localizePath("/directory", locale), label: getCommonMessages(locale).nav.directory },
        { href: localizePath("/benchmarks", locale), label: getCommonMessages(locale).nav.benchmarks },
        { href: localizePath("/blog", locale), label: getCommonMessages(locale).nav.blog },
        { href: localizePath("/feed", locale), label: getCommonMessages(locale).nav.feed },
      ],
    },
    {
      heading: t.inferyardHeading,
      links: [
        { href: localizePath("/tools/inferyard", locale), label: t.inferyardIntro },
        { href: INFERYARD_DOWNLOAD_URL, label: t.downloadStudio, external: true, studioDownload: true },
        { href: INFERYARD_REPO_URL, label: t.github, external: true },
      ],
    },
    {
      heading: t.aboutHeading,
      links: [
        { href: localizePath("/about", locale), label: t.aboutSite },
        { href: localizePath("/feedback", locale), label: t.feedback },
        { href: localizePath("/search", locale), label: t.siteSearch },
        { href: localizePath("/blog/feed.xml", locale), label: t.blogRss, external: true },
        { href: "/sitemap.xml", label: t.sitemap, external: true },
      ],
    },
  ] as const;

  return (
    <footer className="v-footer">
      <div className="v-chrome-container">
        <div className="v-footer__top">
          <div className="v-footer__brand-col">
            <Link
              href={asRoute(localizePath("/", locale))}
              prefetch={false}
              className="v-footer__brand"
              aria-label={t.homeAria}
            >
              <BrandLogo className="v-footer__brand-logo" eager={false} />
            </Link>
            <p className="v-footer__bio">{t.bio}</p>
            <ul className="v-footer__socials" aria-label={t.socialAria}>
              {SITE_SOCIAL_LINKS.map((item) => (
                <li key={item.id}>
                  <a
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="v-footer__icon-btn"
                    aria-label={`${item.label}${t.opensInNewTab}`}
                    title={`${item.label} (${item.handle})`}
                  >
                    <SocialPlatformIcon platform={item.id} />
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div className="v-footer__cols">
            {columns.map((col) => (
              <nav key={col.heading} aria-label={col.heading} className="v-footer__col">
                <h2 className="v-footer__col-title">{col.heading}</h2>
                <ul className="v-footer__col-list">
                  {col.links.map((item) => (
                    <li key={item.href}>
                      {"studioDownload" in item && item.studioDownload ? (
                        <InferYardDownloadLink locale={locale} className="v-footer__col-link">
                          {item.label}
                        </InferYardDownloadLink>
                      ) : "external" in item && item.external ? (
                        <a href={item.href} className="v-footer__col-link">
                          {item.label}
                        </a>
                      ) : (
                        <Link href={asRoute(item.href)} prefetch={false} className="v-footer__col-link">
                          {item.label}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </nav>
            ))}
          </div>
        </div>

        <div className="v-footer__bar">
          <p className="v-footer__copy">© 2026 {SITE.name}</p>
          <div className="v-footer__utils">
            <Link
              href={asRoute(localizePath("/search", locale))}
              prefetch={false}
              className="v-footer__icon-btn"
              aria-label={t.siteSearch}
              title={t.siteSearch}
            >
              <Search size={15} strokeWidth={1.6} aria-hidden="true" />
            </Link>
            <a
              href={localizePath("/feed.xml", locale)}
              className="v-footer__icon-btn"
              aria-label={t.rssFeed}
              title={t.rssFeed}
            >
              <Rss size={15} strokeWidth={1.6} aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>

      <div className="v-chrome-container v-footer__wordmark-shell">
        <FooterWordmark />
      </div>
    </footer>
  );
}

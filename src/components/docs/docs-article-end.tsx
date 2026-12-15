import Link from "next/link";
import { ArrowLeft, ArrowRight, ArrowUpRight, FolderGit2, MessageSquareWarning } from "lucide-react";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { asRoute } from "@/lib/routes";
import { SITE } from "@/lib/site";

import type { DocsPagerLink } from "./docs-types";

export function DocsArticleEnd({
  previous,
  next,
  locale = DEFAULT_LOCALE,
}: {
  previous?: DocsPagerLink | null;
  next?: DocsPagerLink | null;
  locale?: Locale;
}) {
  const t = getCommonMessages(locale).docs;
  const helpChannels = [
    {
      href: SITE.issuesUrl,
      title: t.githubIssuesTitle,
      description: t.githubIssuesDesc,
      icon: MessageSquareWarning,
    },
    {
      href: SITE.communityUrl,
      title: t.communityTitle,
      description: t.communityDesc,
      icon: FolderGit2,
    },
  ] as const;

  return (
    <div className="docs-end">
      <section className="docs-help" aria-labelledby="docs-help-title">
        <div className="docs-help__intro">
          <h2 id="docs-help-title" className="docs-help__title">
            {t.helpTitle}
          </h2>
          <p className="docs-help__desc">{t.helpDesc}</p>
        </div>
        <ul className="docs-help__channels">
          {helpChannels.map((channel) => {
            const Icon = channel.icon;
            return (
              <li key={channel.href}>
                <a
                  href={channel.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="docs-help__channel"
                >
                  <span className="docs-help__channel-head">
                    <Icon size={15} strokeWidth={1.5} aria-hidden="true" className="docs-help__icon" />
                    <span className="docs-help__channel-title">{channel.title}</span>
                    <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" className="docs-help__ext" />
                  </span>
                  <span className="docs-help__channel-desc">{channel.description}</span>
                </a>
              </li>
            );
          })}
        </ul>
      </section>

      {(previous || next) && (
        <nav aria-label={t.pagerAria} className="docs-pager">
          {previous ? (
            <Link href={asRoute(previous.href)} className="docs-pager__link docs-pager__link--prev">
              <span className="docs-pager__label">
                <ArrowLeft size={13} strokeWidth={1.5} aria-hidden="true" />
                {previous.label}
              </span>
              <span className="docs-pager__title">{previous.title}</span>
            </Link>
          ) : (
            <span aria-hidden="true" />
          )}

          {next ? (
            <Link href={asRoute(next.href)} className="docs-pager__link docs-pager__link--next">
              <span className="docs-pager__label">
                {next.label}
                <ArrowRight size={13} strokeWidth={1.5} aria-hidden="true" />
              </span>
              <span className="docs-pager__title">{next.title}</span>
            </Link>
          ) : (
            <span aria-hidden="true" />
          )}
        </nav>
      )}
    </div>
  );
}

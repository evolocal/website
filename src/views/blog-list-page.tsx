import Link from "next/link";
import { ArrowRight, Rss } from "lucide-react";
import type { Metadata } from "next";

import "@/components/blog/blog-layout.css";
import { BlogAuthorPopover } from "@/components/blog/blog-author-popover";
import { CropMarks } from "@/components/ui/crop-marks";
import { ListRow } from "@/components/ui/list-row";
import { SectionHeading } from "@/components/ui/section-heading";
import { Tag } from "@/components/ui/tag";
import { formatFullDate, formatShortDate } from "@/lib/format";
import { DEFAULT_LOCALE, ogLocale, type Locale } from "@/lib/i18n/config";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { buildLocaleAlternates, localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { getSiteMeta, shareCardImages, SITE_URL } from "@/lib/site";
import { getBlogAuthor } from "@/modules/blog/authors";
import { formatIssueNumber } from "@/modules/blog/parse";
import { listBlogPosts } from "@/modules/blog/posts";

export function buildBlogListMetadata(locale: Locale = DEFAULT_LOCALE): Metadata {
  const site = getSiteMeta(locale);
  const t = getContentMessages(locale).blog;
  const description = t.metaDescription(site.name);
  const blogPath = localizePath("/blog", locale);
  const rssPath = localizePath("/blog/feed.xml", locale);

  return {
    metadataBase: new URL(SITE_URL),
    title: t.metaTitle,
    description,
    alternates: {
      ...buildLocaleAlternates("/blog", locale),
      types: {
        "application/rss+xml": `${SITE_URL}${rssPath}`,
      },
    },
    openGraph: {
      images: shareCardImages(),
      type: "website",
      locale: ogLocale(locale),
      siteName: site.name,
      url: `${SITE_URL}${blogPath}`,
      title: `${t.metaTitle} · ${site.name}`,
      description,
    },
  };
}

export async function BlogIndexPageView({ locale = DEFAULT_LOCALE }: { locale?: Locale } = {}) {
  const t = getContentMessages(locale).blog;
  const nav = getCommonMessages(locale).nav;
  const posts = await listBlogPosts(locale);
  const [lead, ...rest] = posts;
  const leadAuthor = lead ? getBlogAuthor(lead.author, locale) : null;
  const rssPath = localizePath("/blog/feed.xml", locale);

  return (
    <div className="blog-route page-container pt-10 pb-0 lg:pt-14">
      <SectionHeading
        as="h1"
        title={t.headingTitle}
        note={t.headingNote(posts.length)}
        actions={
          <a
            href={rssPath}
            className="inline-flex items-center gap-rel-atomic text-seal transition-colors hover:underline"
          >
            <Rss size={14} strokeWidth={1.5} aria-hidden="true" />
            <span>{t.subscribeRss}</span>
          </a>
        }
      />

      {!lead ? (
        <div className="mt-8 border-b border-rule py-10">
          <p className="font-display text-xl leading-snug">{t.emptyTitle}</p>
          <p className="mt-2 max-w-[54ch] text-sm leading-relaxed text-ink-2">
            {t.emptyLeadBefore}
            <Link href={asRoute(localizePath("/benchmarks", locale))} className="text-seal hover:underline">
              {nav.benchmarks}
            </Link>
            {t.emptyLeadMiddle}
            <Link href={asRoute(localizePath("/directory", locale))} className="text-seal hover:underline">
              {nav.directory}
            </Link>
            {t.emptyLeadAfter}
          </p>
        </div>
      ) : (
        <>
          <article className="relative mt-8 border border-rule-strong p-inset-plate">
            <CropMarks />

            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-2">
              <h2 className="font-display text-[24px] leading-[1.22] font-semibold tracking-[-0.02em] text-balance sm:text-[30px]">
                <Link
                  href={asRoute(localizePath(`/blog/${lead.slug}`, locale))}
                  className="text-ink transition-colors hover:text-seal hover:underline"
                >
                  {lead.title}
                </Link>
              </h2>
              <Tag tone="seal">{formatIssueNumber(lead.issueNumber)}</Tag>
            </div>

            <p className="mt-3 text-pretty text-base leading-relaxed text-ink-2">{lead.summary}</p>

            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs leading-5 tracking-[0.06em] text-ink-3">
              <span>
                {leadAuthor ? <BlogAuthorPopover author={leadAuthor} locale={locale} /> : lead.author}
              </span>
              <span aria-hidden="true">·</span>
              <time dateTime={lead.publishedAt.toISOString()}>
                {formatFullDate(lead.publishedAt, locale)}
              </time>
              <span aria-hidden="true">·</span>
              <span>{t.readingTime(lead.readingMinutes)}</span>
            </div>

            <div className="mt-6 flex flex-col gap-4 border-t border-rule pt-4 sm:flex-row sm:items-center sm:justify-between">
              {lead.tags.length > 0 ? (
                <ul className="flex flex-wrap gap-2" aria-label={t.tagsAria}>
                  {lead.tags.map((tag) => (
                    <li
                      key={tag}
                      className="border border-rule px-inset-micro-x py-inset-micro-y font-mono text-[11px] leading-5 tracking-[0.06em] text-ink-3"
                    >
                      {tag}
                    </li>
                  ))}
                </ul>
              ) : (
                <span />
              )}

              <Link
                href={asRoute(localizePath(`/blog/${lead.slug}`, locale))}
                className="inline-flex items-center gap-rel-atomic font-mono text-xs leading-5 tracking-[0.08em] text-seal transition-colors hover:text-ink hover:underline sm:shrink-0"
              >
                <span>{t.readArticle}</span>
                <ArrowRight size={14} strokeWidth={1.5} aria-hidden="true" />
              </Link>
            </div>
          </article>

          {rest.length > 0 && (
            <section className="mt-14">
              <SectionHeading title={t.morePosts} note={t.morePostsCount(rest.length)} />
              <ul className="border-t border-rule">
                {rest.map((post) => (
                  <ListRow
                    key={post.slug}
                    href={localizePath(`/blog/${post.slug}`, locale)}
                    title={post.title}
                    wrap
                    leading={
                      <span className="shrink-0 font-mono text-xs leading-6 tracking-[0.08em] text-seal">
                        {formatIssueNumber(post.issueNumber)}
                      </span>
                    }
                    folio={`${formatShortDate(post.publishedAt, locale)} · ${t.readingTime(post.readingMinutes)}`}
                  >
                    {post.summary}
                  </ListRow>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

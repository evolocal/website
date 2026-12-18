import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Rss } from "lucide-react";
import type { Metadata } from "next";

import "@/components/docs/docs-layout.css";
import "@/components/blog/blog-layout.css";
import { BlogAuthorPopover } from "@/components/blog/blog-author-popover";
import { DocsOutline } from "@/components/docs/docs-outline";
import { ReadingProgress } from "@/components/site/reading-progress";
import { JsonLd } from "@/components/ui/json-ld";
import { ArticleMarkdown } from "@/components/ui/markdown";
import { ArticleScrollLandmarks } from "@/components/ui/scroll-area";
import { formatFullDate } from "@/lib/format";
import { DEFAULT_LOCALE, ogLocale, type Locale } from "@/lib/i18n/config";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { getContentMessages } from "@/lib/i18n/messages/content";
import { buildLocaleAlternates, localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { getSiteMeta, shareCardImages, SITE_URL } from "@/lib/site";
import { getBlogAuthor } from "@/modules/blog/authors";
import { formatIssueNumber } from "@/modules/blog/parse";
import { getAdjacentBlogPosts, getBlogPost } from "@/modules/blog/posts";
import { extractHeadings } from "@/modules/content/markdown";

export async function buildBlogDetailMetadata(
  params: Promise<{ slug: string }>,
  locale: Locale = DEFAULT_LOCALE,
): Promise<Metadata> {
  const { slug } = await params;
  const t = getContentMessages(locale).blog;
  const site = getSiteMeta(locale);
  const post = await getBlogPost(slug, locale);
  if (!post) return { title: t.notFoundTitle, robots: { index: false } };

  const canonical = localizePath(`/blog/${post.slug}`, locale);
  const rssPath = localizePath("/blog/feed.xml", locale);

  return {
    metadataBase: new URL(SITE_URL),
    title: post.title,
    description: post.description,
    alternates: {
      ...buildLocaleAlternates(`/blog/${post.slug}`, locale),
      types: {
        "application/rss+xml": `${SITE_URL}${rssPath}`,
      },
    },
    openGraph: {
      images: shareCardImages(),
      type: "article",
      locale: ogLocale(locale),
      siteName: site.name,
      url: `${SITE_URL}${canonical}`,
      title: post.title,
      description: post.description,
      publishedTime: post.publishedAt.toISOString(),
      modifiedTime: post.updatedAt.toISOString(),
      authors: [post.author],
      tags: post.tags,
    },
  };
}

const TITLE_PHRASE_RE =
  /([A-Za-z0-9][A-Za-z0-9._+-]*(?:\s+[A-Za-z0-9][A-Za-z0-9._+-]*){1,2}|(?<=\s)[\p{Script=Han}]{2,4}(?=\s))/gu;

function renderTitle(title: string, locale: Locale) {
  if (locale === "en") return title;
  return title.split(TITLE_PHRASE_RE).map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

export async function BlogPostPageView({
  params,
  locale = DEFAULT_LOCALE,
}: {
  params: Promise<{ slug: string }>;
  locale?: Locale;
}) {
  const { slug } = await params;
  const post = await getBlogPost(slug, locale);
  if (!post) notFound();

  const t = getContentMessages(locale).blog;
  const common = getCommonMessages(locale).docs;
  const site = getSiteMeta(locale);
  const { newer, older } = await getAdjacentBlogPosts(slug, locale);
  const authorProfile = getBlogAuthor(post.author, locale);
  const authorSameAs = [authorProfile?.github, authorProfile?.x, authorProfile?.website].filter(
    (item): item is string => Boolean(item),
  );
  const headings = extractHeadings(post.body);
  const publishedDay = formatFullDate(post.publishedAt, locale);
  const updatedDay = formatFullDate(post.updatedAt, locale);
  const showUpdated = updatedDay !== publishedDay;
  const hasAdjacent = Boolean(older || newer);
  const blogPath = localizePath("/blog", locale);
  const rssPath = localizePath("/blog/feed.xml", locale);
  const canonicalUrl = `${SITE_URL}${localizePath(`/blog/${post.slug}`, locale)}`;

  const articleLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: post.description,
    inLanguage: locale === "zh" ? "zh-CN" : "en",
    author: {
      "@type": "Person",
      name: authorProfile?.name ?? post.author,
      ...(authorProfile?.github ? { url: authorProfile.github } : {}),
      ...(authorSameAs.length > 0 ? { sameAs: authorSameAs } : {}),
    },
    publisher: {
      "@type": "Organization",
      name: site.name,
      url: SITE_URL,
    },
    datePublished: post.publishedAt.toISOString(),
    dateModified: post.updatedAt.toISOString(),
    mainEntityOfPage: canonicalUrl,
    keywords: post.tags.join(", "),
  };

  return (
    <>
      <JsonLd data={articleLd} />
      <ReadingProgress />
      <ArticleScrollLandmarks watchKey={`${locale}:${post.slug}`} />

      <div className="blog-route blog-shell">
        <header data-header-banner className="blog-header">
          <div className="blog-header__top">
            <nav aria-label={t.breadcrumbAria}>
              <ol className="flex flex-wrap items-center gap-rel-atomic font-mono text-xs leading-5 text-ink-3">
                <li>
                  <Link href={asRoute(blogPath)} className="hover:text-ink">
                    {t.headingTitle}
                  </Link>
                </li>
                <li aria-hidden="true">/</li>
                <li aria-current="page" className="text-ink">
                  {formatIssueNumber(post.issueNumber)}
                </li>
              </ol>
            </nav>

            <span className="blog-header__kicker">{t.kicker}</span>
          </div>

          <h1 className="blog-header__title">{renderTitle(post.title, locale)}</h1>
          <p className="blog-header__summary">{post.summary}</p>

          <div className="blog-header__meta">
            <dl className="blog-meta-strip" aria-label={t.metaAria}>
              <div className="blog-meta-strip__item">
                <dt>{t.metaAuthor}</dt>
                <dd>
                  {authorProfile ? <BlogAuthorPopover author={authorProfile} locale={locale} /> : post.author}
                </dd>
              </div>
              <div className="blog-meta-strip__item">
                <dt>{t.metaPublished}</dt>
                <dd>
                  <time dateTime={post.publishedAt.toISOString()}>{publishedDay}</time>
                </dd>
              </div>
              {showUpdated && (
                <div className="blog-meta-strip__item">
                  <dt>{t.metaUpdated}</dt>
                  <dd>
                    <time dateTime={post.updatedAt.toISOString()}>{updatedDay}</time>
                  </dd>
                </div>
              )}
              <div className="blog-meta-strip__item">
                <dt>{t.metaReading}</dt>
                <dd>{t.readingTime(post.readingMinutes)}</dd>
              </div>
            </dl>

            {post.tags.length > 0 && (
              <ul className="blog-header__tags" aria-label={t.tagsAria}>
                {post.tags.map((tag) => (
                  <li
                    key={tag}
                    className="border border-rule px-inset-micro-x py-inset-micro-y font-mono text-[11px] leading-5 tracking-[0.06em] text-ink-3"
                  >
                    {tag}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </header>

        {headings.length > 0 && (
          <details className="blog-outline-mobile">
            <summary className="blog-outline-mobile__summary">{common.outlineHeading}</summary>
            <nav aria-label={common.outlineNavAria}>
              <ol className="blog-outline-mobile__list">
                {headings.map((heading) => (
                  <li key={heading.id} data-level={heading.level}>
                    <a href={`#${heading.id}`} className="blog-outline-mobile__link">
                      {heading.text}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          </details>
        )}

        <div className="blog-grid mt-8">
          <article className="blog-article-main">
            <ArticleMarkdown markdown={post.body} assetBasePath={`/blog/${post.slug}`} locale={locale} />

            <footer className="blog-footer">
              <div className="blog-footer__bar">
                <Link href={asRoute(blogPath)} className="blog-footer__back">
                  <ArrowLeft size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span>{t.backToList}</span>
                </Link>

                <a href={rssPath} className="blog-footer__rss">
                  <Rss size={13} strokeWidth={1.5} aria-hidden="true" />
                  <span>{t.subscribeRssWithPath(rssPath)}</span>
                </a>
              </div>

              {hasAdjacent && (
                <nav aria-label={t.pagerAria} className="blog-pager">
                  {older ? (
                    <Link
                      href={asRoute(localizePath(`/blog/${older.slug}`, locale))}
                      className="blog-pager__card group"
                    >
                      <span className="block font-mono text-[11px] leading-4 tracking-[0.14em] text-ink-3">
                        {t.olderPost} · {formatIssueNumber(older.issueNumber)}
                      </span>
                      <span className="mt-rel-tight block text-sm leading-6 text-ink group-hover:text-seal group-hover:underline">
                        {older.title}
                      </span>
                    </Link>
                  ) : (
                    <span aria-hidden="true" />
                  )}

                  {newer && (
                    <Link
                      href={asRoute(localizePath(`/blog/${newer.slug}`, locale))}
                      className="blog-pager__card blog-pager__card--next group"
                    >
                      <span className="block font-mono text-[11px] leading-4 tracking-[0.14em] text-ink-3">
                        {t.newerPost} · {formatIssueNumber(newer.issueNumber)}
                      </span>
                      <span className="mt-rel-tight block text-sm leading-6 text-ink group-hover:text-seal group-hover:underline">
                        {newer.title}
                      </span>
                    </Link>
                  )}
                </nav>
              )}
            </footer>
          </article>

          <DocsOutline headings={headings} locale={locale} />
        </div>
      </div>
    </>
  );
}

import { ArrowRight, ChevronDown, Download, Star } from "lucide-react";
import Link from "next/link";

import { BenchmarksAgentSkillBar } from "@/components/site/benchmarks-agent-skill";
import {
  InferYardDownloadButton,
  InferYardPlatformLinks,
} from "@/components/site/inferyard-download";
import { ToolLogo } from "@/components/site/tool-logo";
import { ButtonAnchor } from "@/components/ui/button";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getBenchmarksMessages } from "@/lib/i18n/messages/benchmarks";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { INFERYARD_REPO_URL } from "@/lib/site";

export function InferYardGuide({
  locale = DEFAULT_LOCALE,
  embedded = false,
}: {
  locale?: Locale;
  embedded?: boolean;
}) {
  const t = getBenchmarksMessages(locale).inferyardGuide;

  const stepsContent = (
    <>
      <ol className="grid gap-4 text-sm leading-relaxed text-pretty text-ink-2 md:grid-cols-3 md:gap-8">
        <li>
          <h3 className="mb-1 text-[15px] text-ink">
            <span aria-hidden className="me-2 font-mono text-xs text-seal">01</span>
            {t.step1Title}
          </h3>
          {t.step1BeforeCode}
          <code className="font-mono text-[13px] whitespace-nowrap text-ink">inferyard-studio</code>
          {t.step1AfterCode}
          <span className="whitespace-nowrap">{t.step1Mac}</span>
          {t.step1Sep}
          <span className="whitespace-nowrap">{t.step1Win}</span>
          {t.step1Sep}
          <span className="whitespace-nowrap">{t.step1Linux}</span>
          {t.step1End}
        </li>
        <li>
          <h3 className="mb-1 text-[15px] text-ink">
            <span aria-hidden className="me-2 font-mono text-xs text-seal">02</span>
            {t.step2Title}
          </h3>
          {t.step2BeforeNav}
          <span className="whitespace-nowrap">{t.step2Nav}</span>
          {t.step2Between}
          <span className="whitespace-nowrap text-ink">{t.step2Action}</span>
          {t.step2AfterAction}
        </li>
        <li>
          <h3 className="mb-1 text-[15px] text-ink">
            <span aria-hidden className="me-2 font-mono text-xs text-seal">03</span>
            {t.step3Title}
          </h3>
          {t.step3BeforeAction}
          <span className="whitespace-nowrap text-ink">{t.step3Action}</span>
          {t.step3AfterAction}
        </li>
      </ol>
      <p className="mt-4 text-[13px] leading-relaxed text-pretty text-ink-2">
        {t.footerBeforeLink}
        <Link
          href={asRoute(localizePath("/me", locale))}
          className="whitespace-nowrap text-seal hover:underline"
        >
          {t.footerLinkLabel}
        </Link>
        {t.footerAfterLink}
      </p>
    </>
  );

  if (embedded) {
    return (
      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4">
            <InferYardDownloadButton
              locale={locale}
              size="sm"
              variant="solid"
              className="h-9 gap-rel-tight tracking-normal normal-case"
            >
              <Download size={16} strokeWidth={1.5} aria-hidden />
              <span>
                {t.downloadPrefix}
                <span className="max-sm:sr-only">{t.downloadProductSr}</span>
                {t.downloadProduct}
              </span>
            </InferYardDownloadButton>
            <Link
              href={asRoute(localizePath("/tools/inferyard", locale))}
              className="inline-flex h-9 items-center gap-rel-atomic whitespace-nowrap text-[13px] text-seal no-underline underline-offset-4 hover:underline"
            >
              <span>{t.projectDetails}</span>
              <ArrowRight size={14} strokeWidth={1.5} aria-hidden />
            </Link>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href={INFERYARD_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-xs text-seal no-underline hover:underline"
            >
              {INFERYARD_REPO_URL.replace("https://", "")}
              <span className="sr-only">{t.opensInNewTabSr}</span>
            </a>
            <ButtonAnchor
              href={INFERYARD_REPO_URL}
              title={t.starTitle}
              locale={locale}
              variant="ghost"
              size="sm"
              className="h-8 shrink-0 gap-rel-atomic px-0 text-xs tracking-normal text-ink-2 normal-case hover:bg-transparent hover:underline"
            >
              <Star size={15} strokeWidth={1.5} aria-hidden />
              <span>
                <span className="max-sm:sr-only">{t.starPrefixSr}</span>
                {t.starLabel}
              </span>
            </ButtonAnchor>
          </div>
        </div>
        <InferYardPlatformLinks locale={locale} className="mt-3 font-mono text-xs leading-5 text-ink-3" />
        <BenchmarksAgentSkillBar locale={locale} />
        <details className="group mt-3 border-t border-rule pt-3">
          <summary className="flex min-h-8 w-fit cursor-pointer list-none items-center gap-rel-atomic text-[13px] text-seal underline-offset-4 hover:underline [&::-webkit-details-marker]:hidden">
            {t.howToSummary}
            <ChevronDown
              size={15}
              strokeWidth={1.5}
              aria-hidden
              className="transition-transform duration-150 group-open:rotate-180"
            />
          </summary>
          <div className="pt-4">{stepsContent}</div>
        </details>
      </div>
    );
  }

  return (
    <aside
      aria-labelledby="inferyard-guide"
      className="min-w-0 border-t border-rule pt-2 lg:border-t-0 lg:pt-0 lg:ps-8"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="tool-logo-trigger flex min-w-0 items-center gap-2 sm:gap-3">
          <ToolLogo slug="inferyard" name="InferYard" size="md" eager className="max-[375px]:size-8" />
          <div className="min-w-0">
            <h2 id="inferyard-guide" className="text-base leading-snug tracking-[-0.01em] text-ink sm:text-lg">
              {t.heading}
            </h2>
            <a
              href={INFERYARD_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="block font-mono text-xs break-all text-seal no-underline hover:underline max-[360px]:text-[11px] max-[340px]:text-[10px]"
            >
              {INFERYARD_REPO_URL.replace("https://", "")}
              <span className="sr-only">{t.opensInNewTabSr}</span>
            </a>
          </div>
        </div>
        <ButtonAnchor
          href={INFERYARD_REPO_URL}
          title={t.starTitle}
          locale={locale}
          variant="ghost"
          size="sm"
          className="h-11 shrink-0 gap-rel-atomic px-0 text-xs tracking-normal text-ink-2 normal-case hover:bg-transparent hover:underline lg:h-8"
        >
          <Star size={15} strokeWidth={1.5} aria-hidden />
          <span>
            <span className="max-sm:sr-only">{t.starPrefixSr}</span>
            {t.starLabel}
          </span>
        </ButtonAnchor>
      </div>
      <p className="mt-1 text-sm leading-5 text-pretty text-ink-2 sm:mt-2 sm:leading-relaxed">
        {t.descriptionMain}
        <span className="hidden sm:inline">{t.descriptionExtra}</span>
      </p>
      <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-1 sm:mt-3 sm:grid-cols-[auto_auto_minmax(0,1fr)] sm:gap-x-5 lg:grid-cols-[auto_minmax(0,1fr)] xl:grid-cols-[auto_auto_minmax(0,1fr)]">
        <InferYardDownloadButton
          locale={locale}
          size="sm"
          variant="solid"
          className="h-11 gap-rel-tight tracking-normal normal-case lg:h-9"
        >
          <Download size={16} strokeWidth={1.5} aria-hidden />
          <span>
            {t.downloadPrefix}
            <span className="max-sm:sr-only">{t.downloadProductSr}</span>
            {t.downloadProduct}
          </span>
        </InferYardDownloadButton>
        <Link
          href={asRoute(localizePath("/tools/inferyard", locale))}
          className="flex min-h-11 w-fit items-center gap-rel-atomic whitespace-nowrap text-[13px] text-seal no-underline underline-offset-4 hover:underline lg:min-h-9"
        >
          <span>{t.projectDetails}</span>
          <ArrowRight size={14} strokeWidth={1.5} aria-hidden />
        </Link>
        <details className="group col-span-2 sm:col-span-1 lg:col-span-2 xl:col-span-1">
          <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-rel-atomic text-[13px] text-seal underline-offset-4 hover:underline lg:min-h-9 [&::-webkit-details-marker]:hidden">
            {t.howToSummary}
            <ChevronDown
              size={15}
              strokeWidth={1.5}
              aria-hidden
              className="transition-transform duration-150 group-open:rotate-180"
            />
          </summary>
          <div className="flex justify-end pt-4">
            <div className="w-[100cqw] shrink-0 border-t border-rule pt-4">{stepsContent}</div>
          </div>
        </details>
      </div>
      <InferYardPlatformLinks locale={locale} className="mt-2 font-mono text-xs leading-5 text-ink-3" />
      <BenchmarksAgentSkillBar locale={locale} />
    </aside>
  );
}

"use client";

import Link from "next/link";
import { ArrowUpRight, CheckCircle2, ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";

import { FeedbackScreenshotPicker } from "@/components/site/feedback-screenshot-picker";
import { Button, ButtonAnchor, ButtonLink } from "@/components/ui/button";
import { FactGrid, type FactItemData } from "@/components/ui/fact-grid";
import { Field, Input, Textarea } from "@/components/ui/forms";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getCommunityFeedbackMessages } from "@/lib/i18n/messages/community-feedback";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { getSiteMeta } from "@/lib/site";
import { isSupabaseBrowserConfigured } from "@/lib/supabase-browser";
import { getBrowserSession, signInWithGitHub } from "@/modules/community/client-api";
import { submitFeedbackTicket } from "@/modules/community/feedback-client-api";
import {
  FEEDBACK_APP_VERSION_MAX_LEN,
  FEEDBACK_CATEGORIES,
  FEEDBACK_DESCRIPTION_MAX_LEN,
  FEEDBACK_ERROR_CODE_MAX_LEN,
  FEEDBACK_HARDWARE_LABEL_MAX_LEN,
  FEEDBACK_OS_PLATFORM_MAX_LEN,
  FEEDBACK_TICKET_SCHEMA_VERSION,
  FEEDBACK_TITLE_MAX_LEN,
  codePointLength,
  getFeedbackCategoryLabel,
  getFeedbackStatusLabel,
  sanitizeMultilineText,
  sanitizeSingleLineText,
  type FeedbackCategory,
  type FeedbackSubmitResult,
} from "@/modules/community/feedback-contracts";

export function FeedbackFormView({ locale: explicitLocale }: { locale?: Locale } = {}) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getCommunityFeedbackMessages(locale).form;
  const site = getSiteMeta(locale);

  const configured = isSupabaseBrowserConfigured();
  const [checkingAuth, setCheckingAuth] = useState(configured);
  const [signedIn, setSignedIn] = useState(false);

  const [category, setCategory] = useState<FeedbackCategory>("bug");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [appVersion, setAppVersion] = useState("");
  const [osPlatform, setOsPlatform] = useState("");
  const [hardwareLabel, setHardwareLabel] = useState("");
  const [showEnv, setShowEnv] = useState(false);
  const [screenshots, setScreenshots] = useState<File[]>([]);
  const [screenshotError, setScreenshotError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{
    result: FeedbackSubmitResult;
    title: string;
    category: FeedbackCategory;
  } | null>(null);

  useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    void getBrowserSession()
      .then((session) => {
        if (!cancelled) setSignedIn(Boolean(session));
      })
      .catch(() => {
        if (!cancelled) setSignedIn(false);
      })
      .finally(() => {
        if (!cancelled) setCheckingAuth(false);
      });
    return () => {
      cancelled = true;
    };
  }, [configured]);

  if (!configured) {
    return (
      <div className="border border-rule-strong p-6">
        <p className="text-sm text-ink-2">{t.notConfiguredDesc}</p>
        <div className="mt-5">
          <ButtonAnchor href={site.issuesUrl} variant="outline" size="md">
            {t.goToGitHubIssues}
            <ArrowUpRight size={15} strokeWidth={1.5} aria-hidden="true" />
          </ButtonAnchor>
        </div>
      </div>
    );
  }

  if (checkingAuth) {
    return (
      <div className="border border-rule p-6">
        <p className="font-mono text-xs tracking-[0.08em] text-ink-3 uppercase">{t.checkingAuth}</p>
      </div>
    );
  }

  if (!signedIn) {
    return (
      <div className="max-w-2xl border border-rule-strong p-6 sm:p-8">
        <h2 className="text-lg font-semibold text-ink">{t.signInHeading}</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink-2">{t.signInDesc}</p>
        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Button
            variant="solid"
            size="md"
            onClick={() => void signInWithGitHub(localizePath("/feedback", locale), locale)}
          >
            {t.signInButton}
          </Button>
          <ButtonAnchor href={site.issuesUrl} variant="outline" size="md">
            {t.goToGitHubIssues}
            <ArrowUpRight size={15} strokeWidth={1.5} aria-hidden="true" />
          </ButtonAnchor>
        </div>
      </div>
    );
  }

  if (receipt) {
    const targetPath = localizePath(`/me#feedback-${receipt.result.ticket_id}`, locale);
    const attachmentsCount = receipt.result.attachments_count ?? 0;
    const receiptItems: FactItemData[] = [
      {
        key: "id",
        label: t.receiptIdLabel,
        value: `#${receipt.result.ticket_id}`,
        mono: true,
      },
      {
        key: "category",
        label: t.receiptCategoryLabel,
        value: getFeedbackCategoryLabel(receipt.category, locale),
        mono: true,
      },
      {
        key: "status",
        label: t.receiptStatusLabel,
        value: getFeedbackStatusLabel(receipt.result.status, locale),
        mono: true,
        tone: "amber",
      },
      ...(attachmentsCount > 0
        ? [
            {
              key: "attachments",
              label: t.receiptAttachmentsLabel,
              value: t.receiptAttachmentsValue(attachmentsCount),
              mono: true,
            },
          ]
        : []),
    ];

    return (
      <div className="max-w-2xl border border-ink p-inset-surface">
        <div className="flex items-center gap-rel-tight font-mono text-xs tracking-[0.08em] text-seal uppercase">
          <CheckCircle2 size={16} strokeWidth={1.5} aria-hidden="true" />
          <span>{t.receiptBadge(receipt.result.ticket_id)}</span>
        </div>
        <h2 className="mt-rel-group text-lg font-semibold text-ink">{receipt.title}</h2>
        <FactGrid
          items={receiptItems}
          columns={attachmentsCount > 0 ? 2 : 3}
          surface="subtle"
          density="compact"
          className="mt-rel-cluster"
        />
        <p className="mt-rel-cluster text-sm text-ink-2">{t.receiptDesc}</p>
        <div className="mt-rel-block flex flex-wrap items-center gap-rel-group">
          <ButtonLink href={asRoute(targetPath)} variant="solid" size="md">
            {t.viewInMySpace}
          </ButtonLink>
          <Button
            variant="outline"
            size="md"
            onClick={() => {
              setReceipt(null);
              setTitle("");
              setDescription("");
              setErrorCode("");
              setScreenshots([]);
              setScreenshotError(null);
              setError(null);
            }}
          >
            {t.submitAnother}
          </Button>
        </div>
      </div>
    );
  }

  const trimmedTitle = sanitizeSingleLineText(title);
  const titleLen = codePointLength(title);
  const descriptionLen = codePointLength(description);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmedTitle) {
      setError(t.validation.titleRequired);
      return;
    }
    if (codePointLength(trimmedTitle) > FEEDBACK_TITLE_MAX_LEN) {
      setError(t.validation.titleTooLong(FEEDBACK_TITLE_MAX_LEN));
      return;
    }
    if (codePointLength(sanitizeMultilineText(description)) > FEEDBACK_DESCRIPTION_MAX_LEN) {
      setError(t.validation.descriptionTooLong(FEEDBACK_DESCRIPTION_MAX_LEN));
      return;
    }
    if (codePointLength(sanitizeSingleLineText(errorCode)) > FEEDBACK_ERROR_CODE_MAX_LEN) {
      setError(t.validation.errorCodeTooLong(FEEDBACK_ERROR_CODE_MAX_LEN));
      return;
    }
    if (codePointLength(sanitizeSingleLineText(appVersion)) > FEEDBACK_APP_VERSION_MAX_LEN) {
      setError(t.validation.appVersionTooLong(FEEDBACK_APP_VERSION_MAX_LEN));
      return;
    }
    if (codePointLength(sanitizeSingleLineText(osPlatform)) > FEEDBACK_OS_PLATFORM_MAX_LEN) {
      setError(t.validation.osPlatformTooLong(FEEDBACK_OS_PLATFORM_MAX_LEN));
      return;
    }
    if (codePointLength(sanitizeSingleLineText(hardwareLabel)) > FEEDBACK_HARDWARE_LABEL_MAX_LEN) {
      setError(t.validation.hardwareLabelTooLong(FEEDBACK_HARDWARE_LABEL_MAX_LEN));
      return;
    }
    setSubmitting(true);
    setError(null);
    setScreenshotError(null);
    try {
      const result = await submitFeedbackTicket(
        {
          schema_version: FEEDBACK_TICKET_SCHEMA_VERSION,
          source: "web",
          category,
          title: trimmedTitle,
          description,
          error_code: errorCode,
          app_version: appVersion,
          os_platform: osPlatform,
          hardware_label: hardwareLabel,
          hardware_class: "",
          diagnostics: null,
        },
        locale,
        { screenshots },
      );
      setReceipt({ result, title: trimmedTitle, category });
    } catch (err) {
      setError(err instanceof Error ? err.message : t.submitFailedFallback);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-rule pb-3">
        <p className="text-sm text-ink-2">{t.signedInNotice}</p>
        <Link
          href={asRoute(localizePath("/me#feedback", locale))}
          className="font-mono text-xs text-seal no-underline hover:underline"
        >
          {t.viewMyFeedback}
        </Link>
      </div>

      <form onSubmit={async (e) => { await handleSubmit(e); }} className="space-y-6" noValidate>
        <fieldset>
          <legend className="mb-rel-tight block text-sm leading-6 font-medium text-ink">
            {t.categoryLegend}
          </legend>
          <div className="flex flex-wrap gap-rel-tight">
            {FEEDBACK_CATEGORIES.map((item) => {
              const active = category === item;
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategory(item)}
                  className={`inline-flex h-8 cursor-pointer items-center px-inset-control-compact-x font-mono text-xs leading-none tracking-[0.06em] transition-colors duration-100 ${
                    active
                      ? "bg-ink text-paper"
                      : "bg-surface-subtle text-ink-2 hover:bg-surface-hover hover:text-ink"
                  }`}
                >
                  {getFeedbackCategoryLabel(item, locale)}
                </button>
              );
            })}
          </div>
        </fieldset>

        <Field
          htmlFor="feedback-title"
          label={
            <span className="flex items-baseline justify-between gap-rel-tight">
              <span>{t.titleLabel}</span>
              <span
                className={`font-mono text-xs tabular-nums ${
                  titleLen > FEEDBACK_TITLE_MAX_LEN ? "text-red" : "text-ink-3"
                }`}
              >
                {titleLen} / {FEEDBACK_TITLE_MAX_LEN}
              </span>
            </span>
          }
        >
          <Input
            id="feedback-title"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t.titlePlaceholder}
          />
        </Field>

        <Field
          htmlFor="feedback-description"
          label={
            <span className="flex items-baseline justify-between gap-rel-tight">
              <span>{t.descriptionLabel}</span>
              <span
                className={`font-mono text-xs tabular-nums ${
                  descriptionLen > FEEDBACK_DESCRIPTION_MAX_LEN ? "text-red" : "text-ink-3"
                }`}
              >
                {descriptionLen} / {FEEDBACK_DESCRIPTION_MAX_LEN}
              </span>
            </span>
          }
        >
          <Textarea
            id="feedback-description"
            rows={6}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t.descriptionPlaceholders[category]}
          />
        </Field>

        <FeedbackScreenshotPicker
          files={screenshots}
          onChange={setScreenshots}
          error={screenshotError}
          onError={setScreenshotError}
          disabled={submitting}
          locale={locale}
        />

        <div className="border-t border-rule pt-rel-cluster">
          <button
            type="button"
            aria-expanded={showEnv}
            onClick={() => setShowEnv((prev) => !prev)}
            className="inline-flex cursor-pointer items-center gap-rel-atomic font-mono text-xs tracking-[0.06em] text-ink-2 transition-colors hover:text-ink"
          >
            <ChevronDown
              size={14}
              strokeWidth={1.5}
              aria-hidden="true"
              className={`transition-transform duration-150 ${showEnv ? "rotate-180" : ""}`}
            />
            {t.envToggle}
          </button>

          {showEnv && (
            <div className="mt-rel-cluster grid gap-rel-cluster sm:grid-cols-2">
              <Field htmlFor="feedback-error-code" label={t.errorCodeLabel}>
                <Input
                  id="feedback-error-code"
                  controlSize="sm"
                  value={errorCode}
                  onChange={(e) => setErrorCode(e.target.value)}
                  placeholder={t.errorCodePlaceholder}
                  className="font-mono text-xs"
                />
              </Field>
              <Field htmlFor="feedback-app-version" label={t.appVersionLabel}>
                <Input
                  id="feedback-app-version"
                  controlSize="sm"
                  value={appVersion}
                  onChange={(e) => setAppVersion(e.target.value)}
                  placeholder={t.appVersionPlaceholder}
                  className="font-mono text-xs"
                />
              </Field>
              <Field htmlFor="feedback-os" label={t.osLabel}>
                <Input
                  id="feedback-os"
                  controlSize="sm"
                  value={osPlatform}
                  onChange={(e) => setOsPlatform(e.target.value)}
                  placeholder={t.osPlaceholder}
                />
              </Field>
              <Field htmlFor="feedback-hardware" label={t.hardwareLabel}>
                <Input
                  id="feedback-hardware"
                  controlSize="sm"
                  value={hardwareLabel}
                  onChange={(e) => setHardwareLabel(e.target.value)}
                  placeholder={t.hardwarePlaceholder}
                />
              </Field>
            </div>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="border-s-2 border-red bg-red-tint px-inset-nested py-inset-nested-sm text-sm text-red"
          >
            {error}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 border-t border-rule pt-5">
          <Button type="submit" variant="solid" size="md" disabled={submitting || !trimmedTitle}>
            {submitting ? t.submitting : t.submit}
          </Button>
          <ButtonAnchor href={site.issuesUrl} variant="ghost" size="md">
            {t.useGitHubIssuesInstead}
            <ArrowUpRight size={15} strokeWidth={1.5} aria-hidden="true" />
          </ButtonAnchor>
        </div>
      </form>
    </div>
  );
}

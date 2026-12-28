"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useEffect, useState } from "react";

import { FeedbackAttachmentGallery } from "@/components/site/feedback-attachment-gallery";
import { Button } from "@/components/ui/button";
import { InlineConfirmButton } from "@/components/ui/inline-confirm-button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SectionHeading } from "@/components/ui/section-heading";
import { Tag, TagList, type TagTone } from "@/components/ui/tag";
import { formatFullDate } from "@/lib/format";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getCommunityFeedbackMessages } from "@/lib/i18n/messages/community-feedback";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import {
  closeMyFeedbackTicket,
  deleteMyFeedbackTicket,
  fetchMyFeedbackAttachmentUrls,
} from "@/modules/community/feedback-client-api";
import {
  getFeedbackCategoryLabel,
  getFeedbackSourceLabel,
  getFeedbackStatusLabel,
  type FeedbackStatus,
  type MyFeedbackTicket,
} from "@/modules/community/feedback-contracts";

function formatLocalizedDate(iso: string, locale: Locale): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
  return formatFullDate(parsed, locale);
}

function statusTagTone(status: FeedbackStatus): { tone: TagTone; className?: string } {
  switch (status) {
    case "open":
      return { tone: "amber" };
    case "investigating":
      return { tone: "seal" };
    case "resolved":
      return { tone: "neutral", className: "text-ink" };
    case "closed":
      return { tone: "neutral" };
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

function parseHashTicketId(hash: string): number | null {
  const match = /^#feedback-(\d+)$/.exec(hash.trim());
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function FeedbackTicketRow({
  item,
  highlighted,
  locale,
  attachmentUrls,
  attachmentsLoading,
  attachmentsError,
  onRetryAttachments,
  onUpdated,
  onDeleted,
}: {
  item: MyFeedbackTicket;
  highlighted: boolean;
  locale: Locale;
  attachmentUrls: Record<string, string>;
  attachmentsLoading: boolean;
  attachmentsError: string | null;
  onRetryAttachments: () => void;
  onUpdated: (next: MyFeedbackTicket) => void;
  onDeleted: () => void;
}) {
  const t = getCommunityFeedbackMessages(locale).myFeedback;
  const [confirmClose, setConfirmClose] = useState(false);
  const [closing, setClosing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const tags = [
    getFeedbackCategoryLabel(item.category, locale),
    ...(item.error_code ? [item.error_code] : []),
  ];

  const metaParts = [
    formatLocalizedDate(item.created_at, locale),
    getFeedbackSourceLabel(item.source, locale),
    item.app_version,
    item.os_platform,
    item.hardware_label || item.hardware_class,
  ].filter(Boolean);

  const hasDiagnostics = item.diagnostics !== null && Object.keys(item.diagnostics).length > 0;
  const statusAppearance = statusTagTone(item.status);

  const handleClose = async () => {
    setClosing(true);
    setErrMsg(null);
    setNotice(null);
    try {
      await closeMyFeedbackTicket(item.id, locale);
      onUpdated({ ...item, status: "closed" });
      setConfirmClose(false);
      setNotice(t.closedNotice);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : t.closeFailedFallback);
    } finally {
      setClosing(false);
    }
  };

  const handleDelete = async () => {
    await deleteMyFeedbackTicket(item.id, locale);
    onDeleted();
  };

  return (
    <article
      id={`feedback-${item.id}`}
      className={`scroll-mt-24 border-t border-rule py-rel-block first:border-t-0 ${
        highlighted ? "border-s-2 border-seal ps-inset-nested" : ""
      }`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-rel-cluster gap-y-rel-atomic">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-rel-tight gap-y-rel-atomic">
            <span className="font-mono text-xs font-semibold text-ink-3 tabular-nums">
              #{item.id}
            </span>
            <h3 className="text-base leading-6 font-semibold text-ink">{item.title}</h3>
          </div>
          <TagList items={tags} max={2} tone="neutral" className="mt-rel-atomic" />
        </div>
        <Tag
          tone={statusAppearance.tone}
          className={`shrink-0 ${statusAppearance.className ?? ""}`}
        >
          {getFeedbackStatusLabel(item.status, locale)}
        </Tag>
      </div>

      {item.description && (
        <p className="mt-rel-group text-sm leading-relaxed whitespace-pre-wrap text-ink-2">
          {item.description}
        </p>
      )}

      {item.attachments.length > 0 && (
        <div className="mt-rel-cluster">
          <FeedbackAttachmentGallery
            attachments={item.attachments}
            urls={attachmentUrls}
            loading={attachmentsLoading}
            error={attachmentsError}
            locale={locale}
            onRetry={onRetryAttachments}
          />
        </div>
      )}

      {hasDiagnostics && (
        <details className="mt-rel-group">
          <summary className="cursor-pointer font-mono text-xs text-ink-3 transition-colors hover:text-ink">
            {t.viewDiagnostics}
          </summary>
          <ScrollArea
            axis="both"
            overscrollContain
            className="mt-rel-tight bg-surface-subtle"
            viewportClassName="max-h-72 p-inset-nested"
          >
            <pre className="w-max min-w-full font-mono text-xs leading-5 text-ink-2">
              {JSON.stringify(item.diagnostics, null, 2)}
            </pre>
          </ScrollArea>
        </details>
      )}

      {item.admin_reply && (
        <div className="mt-rel-cluster border-s-2 border-seal bg-surface-subtle px-inset-nested py-inset-nested">
          <div className="flex flex-wrap items-baseline justify-between gap-rel-tight font-mono text-xs">
            <span className="text-seal">{t.adminReplyTitle}</span>
            <span className="text-ink-3 tabular-nums">
              {item.admin_replied_by ? `@${item.admin_replied_by}` : t.maintainerFallback}
              {item.admin_replied_at ? ` · ${formatLocalizedDate(item.admin_replied_at, locale)}` : ""}
            </span>
          </div>
          <p className="mt-rel-tight text-sm leading-relaxed whitespace-pre-wrap text-ink">
            {item.admin_reply}
          </p>
        </div>
      )}

      {item.github_issue_url && (
        <div className="mt-rel-group">
          <a
            href={item.github_issue_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-rel-atomic font-mono text-xs leading-5 text-seal no-underline hover:underline"
          >
            <span>
              {t.githubIssuePrefix}
              {item.github_issue_repo && item.github_issue_number
                ? `${item.github_issue_repo}#${item.github_issue_number}`
                : item.github_issue_url}
            </span>
            <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" />
            <span className="sr-only">{t.opensInNewTabSr}</span>
          </a>
        </div>
      )}

      <div className="mt-rel-cluster flex flex-wrap items-start justify-between gap-rel-group">
        <p className="font-mono text-xs leading-5 text-ink-3 tabular-nums">
          {metaParts.join(" · ")}
        </p>

        <div className="flex flex-wrap items-start gap-rel-tight">
          {item.status !== "closed" && !confirmClose && (
            <Button variant="ghost" size="sm" onClick={() => setConfirmClose(true)}>
              {t.closeButton}
            </Button>
          )}
          {item.status !== "closed" && confirmClose && (
            <div className="flex flex-wrap items-center gap-rel-tight bg-surface-subtle px-inset-nested-sm py-inset-control-y">
              <span className="text-xs text-ink-2">{t.closeConfirmPrompt}</span>
              <Button variant="solid" size="sm" disabled={closing} onClick={async () => { await handleClose(); }}>
                {closing ? t.processing : t.confirmClose}
              </Button>
              <Button variant="ghost" size="sm" disabled={closing} onClick={() => setConfirmClose(false)}>
                {t.cancel}
              </Button>
            </div>
          )}

          <InlineConfirmButton
            label={t.deleteButton}
            confirmLabel={t.confirmDelete}
            warning={t.deleteWarning}
            onConfirm={handleDelete}
          />
        </div>
      </div>

      {notice && (
        <p role="status" className="mt-rel-tight font-mono text-xs text-seal">
          {notice}
        </p>
      )}
      {errMsg && (
        <p role="alert" className="mt-rel-tight font-mono text-xs text-red">
          {errMsg}
        </p>
      )}
    </article>
  );
}

export function MyFeedbackSection({
  tickets,
  loadError,
  onUpdated,
  onDeleted,
  locale: explicitLocale,
}: {
  tickets: MyFeedbackTicket[];
  loadError: string | null;
  onUpdated: (next: MyFeedbackTicket) => void;
  onDeleted: (id: number) => void;
  locale?: Locale;
}) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getCommunityFeedbackMessages(locale).myFeedback;
  const feedbackHref = localizePath("/feedback", locale);

  const [highlightedId, setHighlightedId] = useState<number | null>(null);
  const [attachmentReloadSeq, setAttachmentReloadSeq] = useState(0);
  const [attachmentState, setAttachmentState] = useState<{
    key: string;
    urls: Record<string, string>;
    error: string | null;
  }>({ key: "", urls: {}, error: null });

  const attachmentPathsKey = tickets
    .flatMap((ticket) => ticket.attachments.map((att) => att.path))
    .join("\n");
  const attachmentRequestKey = attachmentPathsKey
    ? `${attachmentPathsKey}\0${attachmentReloadSeq}`
    : "";

  useEffect(() => {
    if (!attachmentPathsKey) return;
    const paths = attachmentPathsKey.split("\n").filter(Boolean);
    if (paths.length === 0) return;

    let cancelled = false;
    void fetchMyFeedbackAttachmentUrls(paths, locale)
      .then((urls) => {
        if (!cancelled) {
          setAttachmentState({ key: attachmentRequestKey, urls, error: null });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setAttachmentState({
            key: attachmentRequestKey,
            urls: {},
            error:
              err instanceof Error
                ? err.message
                : getCommunityFeedbackMessages(locale).api.attachmentUrlsFailed,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [attachmentPathsKey, attachmentRequestKey, locale]);

  const attachmentsLoading =
    Boolean(attachmentRequestKey) && attachmentState.key !== attachmentRequestKey;
  const attachmentUrls =
    attachmentState.key === attachmentRequestKey ? attachmentState.urls : {};
  const attachmentsError =
    attachmentState.key === attachmentRequestKey ? attachmentState.error : null;

  useEffect(() => {
    const syncHash = () => {
      const targetId = parseHashTicketId(window.location.hash);
      setHighlightedId(targetId);
      if (targetId !== null) {
        const el = document.getElementById(`feedback-${targetId}`);
        if (el) {
          const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "center" });
        }
      }
    };
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, [tickets.length]);

  return (
    <section id="feedback" aria-labelledby="my-feedback-heading" className="scroll-mt-24">
      <SectionHeading
        title={
          <span id="my-feedback-heading" aria-live="polite">
            {t.heading(tickets.length)}
          </span>
        }
        actions={
          <Link
            href={asRoute(feedbackHref)}
            className="text-seal no-underline hover:underline"
          >
            {t.submitNew}
          </Link>
        }
      />

      {loadError ? (
        <div role="alert" className="mt-rel-cluster border-s-2 border-red bg-red-tint px-inset-nested py-inset-nested-sm text-sm text-red">
          {t.loadFailed(loadError)}
        </div>
      ) : tickets.length === 0 ? (
        <div className="border-b border-rule py-rel-split text-sm text-ink-2">
          {t.emptyBefore}
          <Link href={asRoute(feedbackHref)} className="text-seal underline underline-offset-4">
            {t.emptyLinkLabel}
          </Link>
          {t.emptyAfter}
        </div>
      ) : (
        <div className="border-b border-rule">
          {tickets.map((item) => (
            <FeedbackTicketRow
              key={item.id}
              item={item}
              highlighted={highlightedId === item.id}
              locale={locale}
              attachmentUrls={attachmentUrls}
              attachmentsLoading={attachmentsLoading}
              attachmentsError={attachmentsError}
              onRetryAttachments={() => setAttachmentReloadSeq((seq) => seq + 1)}
              onUpdated={onUpdated}
              onDeleted={() => onDeleted(item.id)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

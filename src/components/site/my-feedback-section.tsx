"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useEffect, useState } from "react";

import { FeedbackAttachmentGallery } from "@/components/site/feedback-attachment-gallery";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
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

function statusClass(status: FeedbackStatus): string {
  switch (status) {
    case "open":
      return "text-amber";
    case "investigating":
      return "text-seal";
    case "resolved":
      return "text-ink";
    case "closed":
      return "text-ink-3";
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
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const metaParts = [
    item.app_version && t.versionMeta(item.app_version),
    item.os_platform,
    item.hardware_label || item.hardware_class,
  ].filter(Boolean);

  const hasDiagnostics = item.diagnostics !== null && Object.keys(item.diagnostics).length > 0;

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
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteMyFeedbackTicket(item.id, locale);
      setConfirmDelete(false);
      onDeleted();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : t.deleteFallbackError);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <article
      id={`feedback-${item.id}`}
      className={`scroll-mt-24 border-t border-rule py-5 ${
        highlighted ? "border-l-2 border-l-seal pl-4" : ""
      }`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-semibold text-ink-3">#{item.id}</span>
          <h3 className="text-base font-semibold text-ink">{item.title}</h3>
          <span className="border border-rule px-inset-micro-x py-inset-micro-y font-mono text-xs text-ink-2">
            {getFeedbackCategoryLabel(item.category, locale)}
          </span>
          <span className="border border-rule px-inset-micro-x py-inset-micro-y font-mono text-xs text-ink-3">
            {getFeedbackSourceLabel(item.source, locale)}
          </span>
          {item.error_code && (
            <span className="border border-amber px-inset-micro-x py-inset-micro-y font-mono text-xs text-amber">
              {item.error_code}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 font-mono text-xs">
          <span className={statusClass(item.status)}>
            {getFeedbackStatusLabel(item.status, locale)}
          </span>
          <span className="text-ink-3">{formatLocalizedDate(item.created_at, locale)}</span>
        </div>
      </div>

      {metaParts.length > 0 && (
        <p className="mt-2 font-mono text-xs text-ink-3">{metaParts.join(" · ")}</p>
      )}

      {item.description && (
        <p className="mt-3 text-sm leading-relaxed whitespace-pre-wrap text-ink-2">
          {item.description}
        </p>
      )}

      {item.attachments.length > 0 && (
        <div className="mt-4">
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
        <details className="mt-3">
          <summary className="cursor-pointer font-mono text-xs text-ink-3 transition-colors hover:text-ink">
            {t.viewDiagnostics}
          </summary>
          <ScrollArea
            axis="both"
            overscrollContain
            className="mt-2 border border-rule"
            viewportClassName="max-h-72 p-4"
          >
            <pre className="w-max min-w-full font-mono text-xs leading-5 text-ink-2">
              {JSON.stringify(item.diagnostics, null, 2)}
            </pre>
          </ScrollArea>
        </details>
      )}

      {item.admin_reply && (
        <div className="mt-4 border border-rule border-l-2 border-l-seal p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 font-mono text-xs">
            <span className="text-seal">{t.adminReplyTitle}</span>
            <span className="text-ink-3">
              {item.admin_replied_by ? `@${item.admin_replied_by}` : t.maintainerFallback}
              {item.admin_replied_at ? ` · ${formatLocalizedDate(item.admin_replied_at, locale)}` : ""}
            </span>
          </div>
          <p className="mt-2 text-sm leading-relaxed whitespace-pre-wrap text-ink">
            {item.admin_reply}
          </p>
        </div>
      )}

      {item.github_issue_url && (
        <div className="mt-3">
          <a
            href={item.github_issue_url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-rel-atomic border border-seal px-inset-control-compact-x py-inset-control-compact-y font-mono text-xs text-seal no-underline transition-colors hover:bg-seal-tint"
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

      <div className="mt-4 flex flex-wrap items-start gap-2">
        {item.status !== "closed" && !confirmClose && (
          <Button variant="outline" size="sm" onClick={() => setConfirmClose(true)}>
            {t.closeButton}
          </Button>
        )}
        {item.status !== "closed" && confirmClose && (
          <div className="flex flex-wrap items-center gap-2 border border-rule-strong px-3 py-2">
            <span className="text-xs text-ink-2">{t.closeConfirmPrompt}</span>
            <Button variant="solid" size="sm" disabled={closing} onClick={() => void handleClose()}>
              {closing ? t.processing : t.confirmClose}
            </Button>
            <Button variant="outline" size="sm" disabled={closing} onClick={() => setConfirmClose(false)}>
              {t.cancel}
            </Button>
          </div>
        )}

        {!confirmDelete ? (
          <Button
            variant="danger"
            size="sm"
            onClick={() => {
              setDeleteError(null);
              setConfirmDelete(true);
            }}
          >
            {t.deleteButton}
          </Button>
        ) : (
          <div className="space-y-rel-group border border-red/40 bg-red-tint p-inset-nested-sm">
            <p className="text-xs leading-relaxed text-red">{t.deleteWarning}</p>
            {deleteError && (
              <p role="alert" className="border border-red/40 bg-paper px-inset-nested-sm py-inset-control-compact-y text-xs text-red">
                {t.deleteActionFailed(deleteError)}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="danger"
                size="sm"
                disabled={deleting}
                onClick={() => void handleDelete()}
              >
                {deleting ? t.deleting : t.confirmDelete}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={deleting}
                onClick={() => {
                  setDeleteError(null);
                  setConfirmDelete(false);
                }}
              >
                {t.cancel}
              </Button>
            </div>
          </div>
        )}
      </div>

      {notice && <p className="mt-2 font-mono text-xs text-seal">{notice}</p>}
      {errMsg && (
        <p role="alert" className="mt-2 font-mono text-xs text-red">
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
      <div className="flex items-baseline justify-between border-b border-rule-strong pb-3">
        <h2 id="my-feedback-heading" aria-live="polite" className="text-lg font-semibold text-ink">
          {t.heading(tickets.length)}
        </h2>
        <Link
          href={asRoute(feedbackHref)}
          className="font-mono text-xs text-seal no-underline hover:underline"
        >
          {t.submitNew}
        </Link>
      </div>

      {loadError ? (
        <div role="alert" className="mt-4 border border-red bg-red-tint p-4 text-sm text-red">
          {t.loadFailed(loadError)}
        </div>
      ) : tickets.length === 0 ? (
        <div className="border-b border-rule py-10 text-sm text-ink-2">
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

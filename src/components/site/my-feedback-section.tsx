"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { FeedbackAttachmentGallery } from "@/components/site/feedback-attachment-gallery";
import { Button } from "@/components/ui/button";
import { InlineConfirmButton } from "@/components/ui/inline-confirm-button";
import { ListErrorStrip, OfflineNotice } from "@/components/ui/list-state-feedback";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SectionHeading } from "@/components/ui/section-heading";
import { ShowMoreFooter } from "@/components/ui/show-more-footer";
import { Tag, TagList, type TagTone } from "@/components/ui/tag";
import { formatFullDate } from "@/lib/format";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { getCommunityMessages } from "@/lib/i18n/messages/community";
import { getCommunityFeedbackMessages } from "@/lib/i18n/messages/community-feedback";
import { localizePath } from "@/lib/i18n/routing";
import { prefersReducedMotion } from "@/lib/list-return-state";
import { asRoute } from "@/lib/routes";
import {
  closeMyFeedbackTicket,
  deleteMyFeedbackTicket,
  fetchMyFeedbackAttachmentUrls,
  fetchMyFeedbackTicketById,
  fetchMyFeedbackTicketsPaged,
} from "@/modules/community/feedback-client-api";
import {
  getFeedbackCategoryLabel,
  getFeedbackSourceLabel,
  getFeedbackStatusLabel,
  type FeedbackStatus,
  type MyFeedbackTicket,
} from "@/modules/community/feedback-contracts";

const FEEDBACK_PAGE_SIZE = 10;

function formatLocalizedDate(iso: string, locale: Locale): string {
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? iso.slice(0, 10) : formatFullDate(parsed, locale);
}

function statusTagTone(status: FeedbackStatus): { tone: TagTone; className?: string } {
  switch (status) {
    case "open": return { tone: "amber" };
    case "investigating": return { tone: "seal" };
    case "resolved": return { tone: "neutral", className: "text-ink" };
    case "closed": return { tone: "neutral" };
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

function collectPaths(tickets: readonly MyFeedbackTicket[]): string[] {
  return tickets.flatMap((ticket) => ticket.attachments.map((att) => att.path));
}

function removeFromSet(prev: ReadonlySet<string>, items: readonly string[]): Set<string> {
  const next = new Set(prev);
  for (const item of items) next.delete(item);
  return next;
}

function scrollTicketIntoView(id: number): boolean {
  const el = document.getElementById(`feedback-${id}`);
  if (!el) return false;
  el.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" });
  return true;
}

interface FeedbackRowAttachmentProps {
  attachmentUrls: Record<string, string>;
  attachmentsLoading: boolean;
  attachmentsError: string | null;
  onRetryAttachments: () => void;
}

interface FeedbackTicketRowProps extends FeedbackRowAttachmentProps {
  item: MyFeedbackTicket;
  highlighted: boolean;
  locale: Locale;
  articleRef: (node: HTMLElement | null) => void;
  onUpdated: (next: MyFeedbackTicket) => void;
  onDeleted: () => void;
}

function FeedbackTicketRow({
  item,
  highlighted,
  locale,
  articleRef,
  attachmentUrls,
  attachmentsLoading,
  attachmentsError,
  onRetryAttachments,
  onUpdated,
  onDeleted,
}: FeedbackTicketRowProps) {
  const t = getCommunityFeedbackMessages(locale).myFeedback;
  const [confirmClose, setConfirmClose] = useState(false);
  const [closing, setClosing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const tags = [getFeedbackCategoryLabel(item.category, locale), ...(item.error_code ? [item.error_code] : [])];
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
      ref={articleRef}
      tabIndex={-1}
      className={`scroll-mt-24 border-t border-rule py-rel-block outline-none first:border-t-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
        highlighted ? "border-s-2 border-seal ps-inset-nested" : ""
      }`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-rel-cluster gap-y-rel-atomic">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-rel-tight gap-y-rel-atomic">
            <span className="font-mono text-xs font-semibold text-ink-3 tabular-nums">#{item.id}</span>
            <h3 className="text-base leading-6 font-semibold text-ink">{item.title}</h3>
          </div>
          <TagList items={tags} max={2} tone="neutral" className="mt-rel-atomic" />
        </div>
        <Tag tone={statusAppearance.tone} className={`shrink-0 ${statusAppearance.className ?? ""}`}>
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
            attachments={item.attachments} urls={attachmentUrls} loading={attachmentsLoading}
            error={attachmentsError} locale={locale} onRetry={onRetryAttachments}
          />
        </div>
      )}

      {hasDiagnostics && (
        <details className="mt-rel-group">
          <summary className="cursor-pointer font-mono text-xs text-ink-3 transition-colors hover:text-ink">
            {t.viewDiagnostics}
          </summary>
          <ScrollArea axis="both" overscrollContain className="mt-rel-tight bg-surface-subtle" viewportClassName="max-h-72 p-inset-nested">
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
        <p className="font-mono text-xs leading-5 text-ink-3 tabular-nums">{metaParts.join(" · ")}</p>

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
            label={t.deleteButton} confirmLabel={t.confirmDelete}
            warning={t.deleteWarning} onConfirm={handleDelete}
          />
        </div>
      </div>

      {notice && <p role="status" className="mt-rel-tight font-mono text-xs text-seal">{notice}</p>}
      {errMsg && <p role="alert" className="mt-rel-tight font-mono text-xs text-red">{errMsg}</p>}
    </article>
  );
}

export function MyFeedbackSection({ locale: explicitLocale }: { locale?: Locale } = {}) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getCommunityFeedbackMessages(locale).myFeedback;
  const apiMessages = getCommunityFeedbackMessages(locale).api;
  const communityMe = getCommunityMessages(locale).me;
  const commonList = getCommonMessages(locale).listContinuation;
  const feedbackHref = localizePath("/feedback", locale);

  const [tickets, setTickets] = useState<MyFeedbackTicket[]>([]);
  const [total, setTotal] = useState(0);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [highlightedId, setHighlightedId] = useState<number | null>(null);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [signingPaths, setSigningPaths] = useState<ReadonlySet<string>>(() => new Set());
  const [failedPaths, setFailedPaths] = useState<ReadonlySet<string>>(() => new Set());
  const [attachmentErrMsg, setAttachmentErrMsg] = useState<string | null>(null);

  const signedUrlsRef = useRef<Record<string, string>>({});
  const requestedPathsRef = useRef<Set<string>>(new Set());
  const deepLinkAttemptedRef = useRef<Set<number>>(new Set());
  const contiguousIdsRef = useRef<Set<number>>(new Set());
  const articleNodesRef = useRef<Map<number, HTMLElement>>(new Map());
  const focusTicketIdRef = useRef<number | null>(null);
  const pendingScrollIdRef = useRef<number | null>(null);
  const seqRef = useRef(0);

  const signAttachmentPaths = useCallback(
    async (rawPaths: readonly string[], forceRetry = false) => {
      const pending = [...new Set(rawPaths.map((p) => p.trim()).filter(Boolean))].filter(
        (p) => !signedUrlsRef.current[p] && (forceRetry || !requestedPathsRef.current.has(p)),
      );
      if (pending.length === 0) return;
      for (const p of pending) requestedPathsRef.current.add(p);
      setSigningPaths((prev) => new Set([...prev, ...pending]));
      setFailedPaths((prev) => removeFromSet(prev, pending));
      try {
        const urls = await fetchMyFeedbackAttachmentUrls(pending, locale);
        signedUrlsRef.current = { ...signedUrlsRef.current, ...urls };
        setSignedUrls((prev) => ({ ...prev, ...urls }));
        const missing = pending.filter((p) => !Object.hasOwn(urls, p));
        for (const p of missing) requestedPathsRef.current.delete(p);
        if (missing.length > 0) {
          setFailedPaths((prev) => new Set([...prev, ...missing]));
          setAttachmentErrMsg(apiMessages.attachmentUrlsFailed);
        }
      } catch (err) {
        for (const p of pending) requestedPathsRef.current.delete(p);
        setFailedPaths((prev) => new Set([...prev, ...pending]));
        setAttachmentErrMsg(err instanceof Error ? err.message : apiMessages.attachmentUrlsFailed);
      } finally {
        setSigningPaths((prev) => removeFromSet(prev, pending));
      }
    },
    [locale, apiMessages.attachmentUrlsFailed],
  );

  const loadInitial = useCallback(async () => {
    const seq = ++seqRef.current;
    setInitialLoading(true);
    setLoadError(null);
    setLoadMoreError(null);
    setAnnouncement("");
    try {
      const res = await fetchMyFeedbackTicketsPaged({ offset: 0, pageSize: FEEDBACK_PAGE_SIZE, locale });
      if (seq !== seqRef.current) return;
      contiguousIdsRef.current = new Set(res.items.map((item) => item.id));
      setTickets(res.items);
      setTotal(res.total);
      setExhausted(res.items.length < FEEDBACK_PAGE_SIZE || res.items.length >= res.total);
      void signAttachmentPaths(collectPaths(res.items));
    } catch (err) {
      if (seq !== seqRef.current) return;
      setLoadError(err instanceof Error ? err.message : communityMe.loadFeedbackFailed);
    } finally {
      if (seq === seqRef.current) setInitialLoading(false);
    }
  }, [locale, signAttachmentPaths, communityMe.loadFeedbackFailed]);

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void loadInitial();
    });
    return () => {
      cancelled = true;
    };
  }, [loadInitial]);

  const handleLoadMore = useCallback(async () => {
    if (loadingMore) return;
    const seq = seqRef.current;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const res = await fetchMyFeedbackTicketsPaged({
        offset: contiguousIdsRef.current.size,
        pageSize: FEEDBACK_PAGE_SIZE,
        locale,
      });
      if (seq !== seqRef.current) return;
      for (const item of res.items) contiguousIdsRef.current.add(item.id);
      const seen = new Set(tickets.map((item) => item.id));
      const added = res.items.filter((item) => !seen.has(item.id));
      const merged = [...tickets, ...added];
      setTickets(merged);
      setTotal(res.total);
      setExhausted(res.items.length < FEEDBACK_PAGE_SIZE || merged.length >= res.total);
      if (added.length > 0) {
        const firstNew = added[0];
        if (firstNew) focusTicketIdRef.current = firstNew.id;
        setAnnouncement(commonList.loadedNMore(added.length));
        void signAttachmentPaths(collectPaths(added));
      }
    } catch (err) {
      if (seq !== seqRef.current) return;
      setLoadMoreError(err instanceof Error ? err.message : communityMe.feedbackLoadMoreFailed);
    } finally {
      if (seq === seqRef.current) setLoadingMore(false);
    }
  }, [loadingMore, tickets, locale, commonList, signAttachmentPaths, communityMe.feedbackLoadMoreFailed]);

  useEffect(() => {
    const targetFocus = focusTicketIdRef.current;
    if (targetFocus !== null) {
      const node = articleNodesRef.current.get(targetFocus);
      if (node) {
        node.focus();
        focusTicketIdRef.current = null;
      }
    }
    const targetScroll = pendingScrollIdRef.current;
    if (targetScroll !== null && scrollTicketIntoView(targetScroll)) {
      pendingScrollIdRef.current = null;
    }
  }, [tickets]);

  useEffect(() => {
    let cancelled = false;
    const syncHash = () => {
      if (cancelled) return;
      const targetId = parseHashTicketId(window.location.hash);
      setHighlightedId(targetId);
      if (targetId === null || scrollTicketIntoView(targetId)) return;
      if (initialLoading || deepLinkAttemptedRef.current.has(targetId)) return;
      deepLinkAttemptedRef.current.add(targetId);
      void fetchMyFeedbackTicketById(targetId, locale)
        .then((ticket) => {
          if (!ticket || cancelled) return;
          pendingScrollIdRef.current = ticket.id;
          setTickets((prev) => (prev.some((row) => row.id === ticket.id) ? prev : [ticket, ...prev]));
          void signAttachmentPaths(collectPaths([ticket]));
        })
        .catch(() => {
          deepLinkAttemptedRef.current.delete(targetId);
        });
    };
    void Promise.resolve().then(syncHash);
    window.addEventListener("hashchange", syncHash);
    return () => {
      cancelled = true;
      window.removeEventListener("hashchange", syncHash);
    };
  }, [initialLoading, locale, signAttachmentPaths, tickets.length]);

  const remaining = Math.max(0, total - tickets.length);
  const done = exhausted || remaining === 0;

  return (
    <section id="feedback" aria-labelledby="my-feedback-heading" className="scroll-mt-24">
      <SectionHeading
        title={<span id="my-feedback-heading" aria-live="polite">{t.heading(total)}</span>}
        actions={
          <Link href={asRoute(feedbackHref)} className="text-seal no-underline hover:underline">
            {t.submitNew}
          </Link>
        }
      />

      <OfflineNotice locale={locale} className="mt-rel-cluster" />

      {loadError ? (
        <ListErrorStrip message={t.loadFailed(loadError)} onRetry={() => { void loadInitial(); }} locale={locale} className="mt-rel-cluster" />
      ) : initialLoading ? (
        <p className="border-b border-rule py-rel-split font-mono text-xs text-ink-3">{commonList.loadingMore}</p>
      ) : tickets.length === 0 ? (
        <div className="border-b border-rule py-rel-split text-sm text-ink-2">
          {t.emptyBefore}
          <Link href={asRoute(feedbackHref)} className="text-seal underline underline-offset-4">{t.emptyLinkLabel}</Link>
          {t.emptyAfter}
        </div>
      ) : (
        <>
          <div className="border-b border-rule">
            {tickets.map((item) => {
              const paths = item.attachments.map((att) => att.path);
              return (
                <FeedbackTicketRow
                  key={item.id} item={item} highlighted={highlightedId === item.id} locale={locale}
                  articleRef={(node) => { if (node) articleNodesRef.current.set(item.id, node); else articleNodesRef.current.delete(item.id); }}
                  attachmentUrls={signedUrls}
                  attachmentsLoading={paths.some((p) => signingPaths.has(p))}
                  attachmentsError={paths.some((p) => failedPaths.has(p)) ? attachmentErrMsg : null}
                  onRetryAttachments={() => { void signAttachmentPaths(paths, true); }}
                  onUpdated={(next) => setTickets((prev) => prev.map((row) => (row.id === next.id ? next : row)))}
                  onDeleted={() => { contiguousIdsRef.current.delete(item.id); setTickets((prev) => prev.filter((row) => row.id !== item.id)); setTotal((prev) => Math.max(0, prev - 1)); }}
                />
              );
            })}
          </div>
          <ShowMoreFooter
            shownCount={tickets.length} totalCount={total} nextBatchCount={Math.min(FEEDBACK_PAGE_SIZE, remaining)}
            done={done} loading={loadingMore} error={loadMoreError}
            onLoadMore={() => { void handleLoadMore(); }} onRetry={() => { void handleLoadMore(); }}
            announcement={announcement} locale={locale}
          />
        </>
      )}
    </section>
  );
}

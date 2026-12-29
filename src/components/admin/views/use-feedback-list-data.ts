"use client";

import { useEffect, useRef, useState } from "react";

import { AdminApiError } from "@/modules/admin/client-api";
import {
  fetchAdminFeedback,
  fetchAdminFeedbackById,
} from "@/modules/admin/feedback-client-api";
import type {
  AdminFeedbackTicket,
  FeedbackStatusCounts,
} from "@/modules/community/feedback-contracts";

import { errorMessageOf } from "./admin-view-helpers";
import type { FeedbackUrlState } from "./feedback-url-helpers";

interface DirectTicketLookup {
  id: number;
  ticket: AdminFeedbackTicket | null;
  missing: boolean;
}

interface UseFeedbackListDataParams {
  urlState: FeedbackUrlState;
  reloadTick: number;
  onSyncClampedPage: (clampedPage: number) => void;
  onDirectError: (message: string) => void;
}

export function useFeedbackListData({
  urlState,
  reloadTick,
  onSyncClampedPage,
  onDirectError,
}: UseFeedbackListDataParams) {
  const { status, source, category, q, page, pageSize, id: urlTicketId } = urlState;

  const [counts, setCounts] = useState<FeedbackStatusCounts>({
    open: 0,
    investigating: 0,
    resolved: 0,
    closed: 0,
  });
  const [items, setItems] = useState<AdminFeedbackTicket[]>([]);
  const [total, setTotal] = useState(0);
  const [resolvedPage, setResolvedPage] = useState(page);
  const [githubIssuesConfigured, setGithubIssuesConfigured] = useState(false);

  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [fetchedKey, setFetchedKey] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<{ key: string; message: string } | null>(null);
  const [directLookup, setDirectLookup] = useState<DirectTicketLookup | null>(null);

  const requestSeqRef = useRef(0);
  const directSeqRef = useRef(0);
  const syncPageRef = useRef(onSyncClampedPage);
  const directErrorRef = useRef(onDirectError);

  useEffect(() => {
    syncPageRef.current = onSyncClampedPage;
    directErrorRef.current = onDirectError;
  });

  const queryKey = JSON.stringify({
    status,
    source,
    category,
    q,
    page,
    pageSize,
    reloadTick,
  });
  const isPending = fetchedKey !== queryKey;
  const initialLoading = !hasLoadedOnce && isPending;
  const refreshing = hasLoadedOnce && isPending;
  const activeLoadError = loadError && loadError.key === queryKey ? loadError.message : null;

  useEffect(() => {
    const seq = ++requestSeqRef.current;
    void fetchAdminFeedback({
      status,
      source,
      category,
      q,
      page,
      pageSize,
    })
      .then((res) => {
        if (requestSeqRef.current !== seq) return;
        setCounts(res.counts);
        setItems(res.items);
        setTotal(res.total);
        setResolvedPage(res.page);
        setGithubIssuesConfigured(res.githubIssuesConfigured);
        setHasLoadedOnce(true);
        setLoadError(null);
        setFetchedKey(queryKey);
        if (res.page !== page) {
          syncPageRef.current(res.page);
        }
      })
      .catch((err) => {
        if (requestSeqRef.current !== seq) return;
        setLoadError({ key: queryKey, message: errorMessageOf(err, "加载用户反馈失败") });
        setFetchedKey(queryKey);
      });
  }, [status, source, category, q, page, pageSize, reloadTick, queryKey]);

  const urlTicketInList =
    urlTicketId !== null ? items.find((row) => row.id === urlTicketId) : undefined;

  useEffect(() => {
    if (urlTicketId === null || urlTicketInList !== undefined || initialLoading) return;
    const seq = ++directSeqRef.current;
    void fetchAdminFeedbackById(urlTicketId)
      .then((res) => {
        if (directSeqRef.current !== seq) return;
        setDirectLookup({ id: urlTicketId, ticket: res.ticket, missing: false });
      })
      .catch((err) => {
        if (directSeqRef.current !== seq) return;
        if (err instanceof AdminApiError && err.status === 404) {
          setDirectLookup({ id: urlTicketId, ticket: null, missing: true });
          return;
        }
        directErrorRef.current(errorMessageOf(err, "加载反馈详情失败"));
      });
  }, [urlTicketId, urlTicketInList, initialLoading, reloadTick]);

  const directTicket =
    urlTicketId !== null && directLookup && directLookup.id === urlTicketId
      ? directLookup.ticket
      : null;

  const urlTargetMissing = Boolean(
    urlTicketId !== null &&
      urlTicketInList === undefined &&
      directLookup &&
      directLookup.id === urlTicketId &&
      directLookup.missing,
  );

  const selectedItem: AdminFeedbackTicket | null =
    urlTicketId !== null
      ? urlTicketInList !== undefined
        ? urlTicketInList
        : directTicket
      : items.length > 0
        ? items[0]
        : null;

  const applyTicketUpdate = (nextTicket: AdminFeedbackTicket) => {
    setItems((prev) => prev.map((row) => (row.id === nextTicket.id ? nextTicket : row)));
    setDirectLookup((prev) =>
      prev && prev.id === nextTicket.id
        ? { id: nextTicket.id, ticket: nextTicket, missing: false }
        : prev,
    );
  };

  return {
    counts,
    items,
    total,
    resolvedPage,
    githubIssuesConfigured,
    initialLoading,
    refreshing,
    activeLoadError,
    directTicket,
    urlTargetMissing,
    selectedItem,
    applyTicketUpdate,
  };
}

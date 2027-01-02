"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { CliInstallSnippet } from "@/components/site/cli-install-snippet";
import { MyFeedbackSection } from "@/components/site/my-feedback-section";
import { SubmissionCard } from "@/components/site/my-submission-card";
import { useCatalogArtifactMeta } from "@/components/site/use-catalog-meta";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/forms";
import { ListErrorStrip, OfflineNotice } from "@/components/ui/list-state-feedback";
import { SectionHeading } from "@/components/ui/section-heading";
import { ShowMoreFooter } from "@/components/ui/show-more-footer";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { getCommunityMessages } from "@/lib/i18n/messages/community";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { isSupabaseBrowserConfigured } from "@/lib/supabase-config";
import { checkAmIAdmin } from "@/modules/admin/client-api";
import {
  ensureAndFetchMyProfile,
  getBrowserSession,
  signInWithGitHub,
  signOutAccount,
  updateMyProfile,
} from "@/modules/community/client-api";
import { fetchMySubmissionsPaged } from "@/modules/community/client-paging-api";
import type { MyBenchmarkSubmission, UserProfileRecord } from "@/modules/community/contracts";
import { resolveMeSignInNextPath } from "@/modules/community/feedback-contracts";
import type { CatalogArtifactMeta } from "@/modules/community/official-catalog";

const SUBMISSIONS_PAGE_SIZE = 10;

function mergeUniqueSubmissions(
  existing: readonly MyBenchmarkSubmission[],
  incoming: readonly MyBenchmarkSubmission[],
): { merged: MyBenchmarkSubmission[]; added: MyBenchmarkSubmission[] } {
  const seen = new Set(existing.map((row) => row.id));
  const added = incoming.filter((row) => !seen.has(row.id));
  return { merged: [...existing, ...added], added };
}

interface MeWorkspaceProps {
  artifactMeta?: Record<string, CatalogArtifactMeta>;
  officialCatalogSha256?: string | null;
  locale?: Locale;
}

export function MeWorkspace({
  artifactMeta = {},
  officialCatalogSha256 = null,
  locale: explicitLocale,
}: MeWorkspaceProps = {}) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getCommunityMessages(locale).me;
  const commonList = getCommonMessages(locale).listContinuation;
  const effectiveMeta = useCatalogArtifactMeta(artifactMeta, officialCatalogSha256);

  const configured = isSupabaseBrowserConfigured();
  const [authLoading, setAuthLoading] = useState(configured);
  const [signedIn, setSignedIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [profile, setProfile] = useState<UserProfileRecord | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);

  const [submissions, setSubmissions] = useState<MyBenchmarkSubmission[]>([]);
  const [submissionsTotal, setSubmissionsTotal] = useState(0);
  const [submissionsPage, setSubmissionsPage] = useState(0);
  const [submissionsLoading, setSubmissionsLoading] = useState(false);
  const [submissionsLoadingMore, setSubmissionsLoadingMore] = useState(false);
  const [submissionsExhausted, setSubmissionsExhausted] = useState(false);
  const [submissionsError, setSubmissionsError] = useState<string | null>(null);
  const [submissionsMoreError, setSubmissionsMoreError] = useState<string | null>(null);
  const [submissionsAnnouncement, setSubmissionsAnnouncement] = useState("");
  const [focusSubmissionId, setFocusSubmissionId] = useState<number | null>(null);

  const submissionNodesRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const profileSeqRef = useRef(0);
  const submissionsSeqRef = useRef(0);

  const loadProfileSection = useCallback(async () => {
    const seq = ++profileSeqRef.current;
    setProfileError(null);
    const [profileRes, adminRes] = await Promise.allSettled([
      ensureAndFetchMyProfile(locale),
      checkAmIAdmin(),
    ]);
    if (seq !== profileSeqRef.current) return;
    if (profileRes.status === "fulfilled") {
      setProfile(profileRes.value);
      setDisplayName(profileRes.value?.display_name ?? "");
      setBio(profileRes.value?.bio ?? "");
    } else {
      setProfileError(
        profileRes.reason instanceof Error ? profileRes.reason.message : t.loadAccountFailed,
      );
    }
    setIsAdmin(adminRes.status === "fulfilled" ? adminRes.value : false);
  }, [locale, t.loadAccountFailed]);

  const loadSubmissionsInitial = useCallback(async () => {
    const seq = ++submissionsSeqRef.current;
    setSubmissionsLoading(true);
    setSubmissionsError(null);
    setSubmissionsMoreError(null);
    setSubmissionsAnnouncement("");
    try {
      const res = await fetchMySubmissionsPaged({
        page: 1,
        pageSize: SUBMISSIONS_PAGE_SIZE,
        locale,
      });
      if (seq !== submissionsSeqRef.current) return;
      setSubmissions(res.items);
      setSubmissionsTotal(res.total);
      setSubmissionsPage(res.page);
      setSubmissionsExhausted(
        res.items.length < SUBMISSIONS_PAGE_SIZE || res.items.length >= res.total,
      );
    } catch (err) {
      if (seq !== submissionsSeqRef.current) return;
      setSubmissionsError(err instanceof Error ? err.message : t.loadSubmissionsFailed);
    } finally {
      if (seq === submissionsSeqRef.current) setSubmissionsLoading(false);
    }
  }, [locale, t.loadSubmissionsFailed]);

  const bootstrapSession = useCallback(async () => {
    setAuthError(null);
    try {
      const session = await getBrowserSession();
      if (!session) {
        profileSeqRef.current += 1;
        submissionsSeqRef.current += 1;
        setSignedIn(false);
        setProfile(null);
        setIsAdmin(false);
        setSubmissions([]);
        setSubmissionsTotal(0);
        setSubmissionsPage(0);
        return;
      }
      setSignedIn(true);
      void loadProfileSection();
      void loadSubmissionsInitial();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : t.loadAccountFailed);
    } finally {
      setAuthLoading(false);
    }
  }, [loadProfileSection, loadSubmissionsInitial, t.loadAccountFailed]);

  useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void bootstrapSession();
    });
    return () => {
      cancelled = true;
    };
  }, [configured, bootstrapSession]);

  useEffect(() => {
    if (focusSubmissionId === null) return;
    const node = submissionNodesRef.current.get(focusSubmissionId);
    if (node) {
      node.focus();
      setFocusSubmissionId(null);
    }
  }, [focusSubmissionId, submissions]);

  const handleLoadMoreSubmissions = useCallback(async () => {
    if (submissionsLoadingMore) return;
    const seq = submissionsSeqRef.current;
    const nextPage = submissionsPage + 1;
    setSubmissionsLoadingMore(true);
    setSubmissionsMoreError(null);
    try {
      const res = await fetchMySubmissionsPaged({
        page: nextPage,
        pageSize: SUBMISSIONS_PAGE_SIZE,
        locale,
      });
      if (seq !== submissionsSeqRef.current) return;
      const { merged, added } = mergeUniqueSubmissions(submissions, res.items);
      setSubmissions(merged);
      setSubmissionsTotal(res.total);
      setSubmissionsPage(res.page);
      setSubmissionsExhausted(
        added.length === 0 || res.items.length < SUBMISSIONS_PAGE_SIZE || merged.length >= res.total,
      );
      if (added.length > 0) {
        const firstNew = added[0];
        if (firstNew) setFocusSubmissionId(firstNew.id);
        setSubmissionsAnnouncement(commonList.loadedNMore(added.length));
      }
    } catch (err) {
      if (seq !== submissionsSeqRef.current) return;
      setSubmissionsMoreError(err instanceof Error ? err.message : t.submissionsLoadMoreFailed);
    } finally {
      if (seq === submissionsSeqRef.current) setSubmissionsLoadingMore(false);
    }
  }, [
    submissionsLoadingMore,
    submissionsPage,
    submissions,
    locale,
    commonList,
    t.submissionsLoadMoreFailed,
  ]);

  if (!configured) {
    return (
      <div className="border-y border-rule py-rel-block">
        <p className="font-mono text-xs tracking-[0.08em] text-ink-3 uppercase">
          {t.notConfiguredBadge}
        </p>
        <p className="mt-rel-tight text-sm text-ink-2">{t.notConfiguredDesc}</p>
      </div>
    );
  }

  if (authLoading) {
    return (
      <div className="border-y border-rule py-rel-block">
        <p className="font-mono text-xs tracking-[0.08em] text-ink-3 uppercase">{t.loadingBadge}</p>
        <p className="mt-rel-tight text-sm text-ink-2">{t.loadingDesc}</p>
      </div>
    );
  }

  if (authError && !signedIn) {
    return (
      <ListErrorStrip
        message={authError}
        onRetry={() => {
          setAuthLoading(true);
          void bootstrapSession();
        }}
        locale={locale}
      />
    );
  }

  if (!signedIn) {
    return (
      <div className="border border-rule-strong p-inset-surface">
        <p className="font-mono text-xs tracking-[0.08em] text-seal uppercase">{t.oauthBadge}</p>
        <h2 className="mt-rel-tight text-xl font-semibold text-ink">{t.signInHeading}</h2>
        <p className="mt-rel-tight max-w-xl text-sm text-ink-2">{t.signInDesc}</p>
        <div className="mt-rel-block">
          <Button
            variant="solid"
            size="md"
            onClick={() =>
              void signInWithGitHub(
                resolveMeSignInNextPath(typeof window !== "undefined" ? window.location.hash : "", locale),
                locale,
              )
            }
          >
            {t.signInButton}
          </Button>
        </div>
      </div>
    );
  }

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMsg(null);
    try {
      const updated = await updateMyProfile({ display_name: displayName, bio }, locale);
      setProfile(updated);
      setProfileMsg(t.profileSaved);
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : t.profileSaveFailed);
    } finally {
      setSavingProfile(false);
    }
  };

  const remainingSubmissions = Math.max(0, submissionsTotal - submissions.length);
  const submissionsDone = submissionsExhausted || remainingSubmissions === 0;

  return (
    <div className="space-y-rel-split">
      <OfflineNotice locale={locale} />

      {profileError && (
        <ListErrorStrip
          message={profileError}
          onRetry={() => {
            void loadProfileSection();
          }}
          locale={locale}
        />
      )}

      {profile && (
        <section className="border-b border-rule pb-rel-section">
          <div className="flex flex-wrap items-center justify-between gap-rel-cluster border-b border-rule pb-rel-cluster">
            <div className="flex items-center gap-rel-group">
              {profile.avatar_url && (
                <img
                  src={profile.avatar_url}
                  alt={profile.github_login}
                  width={44}
                  height={44}
                  className="h-11 w-11 border border-rule object-cover"
                />
              )}
              <div>
                <p className="text-base font-semibold text-ink">
                  {profile.display_name || profile.github_login}
                </p>
                <p className="font-mono text-xs text-ink-3">@{profile.github_login}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-rel-tight">
              <ButtonLink
                href={asRoute(
                  localizePath(`/u?login=${encodeURIComponent(profile.github_login)}`, locale),
                )}
                variant="outline"
                size="sm"
                className="no-underline"
              >
                {t.viewPublicProfile}
              </ButtonLink>
              {isAdmin && (
                <ButtonLink
                  href="/admin"
                  variant="ghost"
                  size="sm"
                  className="text-seal no-underline"
                >
                  {t.adminConsole}
                </ButtonLink>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void signOutAccount().then(() => bootstrapSession())}
                className="text-ink-2 hover:bg-surface-hover hover:text-ink"
              >
                {t.signOut}
              </Button>
            </div>
          </div>

          <form
            onSubmit={async (e) => {
              await handleSaveProfile(e);
            }}
            className="mt-rel-block grid gap-rel-cluster sm:grid-cols-2"
          >
            <Field htmlFor="me-display-name" label={t.displayNameLabel}>
              <Input
                id="me-display-name"
                type="text"
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </Field>
            <Field htmlFor="me-bio" label={t.bioLabel}>
              <Input
                id="me-bio"
                type="text"
                maxLength={280}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder={t.bioPlaceholder}
              />
            </Field>
            <div className="flex flex-wrap items-center gap-rel-group sm:col-span-2">
              <Button type="submit" variant="solid" size="md" disabled={savingProfile}>
                {savingProfile ? t.saving : t.saveProfile}
              </Button>
              {profileMsg && (
                <span role="status" className="font-mono text-xs text-seal">
                  {profileMsg}
                </span>
              )}
            </div>
          </form>
        </section>
      )}

      <section>
        <SectionHeading
          title={<span aria-live="polite">{t.submissionsHeading(submissionsTotal)}</span>}
          actions={
            <Link
              href={asRoute(localizePath("/benchmarks", locale))}
              className="text-seal no-underline hover:underline"
            >
              {t.browseBenchmarks}
            </Link>
          }
        />

        {submissionsError ? (
          <ListErrorStrip
            message={submissionsError}
            onRetry={() => {
              void loadSubmissionsInitial();
            }}
            locale={locale}
            className="mt-rel-cluster"
          />
        ) : submissionsLoading ? (
          <p className="border-b border-rule py-rel-split font-mono text-xs text-ink-3">
            {t.loadingDesc}
          </p>
        ) : submissions.length === 0 ? (
          <div className="space-y-rel-cluster border-b border-rule py-rel-split text-sm text-ink-2">
            <p>{t.noSubmissions}</p>
            <CliInstallSnippet locale={locale} />
          </div>
        ) : (
          <>
            <div className="border-b border-rule">
              {submissions.map((item) => (
                <div
                  key={item.id}
                  tabIndex={-1}
                  ref={(el) => {
                    if (el) submissionNodesRef.current.set(item.id, el);
                    else submissionNodesRef.current.delete(item.id);
                  }}
                  className="border-t border-rule outline-none first:border-t-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                >
                  <SubmissionCard
                    item={item}
                    meta={effectiveMeta[item.artifact_id]}
                    locale={locale}
                    onUpdated={(next) =>
                      setSubmissions((prev) => prev.map((row) => (row.id === next.id ? next : row)))
                    }
                    onDeleted={() => {
                      setSubmissions((prev) => prev.filter((row) => row.id !== item.id));
                      setSubmissionsTotal((prev) => Math.max(0, prev - 1));
                    }}
                  />
                </div>
              ))}
            </div>

            <ShowMoreFooter
              shownCount={submissions.length}
              totalCount={submissionsTotal}
              nextBatchCount={Math.min(SUBMISSIONS_PAGE_SIZE, remainingSubmissions)}
              done={submissionsDone}
              loading={submissionsLoadingMore}
              error={submissionsMoreError}
              onLoadMore={() => {
                void handleLoadMoreSubmissions();
              }}
              onRetry={() => {
                void handleLoadMoreSubmissions();
              }}
              announcement={submissionsAnnouncement}
              locale={locale}
            />
          </>
        )}
      </section>

      <MyFeedbackSection locale={locale} />
    </div>
  );
}

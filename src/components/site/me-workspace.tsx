"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { MyFeedbackSection } from "@/components/site/my-feedback-section";
import { SubmissionCard } from "@/components/site/my-submission-card";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getCommunityMessages } from "@/lib/i18n/messages/community";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { isSupabaseBrowserConfigured } from "@/lib/supabase-browser";
import { checkAmIAdmin } from "@/modules/admin/client-api";
import {
  ensureAndFetchMyProfile,
  fetchMySubmissions,
  getBrowserSession,
  signInWithGitHub,
  signOutAccount,
  updateMyProfile,
} from "@/modules/community/client-api";
import type { MyBenchmarkSubmission, UserProfileRecord } from "@/modules/community/contracts";
import { fetchMyFeedbackTickets } from "@/modules/community/feedback-client-api";
import {
  resolveMeSignInNextPath,
  type MyFeedbackTicket,
} from "@/modules/community/feedback-contracts";

export function MeWorkspace({ locale: explicitLocale }: { locale?: Locale } = {}) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getCommunityMessages(locale).me;

  const configured = isSupabaseBrowserConfigured();
  const [loading, setLoading] = useState(configured);
  const [signedIn, setSignedIn] = useState(false);
  const [profile, setProfile] = useState<UserProfileRecord | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [submissions, setSubmissions] = useState<MyBenchmarkSubmission[]>([]);
  const [feedbackTickets, setFeedbackTickets] = useState<MyFeedbackTicket[]>([]);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadFeedbackSafe = useCallback(async (): Promise<{
    tickets: MyFeedbackTicket[];
    err: string | null;
  }> => {
    try {
      const tickets = await fetchMyFeedbackTickets(locale);
      return { tickets, err: null };
    } catch (err) {
      return { tickets: [], err: err instanceof Error ? err.message : t.loadFeedbackFailed };
    }
  }, [locale, t.loadFeedbackFailed]);

  const loadAll = useCallback(async () => {
    setError(null);
    setFeedbackError(null);
    try {
      const session = await getBrowserSession();
      if (!session) {
        setSignedIn(false);
        setProfile(null);
        setIsAdmin(false);
        setSubmissions([]);
        setFeedbackTickets([]);
        return;
      }
      setSignedIn(true);
      const [prof, subs, adminFlag, fb] = await Promise.all([
        ensureAndFetchMyProfile(locale),
        fetchMySubmissions(locale),
        checkAmIAdmin(),
        loadFeedbackSafe(),
      ]);
      setProfile(prof);
      setIsAdmin(adminFlag);
      setDisplayName(prof?.display_name ?? "");
      setBio(prof?.bio ?? "");
      setSubmissions(subs);
      setFeedbackTickets(fb.tickets);
      setFeedbackError(fb.err);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.loadAccountFailed);
    } finally {
      setLoading(false);
    }
  }, [loadFeedbackSafe, locale, t.loadAccountFailed]);

  useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    void getBrowserSession()
      .then(async (session) => {
        if (cancelled) return;
        if (!session) {
          setSignedIn(false);
          setProfile(null);
          setIsAdmin(false);
          setSubmissions([]);
          setFeedbackTickets([]);
          return;
        }
        setSignedIn(true);
        const [prof, subs, adminFlag, fb] = await Promise.all([
          ensureAndFetchMyProfile(locale),
          fetchMySubmissions(locale),
          checkAmIAdmin(),
          loadFeedbackSafe(),
        ]);
        if (cancelled) return;
        setProfile(prof);
        setIsAdmin(adminFlag);
        setDisplayName(prof?.display_name ?? "");
        setBio(prof?.bio ?? "");
        setSubmissions(subs);
        setFeedbackTickets(fb.tickets);
        setFeedbackError(fb.err);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : t.loadAccountFailed);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [configured, loadFeedbackSafe, locale, t.loadAccountFailed]);

  if (!configured) {
    return (
      <div className="border border-rule p-6">
        <p className="font-mono text-xs tracking-[0.08em] text-ink-3 uppercase">
          {t.notConfiguredBadge}
        </p>
        <p className="mt-2 text-sm text-ink-2">{t.notConfiguredDesc}</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="border border-rule p-6">
        <p className="font-mono text-xs tracking-[0.08em] text-ink-3 uppercase">{t.loadingBadge}</p>
        <p className="mt-2 text-sm text-ink-2">{t.loadingDesc}</p>
      </div>
    );
  }

  if (!signedIn) {
    return (
      <div className="border border-rule p-8">
        <p className="font-mono text-xs tracking-[0.08em] text-seal uppercase">{t.oauthBadge}</p>
        <h2 className="mt-2 text-xl font-semibold text-ink">{t.signInHeading}</h2>
        <p className="mt-2 max-w-xl text-sm text-ink-2">{t.signInDesc}</p>
        <button
          type="button"
          onClick={() =>
            void signInWithGitHub(
              resolveMeSignInNextPath(typeof window !== "undefined" ? window.location.hash : "", locale),
              locale,
            )
          }
          className="mt-6 inline-flex h-10 cursor-pointer items-center border border-ink bg-ink px-5 text-sm text-paper transition-colors hover:bg-transparent hover:text-ink"
        >
          {t.signInButton}
        </button>
      </div>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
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

  return (
    <div className="space-y-10">
      {error && (
        <div className="border border-red bg-red-tint p-4 text-sm text-red">{error}</div>
      )}

      {profile && (
        <section className="border border-rule p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-rule pb-4">
            <div className="flex items-center gap-3">
              {profile.avatar_url && (
                /* eslint-disable-next-line @next/next/no-img-element */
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

            <div className="flex flex-wrap items-center gap-3">
              {isAdmin && (
                <Link
                  href="/admin"
                  className="inline-flex h-9 items-center border border-seal bg-seal-tint px-3 font-mono text-xs text-seal no-underline transition-colors hover:bg-seal hover:text-paper"
                >
                  {t.adminConsole}
                </Link>
              )}
              <Link
                href={asRoute(
                  localizePath(`/u?login=${encodeURIComponent(profile.github_login)}`, locale),
                )}
                className="inline-flex h-9 items-center border border-rule px-3 font-mono text-xs text-ink no-underline transition-colors hover:border-ink hover:bg-seal-tint hover:text-seal"
              >
                {t.viewPublicProfile}
              </Link>
              <button
                type="button"
                onClick={() => void signOutAccount().then(() => loadAll())}
                className="inline-flex h-9 cursor-pointer items-center border border-rule bg-transparent px-3 font-mono text-xs text-ink-2 transition-colors hover:border-ink hover:text-ink"
              >
                {t.signOut}
              </button>
            </div>
          </div>

          <form onSubmit={(e) => void handleSaveProfile(e)} className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="font-mono text-xs text-ink-3">{t.displayNameLabel}</span>
              <input
                type="text"
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="h-10 border border-rule bg-transparent px-3 text-sm text-ink"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-mono text-xs text-ink-3">{t.bioLabel}</span>
              <input
                type="text"
                maxLength={280}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder={t.bioPlaceholder}
                className="h-10 border border-rule bg-transparent px-3 text-sm text-ink placeholder:text-ink-3"
              />
            </label>
            <div className="flex items-center gap-3 sm:col-span-2">
              <button
                type="submit"
                disabled={savingProfile}
                className="h-10 cursor-pointer border border-ink bg-ink px-4 text-sm text-paper transition-colors hover:bg-transparent hover:text-ink disabled:opacity-50"
              >
                {savingProfile ? t.saving : t.saveProfile}
              </button>
              {profileMsg && <span className="font-mono text-xs text-seal">{profileMsg}</span>}
            </div>
          </form>
        </section>
      )}

      <section>
        <div className="flex items-baseline justify-between border-b border-rule-strong pb-3">
          <h2 aria-live="polite" className="text-lg font-semibold text-ink">
            {t.submissionsHeading(submissions.length)}
          </h2>
          <Link
            href={asRoute(localizePath("/benchmarks", locale))}
            className="font-mono text-xs text-seal no-underline hover:underline"
          >
            {t.browseBenchmarks}
          </Link>
        </div>

        {submissions.length === 0 ? (
          <div className="border-b border-rule py-10 text-sm text-ink-2">{t.noSubmissions}</div>
        ) : (
          <div>
            {submissions.map((item) => (
              <SubmissionCard
                key={item.id}
                item={item}
                locale={locale}
                onUpdated={(next) =>
                  setSubmissions((prev) => prev.map((row) => (row.id === next.id ? next : row)))
                }
                onDeleted={() => setSubmissions((prev) => prev.filter((row) => row.id !== item.id))}
              />
            ))}
          </div>
        )}
      </section>

      <MyFeedbackSection
        tickets={feedbackTickets}
        loadError={feedbackError}
        locale={locale}
        onUpdated={(next) =>
          setFeedbackTickets((prev) => prev.map((row) => (row.id === next.id ? next : row)))
        }
        onDeleted={(id) => setFeedbackTickets((prev) => prev.filter((row) => row.id !== id))}
      />
    </div>
  );
}

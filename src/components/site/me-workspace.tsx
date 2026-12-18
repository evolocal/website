"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { MyFeedbackSection } from "@/components/site/my-feedback-section";
import { SubmissionCard } from "@/components/site/my-submission-card";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/forms";
import { SectionHeading } from "@/components/ui/section-heading";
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
      <div className="border-y border-rule py-rel-block">
        <p className="font-mono text-xs tracking-[0.08em] text-ink-3 uppercase">
          {t.notConfiguredBadge}
        </p>
        <p className="mt-rel-tight text-sm text-ink-2">{t.notConfiguredDesc}</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="border-y border-rule py-rel-block">
        <p className="font-mono text-xs tracking-[0.08em] text-ink-3 uppercase">{t.loadingBadge}</p>
        <p className="mt-rel-tight text-sm text-ink-2">{t.loadingDesc}</p>
      </div>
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
    <div className="space-y-rel-split">
      {error && (
        <div role="alert" className="border-s-2 border-red bg-red-tint px-inset-nested py-inset-nested-sm text-sm text-red">
          {error}
        </div>
      )}

      {profile && (
        <section className="border-b border-rule pb-rel-section">
          <div className="flex flex-wrap items-center justify-between gap-rel-cluster border-b border-rule pb-rel-cluster">
            <div className="flex items-center gap-rel-group">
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
                onClick={() => void signOutAccount().then(() => loadAll())}
                className="text-ink-2 hover:bg-surface-hover hover:text-ink"
              >
                {t.signOut}
              </Button>
            </div>
          </div>

          <form onSubmit={(e) => void handleSaveProfile(e)} className="mt-rel-block grid gap-rel-cluster sm:grid-cols-2">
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
          title={<span aria-live="polite">{t.submissionsHeading(submissions.length)}</span>}
          actions={
            <Link
              href={asRoute(localizePath("/benchmarks", locale))}
              className="text-seal no-underline hover:underline"
            >
              {t.browseBenchmarks}
            </Link>
          }
        />

        {submissions.length === 0 ? (
          <div className="border-b border-rule py-rel-split text-sm text-ink-2">{t.noSubmissions}</div>
        ) : (
          <div className="border-b border-rule">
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

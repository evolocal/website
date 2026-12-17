"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { OsInlineBreakdown } from "@/components/site/os-ops-scores";
import { ScrollArea } from "@/components/ui/scroll-area";
import { formatFullDate } from "@/lib/format";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getCommunityMessages } from "@/lib/i18n/messages/community";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { isSupabaseBrowserConfigured } from "@/lib/supabase-browser";
import { fetchPublicUserProfile, fetchPublicUserSubmissions } from "@/modules/community/client-api";
import type { PublicBenchmarkSubmission, PublicUserProfile } from "@/modules/community/contracts";
import { formatBytes, formatLatency } from "@/modules/community/metric-format";
import { OS_OPS_SUITE } from "@/modules/community/os-ops";

function formatLocalizedDate(iso: string, locale: Locale): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso.slice(0, 10);
  return formatFullDate(parsed, locale);
}

function formatLocalizedResources(
  metrics: { peak_mem_bytes?: number | null; peak_gpu_mem_bytes?: number | null },
  ramLabel: string,
  vramLabel: string,
): string {
  const parts: string[] = [];
  if (metrics.peak_mem_bytes != null) parts.push(`${ramLabel} ${formatBytes(metrics.peak_mem_bytes)}`);
  if (metrics.peak_gpu_mem_bytes != null) {
    parts.push(`${vramLabel} ${formatBytes(metrics.peak_gpu_mem_bytes)}`);
  }
  return parts.join(" · ") || "—";
}

function UserSpaceInner({ locale }: { locale: Locale }) {
  const t = getCommunityMessages(locale).userSpace;
  const searchParams = useSearchParams();
  const login = (searchParams.get("login") ?? "").trim();
  const configured = isSupabaseBrowserConfigured();
  const [loadedLogin, setLoadedLogin] = useState<string | null>(null);
  const [profile, setProfile] = useState<PublicUserProfile | null>(null);
  const [submissions, setSubmissions] = useState<PublicBenchmarkSubmission[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!configured || !login) {
      return;
    }
    let active = true;
    void Promise.all([fetchPublicUserProfile(login), fetchPublicUserSubmissions(login)])
      .then(([prof, subs]) => {
        if (!active) return;
        setProfile(prof);
        setSubmissions(subs);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : t.loadFailed);
      })
      .finally(() => {
        if (active) setLoadedLogin(login);
      });
    return () => {
      active = false;
    };
  }, [configured, login, t.loadFailed]);

  const loading = configured && Boolean(login) && loadedLogin !== login;
  const benchmarksHref = localizePath("/benchmarks", locale);
  const exampleUserHref = localizePath("/u?login=sunny0826", locale);

  if (!configured) {
    return (
      <div className="border border-rule p-6 text-sm text-ink-2">
        {t.notConfigured}
      </div>
    );
  }

  if (!login) {
    return (
      <div className="border border-rule p-6 text-sm text-ink-2">
        {t.missingLoginBefore}
        <code className="font-mono">{exampleUserHref}</code>
        {t.missingLoginMiddle}
        <Link href={asRoute(benchmarksHref)} className="text-seal underline">
          {t.benchmarksLink}
        </Link>
        {t.missingLoginAfter}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="border border-rule p-6 font-mono text-xs text-ink-3">
        {t.loadingUser(login)}
      </div>
    );
  }

  if (error) {
    return <div className="border border-red bg-red-tint p-6 text-sm text-red">{error}</div>;
  }

  if (!profile) {
    return (
      <div className="border border-rule p-6 text-sm text-ink-2">
        {t.userNotFoundBefore}
        <span className="font-mono text-ink">@{login}</span>
        {t.userNotFoundAfter}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-rule-strong pb-6">
        <div className="flex items-center gap-4">
          {profile.avatar_url && (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={profile.avatar_url}
              alt={profile.github_login}
              width={56}
              height={56}
              className="h-14 w-14 border border-rule object-cover"
            />
          )}
          <div>
            <h1 className="text-2xl font-normal tracking-[-0.02em] text-ink">
              {profile.display_name || profile.github_login}
            </h1>
            <p className="mt-1 font-mono text-xs text-ink-3">
              @{profile.github_login} · {t.joinedAt(formatLocalizedDate(profile.created_at, locale))}
            </p>
            {profile.bio && <p className="mt-2 max-w-2xl text-sm text-ink-2">{profile.bio}</p>}
          </div>
        </div>

        <a
          href={`https://github.com/${encodeURIComponent(profile.github_login)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-9 items-center border border-rule px-3 font-mono text-xs text-ink no-underline transition-colors hover:border-ink hover:bg-ink hover:text-paper"
        >
          {t.githubProfile}
          <span className="sr-only">{t.opensInNewTabSr}</span>
        </a>
      </header>

      <section>
        <div className="flex items-baseline justify-between border-b border-rule pb-3">
          <h2 className="text-lg font-semibold text-ink">
            {t.publicSubmissionsHeading(submissions.length)}
          </h2>
          <Link
            href={asRoute(benchmarksHref)}
            className="font-mono text-xs text-seal no-underline hover:underline"
          >
            {t.viewAllBenchmarks}
          </Link>
        </div>

        {submissions.length === 0 ? (
          <p className="py-8 text-sm text-ink-2">{t.noPublicSubmissions}</p>
        ) : (
          <ScrollArea axis="x" stickyHorizontal>
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-rule-strong font-mono text-xs text-ink-3">
                  <th className="py-3 pr-4 font-normal">{t.columns.artifact}</th>
                  <th className="py-3 pr-4 font-normal">{t.columns.hardware}</th>
                  <th className="py-3 pr-4 font-normal">{t.columns.engineBackend}</th>
                  <th className="py-3 pr-4 font-normal">{t.columns.suiteReasoning}</th>
                  <th className="py-3 pr-4 font-normal">{t.columns.speed}</th>
                  <th className="py-3 pr-4 font-normal">{t.columns.passRate}</th>
                  <th className="py-3 pr-4 font-normal">{t.columns.resources}</th>
                  <th className="py-3 pr-4 font-normal">{t.columns.latencyP50}</th>
                  <th className="py-3 font-normal">{t.columns.verifiedDate}</th>
                </tr>
              </thead>
              <tbody>
                {submissions.map((row) => (
                  <tr key={row.id} className="border-b border-rule">
                    <td className="py-3 pr-4 font-mono text-xs text-ink">{row.artifact_id}</td>
                    <td className="py-3 pr-4 text-ink-2">{row.hardware_label}</td>
                    <td className="py-3 pr-4 font-mono text-xs text-ink-2">
                      {row.engine} / {row.backend}
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-ink-3">
                      {row.suite}@{row.bundle_version} ({row.reasoning_mode})
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-ink">
                      {row.speed_tps !== null ? `${row.speed_tps.toFixed(1)} tok/s` : "—"}
                    </td>
                    <td className="py-3 pr-4 font-mono text-xs text-ink">
                      <div>{row.pass_rate !== null ? `${(row.pass_rate * 100).toFixed(1)}%` : "—"}</div>
                      <OsInlineBreakdown
                        scores={row.category_scores}
                        showEmpty={row.suite === OS_OPS_SUITE}
                        className="mt-rel-atomic"
                      />
                    </td>
                    <td className="whitespace-nowrap py-3 pr-4 font-mono text-xs text-ink-2">
                      {formatLocalizedResources(row, t.ramLabel, t.vramLabel)}
                    </td>
                    <td className="whitespace-nowrap py-3 pr-4 font-mono text-xs text-ink-2">
                      {formatLatency(row.latency_p50_ms)}
                    </td>
                    <td className="py-3 font-mono text-xs text-ink-3">
                      {t.verifiedAt(formatLocalizedDate(row.verified_at || row.created_at, locale))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollArea>
        )}
      </section>
    </div>
  );
}

export function UserSpaceView({ locale: explicitLocale }: { locale?: Locale } = {}) {
  const contextLocale = useLocale();
  const locale = explicitLocale ?? contextLocale;
  const t = getCommunityMessages(locale).userSpace;

  return (
    <Suspense
      fallback={
        <div className="border border-rule p-6 font-mono text-xs text-ink-3">
          {t.loadingSpace}
        </div>
      }
    >
      <UserSpaceInner locale={locale} />
    </Suspense>
  );
}

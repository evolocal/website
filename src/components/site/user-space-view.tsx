"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";

import { AgentInlineSummary } from "@/components/site/agent-interaction-cells";
import { EngineInline } from "@/components/site/benchmarks-engine-logo";
import { OsInlineBreakdown } from "@/components/site/os-ops-scores";
import { ButtonAnchor } from "@/components/ui/button";
import { FactGrid } from "@/components/ui/fact-grid";
import { ListEmptyState, ListErrorStrip, OfflineNotice } from "@/components/ui/list-state-feedback";
import { MetricBar } from "@/components/ui/metric-bar";
import { Pagination } from "@/components/ui/pagination";
import { ScrollArea } from "@/components/ui/scroll-area";
import { formatFullDate } from "@/lib/format";
import type { Locale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/context";
import { getCommunityMessages } from "@/lib/i18n/messages/community";
import { localizePath } from "@/lib/i18n/routing";
import {
  clearListReturnSnapshot,
  readListReturnSnapshot,
  restoreScrollInstant,
  saveListReturnSnapshot,
  scrollToListTop,
} from "@/lib/list-return-state";
import { asRoute } from "@/lib/routes";
import { isSupabaseBrowserConfigured } from "@/lib/supabase-browser";
import { cn } from "@/lib/utils";
import { AGENT_INTERACTION_SUITE } from "@/modules/community/agent-interaction";
import { fetchPublicUserProfile } from "@/modules/community/client-api";
import { fetchPublicUserSubmissionsPaged } from "@/modules/community/client-paging-api";
import type { PublicBenchmarkSubmission, PublicUserProfile } from "@/modules/community/contracts";
import { formatBytes, formatLatency } from "@/modules/community/metric-format";
import { OS_OPS_SUITE } from "@/modules/community/os-ops";
import { ALLOWED_PAGE_SIZES, DEFAULT_LIST_PAGE_SIZE } from "@/modules/content/contracts";
import { buildHref, parseStrictPositiveInt, totalPages } from "@/modules/content/filters";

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

function resolvePageSize(raw: string | null): number {
  const parsed = parseStrictPositiveInt(raw, 100);
  if (parsed === undefined) return DEFAULT_LIST_PAGE_SIZE;
  return ALLOWED_PAGE_SIZES.some((size) => size === parsed) ? parsed : DEFAULT_LIST_PAGE_SIZE;
}

function UserSpaceInner({ locale }: { locale: Locale }) {
  const t = getCommunityMessages(locale).userSpace;
  const router = useRouter();
  const searchParams = useSearchParams();
  const login = (searchParams.get("login") ?? "").trim();
  const page = parseStrictPositiveInt(searchParams.get("page"), 10_000) ?? 1;
  const pageSize = resolvePageSize(searchParams.get("pageSize"));
  const configured = isSupabaseBrowserConfigured();
  const userSpacePath = localizePath("/u", locale);

  const listTopRef = useRef<HTMLDivElement>(null);
  const profileSeqRef = useRef(0);
  const subsSeqRef = useRef(0);
  const restoredKeyRef = useRef<string | null>(null);

  const [loadedLogin, setLoadedLogin] = useState<string | null>(null);
  const [profile, setProfile] = useState<PublicUserProfile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileRetryTick, setProfileRetryTick] = useState(0);

  const [submissions, setSubmissions] = useState<PublicBenchmarkSubmission[]>([]);
  const [total, setTotal] = useState(0);
  const [resolvedPage, setResolvedPage] = useState(page);
  const [settledSubsKey, setSettledSubsKey] = useState<string | null>(null);
  const [hasLoadedSubs, setHasLoadedSubs] = useState(false);
  const [subsError, setSubsError] = useState<string | null>(null);
  const [subsRetryTick, setSubsRetryTick] = useState(0);
  const currentSubsKey = configured && login ? `${login}:${page}:${pageSize}:${subsRetryTick}` : null;
  const subsLoading = Boolean(currentSubsKey && settledSubsKey !== currentSubsKey);

  const buildSpaceHref = useCallback(
    (nextPage: number, nextSize: number) =>
      buildHref(userSpacePath, {
        login,
        page: nextPage > 1 ? nextPage : undefined,
        pageSize: nextSize !== DEFAULT_LIST_PAGE_SIZE ? nextSize : undefined,
      }),
    [userSpacePath, login],
  );

  useEffect(() => {
    if (!configured || !login) return;
    const seq = ++profileSeqRef.current;
    void fetchPublicUserProfile(login)
      .then((prof) => {
        if (seq !== profileSeqRef.current) return;
        setProfile(prof);
        setProfileError(null);
      })
      .catch((err) => {
        if (seq !== profileSeqRef.current) return;
        setProfileError(err instanceof Error ? err.message : t.loadFailed);
      })
      .finally(() => {
        if (seq === profileSeqRef.current) setLoadedLogin(login);
      });
  }, [configured, login, profileRetryTick, t.loadFailed]);

  useEffect(() => {
    if (!configured || !login || !currentSubsKey) return;
    const seq = ++subsSeqRef.current;
    void fetchPublicUserSubmissionsPaged({ login, page, pageSize })
      .then((res) => {
        if (seq !== subsSeqRef.current) return;
        setSubmissions(res.items);
        setTotal(res.total);
        setResolvedPage(res.page);
        setSubsError(null);
        setHasLoadedSubs(true);
        if (res.page !== page) {
          router.replace(asRoute(buildSpaceHref(res.page, pageSize)), { scroll: false });
        }
      })
      .catch((err) => {
        if (seq !== subsSeqRef.current) return;
        setSubsError(err instanceof Error ? err.message : t.loadSubmissionsFailed);
        setHasLoadedSubs(true);
      })
      .finally(() => {
        if (seq === subsSeqRef.current) setSettledSubsKey(currentSubsKey);
      });
  }, [configured, login, page, pageSize, currentSubsKey, router, buildSpaceHref, t.loadSubmissionsFailed]);

  const returnKey = `user-space:${login}:${page}:${pageSize}`;

  useEffect(() => {
    if (!login || typeof window === "undefined") return;
    const persistScroll = () => {
      saveListReturnSnapshot(returnKey, { scrollY: window.scrollY });
    };
    window.addEventListener("pagehide", persistScroll);
    return () => {
      persistScroll();
      window.removeEventListener("pagehide", persistScroll);
    };
  }, [login, returnKey]);

  useEffect(() => {
    if (!hasLoadedSubs || subsLoading || restoredKeyRef.current === returnKey) return;
    const snap = readListReturnSnapshot(returnKey);
    if (!snap) return;
    restoredKeyRef.current = returnKey;
    restoreScrollInstant({ scrollY: snap.scrollY });
    clearListReturnSnapshot(returnKey);
  }, [hasLoadedSubs, subsLoading, returnKey]);

  const handlePageChange = (nextPage: number) => {
    router.push(asRoute(buildSpaceHref(nextPage, pageSize)), { scroll: false });
    scrollToListTop(listTopRef.current);
  };

  const handlePageSizeChange = (nextSize: number) => {
    router.push(asRoute(buildSpaceHref(1, nextSize)), { scroll: false });
    scrollToListTop(listTopRef.current);
  };

  const loadingProfile = configured && Boolean(login) && loadedLogin !== login;
  const benchmarksHref = localizePath("/benchmarks", locale);
  const exampleUserHref = localizePath("/u?login=evolocal", locale);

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

  if (loadingProfile) {
    return (
      <div className="border border-rule p-6 font-mono text-xs text-ink-3">
        {t.loadingUser(login)}
      </div>
    );
  }

  if (profileError) {
    return (
      <ListErrorStrip
        message={profileError}
        onRetry={() => {
          setLoadedLogin(null);
          setProfileRetryTick((tick) => tick + 1);
        }}
        locale={locale}
      />
    );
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

  const pages = totalPages(total, pageSize);

  return (
    <div className="space-y-8">
      <OfflineNotice locale={locale} />

      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-rule-strong pb-6">
        <div className="flex items-center gap-4">
          {profile.avatar_url && (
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

        <ButtonAnchor
          href={`https://github.com/${encodeURIComponent(profile.github_login)}`}
          variant="outline"
          size="sm"
          locale={locale}
          className="h-9 border-rule-strong text-xs tracking-normal normal-case hover:border-ink"
        >
          {t.githubProfile}
        </ButtonAnchor>
      </header>

      <section ref={listTopRef}>
        <div className="flex items-baseline justify-between border-b border-rule pb-3">
          <h2 className="text-lg font-semibold text-ink">
            {t.publicSubmissionsHeading(total)}
          </h2>
          <Link
            href={asRoute(benchmarksHref)}
            className="font-mono text-xs text-seal no-underline hover:underline"
          >
            {t.viewAllBenchmarks}
          </Link>
        </div>

        {subsError && (
          <ListErrorStrip
            message={subsError}
            onRetry={() => setSubsRetryTick((tick) => tick + 1)}
            locale={locale}
            className="my-rel-cluster"
          />
        )}

        {!hasLoadedSubs && subsLoading ? (
          <div className="border-b border-rule py-8 font-mono text-xs text-ink-3">
            {t.loadingUser(login)}
          </div>
        ) : submissions.length === 0 && !subsError ? (
          <ListEmptyState kind="empty" message={t.noPublicSubmissions} locale={locale} />
        ) : submissions.length > 0 ? (
          <div
            aria-busy={subsLoading || undefined}
            className={cn("transition-opacity", subsLoading && "pointer-events-none opacity-60")}
          >
            <ScrollArea axis="x" stickyHorizontal className="hidden md:block">
              <table className="w-full border-collapse text-start text-sm">
                <thead>
                  <tr className="border-b border-rule-strong font-mono text-xs text-ink-3">
                    <th className="py-inset-row-y pe-4 text-start font-normal">{t.columns.artifact}</th>
                    <th className="py-inset-row-y pe-4 text-start font-normal">{t.columns.hardware}</th>
                    <th className="py-inset-row-y pe-4 text-start font-normal">{t.columns.engineBackend}</th>
                    <th className="py-inset-row-y pe-4 text-start font-normal">{t.columns.suiteReasoning}</th>
                    <th className="whitespace-nowrap py-inset-row-y pe-4 text-end font-normal">{t.columns.speed}</th>
                    <th className="whitespace-nowrap py-inset-row-y pe-4 text-end font-normal">{t.columns.passRate}</th>
                    <th className="whitespace-nowrap py-inset-row-y pe-4 text-end font-normal">{t.columns.resources}</th>
                    <th className="whitespace-nowrap py-inset-row-y pe-4 text-end font-normal">{t.columns.latencyP50}</th>
                    <th className="whitespace-nowrap py-inset-row-y text-end font-normal">{t.columns.verifiedDate}</th>
                  </tr>
                </thead>
                <tbody>
                  {submissions.map((row) => (
                    <tr
                      key={row.id}
                      className="border-b border-rule transition-colors duration-150 hover:bg-surface-hover"
                    >
                      <td className="py-inset-row-y pe-4 align-top font-mono text-xs text-ink">{row.artifact_id}</td>
                      <td className="py-inset-row-y pe-4 align-top text-ink-2">{row.hardware_label}</td>
                      <td className="py-inset-row-y pe-4 align-top font-mono text-xs text-ink-2">
                        <span className="inline-flex items-center gap-1">
                          <EngineInline engine={row.engine} tone="ink-2" />
                          <span>/ {row.backend}</span>
                        </span>
                      </td>
                      <td className="py-inset-row-y pe-4 align-top font-mono text-xs text-ink-3">
                        <div>{row.suite}@{row.bundle_version} ({row.reasoning_mode})</div>
                        {(row.suite === AGENT_INTERACTION_SUITE || Boolean(row.agent_metrics)) && (
                          <AgentInlineSummary
                            agentId={row.agent_id}
                            metrics={row.agent_metrics}
                            locale={locale}
                            className="mt-rel-atomic"
                          />
                        )}
                      </td>
                      <td className="whitespace-nowrap py-inset-row-y pe-4 text-end align-top font-mono text-xs tabular-nums text-ink">
                        {row.speed_tps !== null ? `${row.speed_tps.toFixed(1)} tok/s` : "—"}
                      </td>
                      <td className="py-inset-row-y pe-4 text-end align-top">
                        <MetricBar rate={row.pass_rate} passed={row.passed} total={row.total} align="end" size="sm" />
                        <OsInlineBreakdown
                          scores={row.category_scores}
                          layout="stacked"
                          showEmpty={row.suite === OS_OPS_SUITE}
                          className="ms-auto mt-rel-atomic w-24"
                        />
                      </td>
                      <td className="whitespace-nowrap py-inset-row-y pe-4 text-end align-top font-mono text-xs tabular-nums text-ink-2">
                        {formatLocalizedResources(row, t.ramLabel, t.vramLabel)}
                      </td>
                      <td className="whitespace-nowrap py-inset-row-y pe-4 text-end align-top font-mono text-xs tabular-nums text-ink-2">
                        {formatLatency(row.latency_p50_ms)}
                      </td>
                      <td className="whitespace-nowrap py-inset-row-y text-end align-top font-mono text-xs tabular-nums text-ink-3">
                        {formatLocalizedDate(row.verified_at || row.created_at, locale)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollArea>

            <ul className="divide-y divide-rule border-b border-rule md:hidden">
              {submissions.map((row) => (
                <li key={row.id} className="py-inset-nested">
                  <div className="flex items-start justify-between gap-rel-group">
                    <div className="min-w-0 flex-1">
                      <div className="break-all font-mono text-sm leading-5 text-ink">
                        {row.artifact_id}
                      </div>
                      <p className="mt-rel-atomic text-xs text-ink-2">{row.hardware_label}</p>
                      <div className="mt-rel-atomic flex flex-wrap items-center gap-1 font-mono text-[11px] text-ink-3">
                        <EngineInline engine={row.engine} tone="ink-2" />
                        <span>
                          / {row.backend} · {row.suite}@{row.bundle_version} ({row.reasoning_mode})
                        </span>
                      </div>
                    </div>
                    <div className="shrink-0 text-end">
                      <MetricBar
                        rate={row.pass_rate}
                        passed={row.passed}
                        total={row.total}
                        align="end"
                        size="sm"
                      />
                    </div>
                  </div>

                  <FactGrid
                    columns={2}
                    density="compact"
                    className="mt-rel-group"
                    items={[
                      {
                        key: "speed",
                        label: t.columns.speed,
                        value: row.speed_tps !== null ? `${row.speed_tps.toFixed(1)} tok/s` : "—",
                        mono: true,
                      },
                      {
                        key: "resources",
                        label: t.columns.resources,
                        value: formatLocalizedResources(row, t.ramLabel, t.vramLabel),
                        mono: true,
                      },
                      {
                        key: "latency",
                        label: t.columns.latencyP50,
                        value: formatLatency(row.latency_p50_ms),
                        mono: true,
                      },
                      {
                        key: "verified",
                        label: t.columns.verifiedDate,
                        value: formatLocalizedDate(row.verified_at || row.created_at, locale),
                        mono: true,
                        tone: "muted",
                      },
                    ]}
                  />

                  <OsInlineBreakdown
                    scores={row.category_scores}
                    showEmpty={row.suite === OS_OPS_SUITE}
                    className="mt-rel-tight"
                  />
                  {(row.suite === AGENT_INTERACTION_SUITE || Boolean(row.agent_metrics)) && (
                    <AgentInlineSummary
                      agentId={row.agent_id}
                      metrics={row.agent_metrics}
                      locale={locale}
                      className="mt-rel-tight"
                    />
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <Pagination
          page={resolvedPage}
          totalPages={pages}
          total={total}
          pageSize={pageSize}
          pageSizeOptions={ALLOWED_PAGE_SIZES}
          onPageChange={handlePageChange}
          onPageSizeChange={handlePageSizeChange}
          busy={subsLoading}
          ready={hasLoadedSubs}
          locale={locale}
        />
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

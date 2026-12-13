"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { MyFeedbackSection } from "@/components/site/my-feedback-section";
import { SubmissionCard } from "@/components/site/my-submission-card";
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

export function MeWorkspace() {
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
      const tickets = await fetchMyFeedbackTickets();
      return { tickets, err: null };
    } catch (err) {
      return { tickets: [], err: err instanceof Error ? err.message : "加载反馈失败" };
    }
  }, []);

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
        ensureAndFetchMyProfile(),
        fetchMySubmissions(),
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
      setError(err instanceof Error ? err.message : "加载个人数据失败");
    } finally {
      setLoading(false);
    }
  }, [loadFeedbackSafe]);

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
          ensureAndFetchMyProfile(),
          fetchMySubmissions(),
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
        if (!cancelled) setError(err instanceof Error ? err.message : "加载个人数据失败");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [configured, loadFeedbackSafe]);

  if (!isSupabaseBrowserConfigured()) {
    return (
      <div className="border border-rule p-6">
        <p className="font-mono text-xs tracking-[0.08em] text-ink-3 uppercase">NOT CONFIGURED</p>
        <p className="mt-2 text-sm text-ink-2">当前站点尚未配置 Supabase 客户端环境变量。</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="border border-rule p-6">
        <p className="font-mono text-xs tracking-[0.08em] text-ink-3 uppercase">LOADING</p>
        <p className="mt-2 text-sm text-ink-2">正在加载你的账号与提交记录...</p>
      </div>
    );
  }

  if (!signedIn) {
    return (
      <div className="border border-rule p-8">
        <p className="font-mono text-xs tracking-[0.08em] text-seal uppercase">GITHUB OAUTH</p>
        <h2 className="mt-2 text-xl font-semibold text-ink">登录管理你的测评提交与反馈</h2>
        <p className="mt-2 max-w-xl text-sm text-ink-2">
          使用与 InferYard Studio / CLI 相同的 GitHub 账号登录，即可查看测评审核状态、管理问题反馈与管理员回复。
        </p>
        <button
          type="button"
          onClick={() =>
            void signInWithGitHub(
              resolveMeSignInNextPath(typeof window !== "undefined" ? window.location.hash : ""),
            )
          }
          className="mt-6 inline-flex h-10 cursor-pointer items-center border border-ink bg-ink px-5 text-sm text-paper transition-colors hover:bg-transparent hover:text-ink"
        >
          使用 GitHub 登录
        </button>
      </div>
    );
  }

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMsg(null);
    try {
      const updated = await updateMyProfile({ display_name: displayName, bio });
      setProfile(updated);
      setProfileMsg("个人资料已更新。");
    } catch (err) {
      setProfileMsg(err instanceof Error ? err.message : "资料更新失败");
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
                  管理后台
                </Link>
              )}
              <Link
                href={`/u?login=${encodeURIComponent(profile.github_login)}` as "/u"}
                className="inline-flex h-9 items-center border border-rule px-3 font-mono text-xs text-ink no-underline transition-colors hover:border-ink hover:bg-seal-tint hover:text-seal"
              >
                查看公开主页
              </Link>
              <button
                type="button"
                onClick={() => void signOutAccount().then(() => loadAll())}
                className="inline-flex h-9 cursor-pointer items-center border border-rule bg-transparent px-3 font-mono text-xs text-ink-2 transition-colors hover:border-ink hover:text-ink"
              >
                退出登录
              </button>
            </div>
          </div>

          <form onSubmit={(e) => void handleSaveProfile(e)} className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="font-mono text-xs text-ink-3">显示名称</span>
              <input
                type="text"
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="h-10 border border-rule bg-transparent px-3 text-sm text-ink"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-mono text-xs text-ink-3">一句话简介（公开展示，≤280 字）</span>
              <input
                type="text"
                maxLength={280}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="例如：常驻测试设备 Mac Studio M4 Max / RTX 4090"
                className="h-10 border border-rule bg-transparent px-3 text-sm text-ink placeholder:text-ink-3"
              />
            </label>
            <div className="flex items-center gap-3 sm:col-span-2">
              <button
                type="submit"
                disabled={savingProfile}
                className="h-10 cursor-pointer border border-ink bg-ink px-4 text-sm text-paper transition-colors hover:bg-transparent hover:text-ink disabled:opacity-50"
              >
                {savingProfile ? "保存中..." : "保存资料"}
              </button>
              {profileMsg && <span className="font-mono text-xs text-seal">{profileMsg}</span>}
            </div>
          </form>
        </section>
      )}

      <section>
        <div className="flex items-baseline justify-between border-b border-rule-strong pb-3">
          <h2 aria-live="polite" className="text-lg font-semibold text-ink">
            我的测评提交 ({submissions.length})
          </h2>
          <Link
            href="/benchmarks"
            className="font-mono text-xs text-seal no-underline hover:underline"
          >
            浏览公开实测榜单 →
          </Link>
        </div>

        {submissions.length === 0 ? (
          <div className="border-b border-rule py-10 text-sm text-ink-2">
            暂无测评记录。在 InferYard Studio 的测评报告中点击「推送到社区」，或通过 CLI 上传后，即可在这里管理提交。
          </div>
        ) : (
          <div>
            {submissions.map((item) => (
              <SubmissionCard
                key={item.id}
                item={item}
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
        onUpdated={(next) =>
          setFeedbackTickets((prev) => prev.map((row) => (row.id === next.id ? next : row)))
        }
        onDeleted={(id) => setFeedbackTickets((prev) => prev.filter((row) => row.id !== id))}
      />
    </div>
  );
}

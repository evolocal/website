"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

import { AdminHeader } from "@/components/admin/admin-header";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/ui/brand-logo";
import { useMounted } from "@/lib/mounted";
import { SITE } from "@/lib/site";
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from "@/lib/supabase-browser";
import { AdminApiError, fetchAdminMe } from "@/modules/admin/client-api";
import type { AdminProfile } from "@/modules/admin/client-types";
import { signInWithGitHub, signOutAccount } from "@/modules/community/client-api";

interface AdminSessionContextValue {
  admin: AdminProfile;
  workflowConfigured: boolean;
}

const AdminSessionContext = createContext<AdminSessionContextValue | null>(null);

export function useAdminSession(): AdminSessionContextValue {
  const ctx = useContext(AdminSessionContext);
  if (!ctx) throw new Error("useAdminSession 必须在 AdminGate 内使用");
  return ctx;
}

type GateState =
  | { kind: "loading" }
  | { kind: "unconfigured" }
  | { kind: "unauthenticated" }
  | { kind: "forbidden"; githubLogin?: string; githubId?: string; reason: string }
  | { kind: "error"; message: string }
  | { kind: "authorized"; admin: AdminProfile; workflowConfigured: boolean };

function GateShell({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="sticky top-0 z-40 border-b border-rule-strong bg-bar text-bar-fg">
        <div className="page-container flex h-[72px] items-center gap-x-5">
          <Link
            href="/"
            aria-label={`${SITE.name} 首页`}
            className="inline-flex items-center leading-none whitespace-nowrap text-ink no-underline"
          >
            <BrandLogo className="h-[22px]" />
          </Link>
          <span className="font-mono text-xs leading-none tracking-[0.16em] text-ink-3 uppercase">管理后台</span>
        </div>
      </header>
      <main className="page-container w-full flex-1">
        <div className="mx-auto max-w-[30rem] py-16 lg:py-24">{children}</div>
      </main>
    </>
  );
}

export function AdminGate({ children }: { children: ReactNode }) {
  const mounted = useMounted();
  const pathname = usePathname();
  const configured = isSupabaseBrowserConfigured();
  const [state, setState] = useState<GateState>({ kind: "loading" });
  const [verifyTick, setVerifyTick] = useState(0);
  const [busy, setBusy] = useState(false);

  const retryVerify = useCallback(() => {
    setState({ kind: "loading" });
    setVerifyTick((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!mounted || !configured) return;
    const client = getSupabaseBrowserClient();
    if (!client) return;

    let cancelled = false;
    const runVerify = async () => {
      const { data } = await client.auth.getSession();
      if (cancelled) return;
      if (!data.session) {
        setState({ kind: "unauthenticated" });
        return;
      }
      try {
        const res = await fetchAdminMe();
        if (cancelled) return;
        setState({
          kind: "authorized",
          admin: res.admin,
          workflowConfigured: res.workflowConfigured,
        });
      } catch (err) {
        if (cancelled) return;
        if (err instanceof AdminApiError) {
          if (err.status === 401) {
            setState({ kind: "unauthenticated" });
            return;
          }
          if (err.status === 403) {
            setState({
              kind: "forbidden",
              githubLogin: err.githubLogin,
              githubId: err.githubId,
              reason:
                err.code === "admin_forbidden"
                  ? "当前 GitHub 账号不在管理后台白名单中。"
                  : err.code === "github_identity_required"
                    ? "管理后台仅支持通过 GitHub 账号登录。"
                    : `权限校验未通过（${err.code}）。`,
            });
            return;
          }
          setState({ kind: "error", message: err.message });
          return;
        }
        setState({ kind: "error", message: err instanceof Error ? err.message : "后台权限验证失败。" });
      }
    };

    void runVerify();
    const { data: sub } = client.auth.onAuthStateChange(() => {
      void runVerify();
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [mounted, configured, verifyTick]);

  const currentNext =
    typeof window !== "undefined" && pathname.startsWith("/admin")
      ? `${pathname}${window.location.search}`
      : "/admin";

  const handleGitHubLogin = async () => {
    setBusy(true);
    try {
      await signInWithGitHub(currentNext);
    } catch (err) {
      setBusy(false);
      setState({ kind: "error", message: err instanceof Error ? err.message : "跳转 GitHub 登录失败。" });
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    try {
      await signOutAccount();
      setState({ kind: "unauthenticated" });
    } finally {
      setBusy(false);
    }
  };

  if (mounted && !configured) {
    return (
      <GateShell>
        <div className="border border-rule p-6">
          <p className="font-mono text-xs tracking-[0.12em] text-ink-3 uppercase">NOT CONFIGURED</p>
          <h1 className="mt-2 font-display text-2xl">未配置 Supabase 连接</h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-2">
            请配置 <code className="font-mono text-xs">NEXT_PUBLIC_SUPABASE_URL</code> 与{" "}
            <code className="font-mono text-xs">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> 后重试。
          </p>
        </div>
      </GateShell>
    );
  }

  if (!mounted || state.kind === "loading") {
    return (
      <GateShell>
        <div className="border border-rule p-6">
          <p className="font-mono text-xs tracking-[0.12em] text-ink-3 uppercase">VERIFYING ADMIN</p>
          <p className="mt-2 text-sm text-ink-2">正在验证 GitHub 登录态与管理员白名单...</p>
        </div>
      </GateShell>
    );
  }

  if (state.kind === "unconfigured") {
    return (
      <GateShell>
        <div className="border border-rule p-6">
          <p className="font-mono text-xs tracking-[0.12em] text-ink-3 uppercase">NOT CONFIGURED</p>
          <h1 className="mt-2 font-display text-2xl">未配置 Supabase 连接</h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-2">
            请配置 <code className="font-mono text-xs">NEXT_PUBLIC_SUPABASE_URL</code> 与{" "}
            <code className="font-mono text-xs">NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> 后重试。
          </p>
        </div>
      </GateShell>
    );
  }

  if (state.kind === "unauthenticated") {
    return (
      <GateShell>
        <h1 className="font-display text-[32px] leading-[1.15] tracking-[-0.02em]">登录管理后台</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-ink-2">
          使用已授权的 GitHub 账号登录，在线审核待审动态与社区测评、维护工具目录和专题，并触发抓取与线上发布。
        </p>
        <div className="mt-8 border-t border-rule-strong pt-8">
          <Button variant="solid" disabled={busy} onClick={() => void handleGitHubLogin()}>
            {busy ? "正在跳转 GitHub..." : "使用 GitHub 登录管理后台"}
          </Button>
          <p className="mt-4 font-mono text-xs leading-5 text-ink-3">
            仅数据库中 admin_github_accounts 白名单内的 GitHub 账号可进入后台。
          </p>
        </div>
      </GateShell>
    );
  }

  if (state.kind === "forbidden") {
    return (
      <GateShell>
        <div className="border border-red/40 bg-red-tint p-6">
          <p className="font-mono text-xs tracking-[0.12em] text-red uppercase">ACCESS DENIED</p>
          <h1 className="mt-2 font-display text-2xl text-ink">无管理后台权限</h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-2">{state.reason}</p>
          {state.githubLogin && (
            <p className="mt-3 font-mono text-xs text-ink">
              当前账号：@{state.githubLogin}
              {state.githubId ? `（GitHub ID: ${state.githubId}）` : ""}
            </p>
          )}
          <div className="mt-6 flex flex-wrap gap-3">
            <Button variant="outline" disabled={busy} onClick={() => void handleSignOut()}>
              {busy ? "处理中..." : "退出并切换账号"}
            </Button>
            <Link
              href="/me"
              className="inline-flex h-10 items-center border border-rule px-4 font-mono text-xs tracking-[0.08em] text-ink no-underline hover:border-ink"
            >
              返回我的空间
            </Link>
          </div>
        </div>
      </GateShell>
    );
  }

  if (state.kind === "error") {
    return (
      <GateShell>
        <div className="border border-red/40 bg-red-tint p-6">
          <p className="font-mono text-xs tracking-[0.12em] text-red uppercase">ADMIN API ERROR</p>
          <p className="mt-2 text-sm leading-relaxed text-ink">{state.message}</p>
          <p className="mt-2 text-xs text-ink-2">
            请确认 Supabase 已执行最新迁移并部署 <code className="font-mono">admin-api</code> Edge Function。
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Button variant="solid" onClick={retryVerify}>
              重试验证
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => void handleSignOut()}>
              退出登录
            </Button>
          </div>
        </div>
      </GateShell>
    );
  }

  return (
    <AdminSessionContext.Provider
      value={{ admin: state.admin, workflowConfigured: state.workflowConfigured }}
    >
      <AdminHeader adminLogin={state.admin.githubLogin} onSignOut={handleSignOut} signingOut={busy} />
      <main className="page-container w-full flex-1 py-8 lg:py-10">{children}</main>
    </AdminSessionContext.Provider>
  );
}

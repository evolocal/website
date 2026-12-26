"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { asRoute } from "@/lib/routes";
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from "@/lib/supabase-browser";
import { checkAmIAdmin } from "@/modules/admin/client-api";
import { signInWithGitHub } from "@/modules/community/client-api";

function safeAdminNext(raw: string | null): string {
  if (!raw || !raw.startsWith("/admin") || raw.startsWith("//") || raw.includes("\\")) {
    return "/admin";
  }
  return raw;
}

export function AdminLoginCard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = safeAdminNext(searchParams.get("next"));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const configured = isSupabaseBrowserConfigured();

  useEffect(() => {
    if (!configured) return;
    const client = getSupabaseBrowserClient();
    if (!client) return;
    let active = true;
    void checkAmIAdmin().then((isAdmin) => {
      if (active && isAdmin) {
        router.replace(asRoute(nextPath));
      }
    });
    return () => {
      active = false;
    };
  }, [configured, nextPath, router]);

  if (!configured) {
    return (
      <p className="border border-rule p-4 text-sm text-ink-2">
        当前环境尚未启用管理后台登录服务，请稍后再试或联系站点维护者。
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {error && (
        <p role="alert" className="border border-red/40 bg-red-tint px-4 py-3 text-sm text-red">
          {error}
        </p>
      )}
      <Button
        variant="solid"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await signInWithGitHub(nextPath);
          } catch (err) {
            setBusy(false);
            setError(err instanceof Error ? err.message : "跳转 GitHub 登录失败。");
          }
        }}
      >
        {busy ? "正在跳转 GitHub..." : "使用 GitHub 登录管理后台"}
      </Button>
      <p className="font-mono text-xs leading-5 text-ink-3">
        仅经授权的管理员 GitHub 账号可进入后台，验证通过后将自动跳转。
      </p>
    </div>
  );
}

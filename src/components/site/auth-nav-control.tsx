"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { localizePath } from "@/lib/i18n/routing";
import { useMounted } from "@/lib/mounted";
import { asRoute } from "@/lib/routes";
import { getSupabaseBrowserClient, isSupabaseBrowserConfigured } from "@/lib/supabase-browser";
import { signInWithGitHub } from "@/modules/community/client-api";

export function AuthNavControl() {
  const locale = useLocale();
  const t = getCommonMessages(locale).nav;
  const mounted = useMounted();
  const [login, setLogin] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setBusy(false);
      }
    };
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const client = getSupabaseBrowserClient();
    if (!client) return;

    let active = true;
    const readLogin = (meta: Record<string, unknown> | undefined) => {
      for (const candidate of [meta?.user_name, meta?.preferred_username, meta?.name]) {
        if (typeof candidate === "string" && candidate.trim()) {
          return candidate.trim();
        }
      }
      return t.mySpace;
    };

    void client.auth.getSession().then(({ data }) => {
      if (!active) return;
      setLogin(data.session ? readLogin(data.session.user.user_metadata) : null);
    });

    const { data: sub } = client.auth.onAuthStateChange((_, session) => {
      if (!active) return;
      setLogin(session ? readLogin(session.user.user_metadata) : null);
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [mounted, t.mySpace]);

  if (!mounted || !isSupabaseBrowserConfigured()) {
    return null;
  }

  const meHref = localizePath("/me", locale);

  if (login) {
    return (
      <Link
        href={asRoute(meHref)}
        className="inline-flex h-8 max-w-[7.5rem] shrink-0 items-center truncate whitespace-nowrap border border-rule px-inset-control-compact-x font-mono text-xs leading-none tracking-[0.06em] text-ink no-underline transition-colors hover:border-ink hover:bg-seal-tint hover:text-seal sm:max-w-none"
      >
        @{login}
      </Link>
    );
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void signInWithGitHub(meHref).catch(() => setBusy(false));
      }}
      className="inline-flex h-8 shrink-0 cursor-pointer items-center whitespace-nowrap border border-rule bg-transparent px-inset-micro-x font-mono text-xs leading-none tracking-[0.04em] text-ink transition-colors hover:border-ink hover:bg-ink hover:text-paper disabled:opacity-50 sm:px-inset-control-compact-x sm:tracking-[0.06em]"
    >
      {busy ? t.redirecting : t.signInGitHub}
    </button>
  );
}

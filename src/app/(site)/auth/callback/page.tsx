"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { DEFAULT_LOCALE } from "@/lib/i18n/config";
import { getCommunityMessages } from "@/lib/i18n/messages/community";
import { detectLocaleFromPathname, localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";

function resolveSafeNext(nextRaw: string | null): string {
  const candidateRaw = nextRaw || "/me";
  if (
    !candidateRaw.startsWith("/") ||
    candidateRaw.startsWith("//") ||
    candidateRaw.includes("\\")
  ) {
    return "/me";
  }
  try {
    const origin =
      typeof window !== "undefined" ? window.location.origin : "https://evolocal.invalid";
    const parsed = new URL(candidateRaw, origin);
    const candidate = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    const reparsed = new URL(candidate, origin);
    if (
      parsed.origin === origin &&
      reparsed.origin === origin &&
      parsed.pathname.startsWith("/") &&
      !parsed.pathname.startsWith("//") &&
      !parsed.pathname.includes("\\")
    ) {
      return candidate;
    }
  } catch {
    return "/me";
  }
  return "/me";
}

function AuthCallbackInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const safeNext = resolveSafeNext(searchParams.get("next"));
  const locale = detectLocaleFromPathname(safeNext);
  const t = getCommunityMessages(locale).authCallback;
  const meHref = localizePath("/me", locale);

  const oauthError = searchParams.get("error_description") || searchParams.get("error");
  const configured = Boolean(getSupabaseBrowserClient());
  const [exchangeError, setExchangeError] = useState<string | null>(null);

  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!client || oauthError) {
      return;
    }

    const code = searchParams.get("code");

    let cancelled = false;
    const finish = async () => {
      try {
        if (code) {
          const { error: exchangeErr } = await client.auth.exchangeCodeForSession(code);
          if (exchangeErr) {
            const { data } = await client.auth.getSession();
            if (!data.session) throw exchangeErr;
          }
        }
        await client.rpc("ensure_my_profile").then(() => undefined, () => undefined);
        if (!cancelled) {
          router.replace(asRoute(safeNext));
        }
      } catch (err) {
        if (!cancelled) {
          setExchangeError(err instanceof Error ? err.message : t.exchangeFailedFallback);
        }
      }
    };

    void finish();
    return () => {
      cancelled = true;
    };
  }, [router, searchParams, oauthError, safeNext, t.exchangeFailedFallback]);

  const error = !configured
    ? t.supabaseNotConfigured
    : oauthError
      ? t.oauthFailed(oauthError)
      : exchangeError;

  if (error) {
    return (
      <div className="border border-red bg-red-tint p-6">
        <p className="font-mono text-xs tracking-[0.08em] text-red uppercase">{t.authErrorBadge}</p>
        <p className="mt-2 text-sm text-ink">{error}</p>
        <div className="mt-4 flex gap-3">
          <Link
            href={asRoute(meHref)}
            className="inline-flex h-10 items-center border border-ink bg-ink px-4 text-sm text-paper no-underline transition-colors hover:bg-transparent hover:text-ink"
          >
            {t.backToMySpace}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="border border-rule p-6">
      <p className="font-mono text-xs tracking-[0.08em] text-ink-3 uppercase">
        {t.authenticatingBadge}
      </p>
      <p className="mt-2 text-sm text-ink-2">{t.completingSignIn}</p>
    </div>
  );
}

export default function AuthCallbackPage() {
  const fallbackT = getCommunityMessages(DEFAULT_LOCALE).authCallback;

  return (
    <section className="page-container py-12 lg:py-16">
      <Suspense
        fallback={
          <div className="border border-rule p-6">
            <p className="font-mono text-xs tracking-[0.08em] text-ink-3 uppercase">
              {fallbackT.authenticatingBadge}
            </p>
            <p className="mt-2 text-sm text-ink-2">{fallbackT.verifyingSignIn}</p>
          </div>
        }
      >
        <AuthCallbackInner />
      </Suspense>
    </section>
  );
}

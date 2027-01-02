"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { localizePath } from "@/lib/i18n/routing";
import { useMounted } from "@/lib/mounted";
import { asRoute } from "@/lib/routes";
import {
  isSupabaseBrowserConfigured,
  shouldActivateSupabaseAuth,
  subscribeSupabaseAuthActivated,
} from "@/lib/supabase-config";

type AuthMeta = Record<string, unknown> | null;
type AuthMetaListener = (meta: AuthMeta) => void;

interface MinimalSupabaseAuthClient {
  auth: {
    getSession: () => Promise<{
      data: { session: { user: { user_metadata?: Record<string, unknown> } } | null };
    }>;
    onAuthStateChange: (
      callback: (
        event: string,
        session: { user: { user_metadata?: Record<string, unknown> } } | null,
      ) => void,
    ) => { data: { subscription: { unsubscribe: () => void } } };
  };
}

const authListeners = new Set<AuthMetaListener>();
let currentAuthMeta: AuthMeta = null;
let authBootEpoch = 0;
let authBootStarted = false;
let attachedClient: MinimalSupabaseAuthClient | null = null;
let authUnsubscribe: (() => void) | null = null;
let activationUnsubscribe: (() => void) | null = null;
let storageHandler: ((event: StorageEvent) => void) | null = null;

function notifyAuthListeners(next: AuthMeta): void {
  currentAuthMeta = next;
  for (const listener of authListeners) {
    listener(next);
  }
}

function readLoginFromMeta(meta: AuthMeta, fallback: string): string | null {
  if (!meta) return null;
  for (const candidate of [meta.user_name, meta.preferred_username, meta.name]) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }
  return fallback;
}

function refreshSessionFromClient(client: MinimalSupabaseAuthClient, epoch: number): void {
  void client.auth.getSession().then(({ data }) => {
    if (epoch !== authBootEpoch || authListeners.size === 0) return;
    notifyAuthListeners(data.session ? (data.session.user.user_metadata ?? {}) : null);
  });
}

function ensureSupabaseAuthAttached(): void {
  if (!isSupabaseBrowserConfigured() || !shouldActivateSupabaseAuth()) {
    return;
  }
  if (attachedClient) {
    refreshSessionFromClient(attachedClient, authBootEpoch);
    return;
  }
  if (authBootStarted) {
    return;
  }
  authBootStarted = true;
  const epoch = authBootEpoch;
  void import("@/lib/supabase-browser")
    .then(({ getSupabaseBrowserClient }) => {
      if (epoch !== authBootEpoch || authListeners.size === 0) return;
      const client = getSupabaseBrowserClient();
      if (!client) {
        authBootStarted = false;
        return;
      }
      attachedClient = client;
      refreshSessionFromClient(client, epoch);

      const { data: sub } = client.auth.onAuthStateChange((_, session) => {
        if (epoch !== authBootEpoch || authListeners.size === 0) return;
        notifyAuthListeners(session ? (session.user.user_metadata ?? {}) : null);
      });
      authUnsubscribe = () => sub.subscription.unsubscribe();
    })
    .catch(() => {
      if (epoch === authBootEpoch) {
        authBootStarted = false;
      }
    });
}

export function subscribeSharedAuthMeta(listener: AuthMetaListener): () => void {
  authListeners.add(listener);
  listener(currentAuthMeta);

  if (!activationUnsubscribe) {
    activationUnsubscribe = subscribeSupabaseAuthActivated(() => {
      ensureSupabaseAuthAttached();
    });
  }

  if (typeof window !== "undefined") {
    ensureSupabaseAuthAttached();
    if (!storageHandler && typeof window.addEventListener === "function") {
      storageHandler = () => {
        ensureSupabaseAuthAttached();
      };
      window.addEventListener("storage", storageHandler);
    }
  }

  return () => {
    authListeners.delete(listener);
    if (authListeners.size === 0) {
      authBootEpoch += 1;
      authBootStarted = false;
      attachedClient = null;
      currentAuthMeta = null;
      authUnsubscribe?.();
      authUnsubscribe = null;
      activationUnsubscribe?.();
      activationUnsubscribe = null;
      if (
        storageHandler &&
        typeof window !== "undefined" &&
        typeof window.removeEventListener === "function"
      ) {
        window.removeEventListener("storage", storageHandler);
        storageHandler = null;
      }
    }
  };
}

export function AuthNavControl() {
  const locale = useLocale();
  const t = getCommonMessages(locale).nav;
  const mounted = useMounted();
  const [userMeta, setUserMeta] = useState<AuthMeta>(null);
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
    if (!mounted || !isSupabaseBrowserConfigured()) return;
    return subscribeSharedAuthMeta(setUserMeta);
  }, [mounted]);

  if (!mounted || !isSupabaseBrowserConfigured()) {
    return null;
  }

  const meHref = localizePath("/me", locale);
  const login = readLoginFromMeta(userMeta, t.mySpace);

  if (login) {
    return (
      <Link
        href={asRoute(meHref)}
        prefetch={false}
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
        void import("@/modules/community/client-api")
          .then(({ signInWithGitHub }) => signInWithGitHub(meHref, locale))
          .catch(() => setBusy(false));
      }}
      className="inline-flex h-8 shrink-0 cursor-pointer items-center whitespace-nowrap border border-rule bg-transparent px-inset-micro-x font-mono text-xs leading-none tracking-[0.04em] text-ink transition-colors hover:border-ink hover:bg-ink hover:text-paper disabled:opacity-50 sm:px-inset-control-compact-x sm:tracking-[0.06em]"
    >
      {busy ? t.redirecting : t.signInGitHub}
    </button>
  );
}

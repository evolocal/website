export interface SupabasePublicConfig {
  url: string;
  publishableKey: string;
}

const SUPABASE_AUTH_STORAGE_KEY_RE = /^sb-.+-auth-token(?:-code-verifier|\.\d+)?$/;
const authActivatedListeners = new Set<() => void>();
let authActivated = false;

export function getSupabasePublicConfig(): SupabasePublicConfig | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";
  if (!url || !publishableKey) return null;
  return { url, publishableKey };
}

export function isSupabaseBrowserConfigured(): boolean {
  return getSupabasePublicConfig() !== null;
}

export function isSupabaseAuthActivated(): boolean {
  return authActivated;
}

export function notifySupabaseAuthActivated(): void {
  authActivated = true;
  for (const listener of [...authActivatedListeners]) {
    listener();
  }
}

export function subscribeSupabaseAuthActivated(listener: () => void): () => void {
  authActivatedListeners.add(listener);
  return () => {
    authActivatedListeners.delete(listener);
  };
}

export function resetSupabaseAuthActivationForTests(): void {
  authActivated = false;
  authActivatedListeners.clear();
}

export function isAuthCallbackRoute(): boolean {
  if (typeof window === "undefined") return false;
  const pathname = window.location?.pathname ?? "";
  return pathname === "/auth/callback" || pathname.startsWith("/auth/callback/");
}

export function hasStoredSupabaseAuthSession(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const storage = window.localStorage;
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (!key || !SUPABASE_AUTH_STORAGE_KEY_RE.test(key)) continue;
      const raw = storage.getItem(key);
      if (raw && raw.trim().length > 0) return true;
    }
  } catch {
  }
  return false;
}

export function shouldActivateSupabaseAuth(): boolean {
  return isSupabaseAuthActivated() || isAuthCallbackRoute() || hasStoredSupabaseAuthSession();
}

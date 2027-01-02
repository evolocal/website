"use client";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import {
  getSupabasePublicConfig,
  isSupabaseBrowserConfigured,
  notifySupabaseAuthActivated,
} from "@/lib/supabase-config";

export { getSupabasePublicConfig, isSupabaseBrowserConfigured };

let browserClient: SupabaseClient | null | undefined;

export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (browserClient !== undefined) {
    if (browserClient) {
      notifySupabaseAuthActivated();
    }
    return browserClient;
  }
  const config = getSupabasePublicConfig();
  if (!config) {
    browserClient = null;
    return null;
  }
  browserClient = createClient(config.url, config.publishableKey, {
    auth: {
      flowType: "pkce",
      detectSessionInUrl: true,
      persistSession: true,
      autoRefreshToken: true,
    },
  });
  notifySupabaseAuthActivated();
  return browserClient;
}

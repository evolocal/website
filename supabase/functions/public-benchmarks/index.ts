// Supabase Edge Function: public cached community benchmarks with strong ETag / 304 support.
// Deploy with: supabase functions deploy public-benchmarks --no-verify-jwt
// Strict anonymous public-only boundary: uses SUPABASE_ANON_KEY only and ignores Authorization/Cookie headers.

import { handlePublicBenchmarksRequest } from "./handler.ts";

Deno.serve((req: Request) =>
  handlePublicBenchmarksRequest(req, {
    supabaseUrl: Deno.env.get("SUPABASE_URL") ?? "",
    supabaseAnonKey: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
  }),
);

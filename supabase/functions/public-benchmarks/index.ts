import { handlePublicBenchmarksRequest } from "./handler.ts";

Deno.serve((req: Request) =>
  handlePublicBenchmarksRequest(req, {
    supabaseUrl: Deno.env.get("SUPABASE_URL") ?? "",
    supabaseAnonKey: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
  }),
);

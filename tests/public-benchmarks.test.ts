import { afterEach, expect, it, vi } from "vitest";

import { checkAmIAdmin } from "@/modules/admin/client-api";
import {
  fetchMySubmissions,
  fetchPublicBenchmarks,
  fetchPublicBenchmarkSvgs,
  fetchPublicUserSubmissions,
  resetPublicBenchmarksCacheForTests,
} from "@/modules/community/client-api";

afterEach(() => {
  resetPublicBenchmarksCacheForTests();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("keeps pelican submissions in the gallery and owner history, outside public benchmark rows and counts", async () => {
  const core = { id: 1, suite: "zh-core", speed_tps: 25 };
  const pelican = { id: 2, suite: "zh-svg-pelican", speed_tps: 30 };
  const artwork = { submission_id: pelican.id, suite: pelican.suite, case_id: "svg-pelican-01", svg: "<svg/>" };
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const filter = url.searchParams.get("suite");
    const source = url.pathname.endsWith("/public_benchmark_svgs") ? [artwork] : [core, pelican];
    const rows = source.filter(({ suite }) => filter !== `neq.${suite}`);
    return Response.json(rows, { headers: { "Content-Range": `0-${rows.length - 1}/${rows.length}` } });
  });

  expect(await fetchPublicBenchmarks()).toEqual({
    submissions: [core],
    submissionTotal: 1,
    aggregates: [core],
    aggregateTotal: 1,
  });
  expect(await fetchPublicUserSubmissions("alice")).toEqual([core]);
  expect(await fetchPublicBenchmarkSvgs(0, 23)).toEqual({ rows: [artwork], total: 1 });
  expect(await fetchMySubmissions()).toEqual([core, pelican]);
});

it("falls back to legacy SVG gallery columns when model identity columns are not yet migrated", async () => {
  const artwork = { submission_id: 2, case_id: "svg-pelican-01", svg: "<svg/>", artifact_id: "trunk40" };
  const selects: string[] = [];
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const select = url.searchParams.get("select") ?? "";
    selects.push(select);
    if (select.includes("model_title")) {
      return Response.json(
        { code: "42703", message: 'column public_benchmark_svgs.model_title does not exist' },
        { status: 400 },
      );
    }
    return Response.json([artwork], { headers: { "Content-Range": "0-0/1" } });
  });

  expect(await fetchPublicBenchmarkSvgs(0, 23)).toEqual({ rows: [artwork], total: 1 });
  expect(selects).toHaveLength(2);
  expect(selects[0]).toContain("model_title");
  expect(selects[1]).not.toContain("model_title");
});

it("falls back cleanly when migration 0011 category score columns are not yet deployed", async () => {
  const agg = { artifact_id: "qwen3-8b", suite: "zh-os-ops", median_tps: 55 };
  const sub = { id: 7, artifact_id: "qwen3-8b", suite: "zh-os-ops", speed_tps: 55 };
  const selectsByPath = new Map<string, string[]>();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const table = url.pathname.split("/").pop() ?? "";
    const select = url.searchParams.get("select") ?? "";
    selectsByPath.set(table, [...(selectsByPath.get(table) ?? []), select]);

    if (select.includes("median_category_pass_rates")) {
      return Response.json(
        { code: "42703", message: "column public_community_aggregates.median_category_pass_rates does not exist" },
        { status: 400 },
      );
    }
    if (select.includes("category_scores")) {
      return Response.json(
        { code: "42703", message: `column ${table}.category_scores does not exist` },
        { status: 400 },
      );
    }
    const rows = table === "public_community_aggregates" ? [agg] : [sub];
    return Response.json(rows, { headers: { "Content-Range": "0-0/1" } });
  });

  expect(await fetchPublicBenchmarks()).toEqual({
    aggregates: [agg],
    aggregateTotal: 1,
    submissions: [sub],
    submissionTotal: 1,
  });
  expect(await fetchPublicUserSubmissions("alice")).toEqual([sub]);
  expect(await fetchMySubmissions()).toEqual([sub]);

  expect(selectsByPath.get("public_community_aggregates")?.[0]).toContain("recommended_launch_config");
  expect(selectsByPath.get("public_community_aggregates")?.at(-1)).not.toContain("median_category_pass_rates");
  expect(selectsByPath.get("public_benchmark_submissions")?.[0]).toContain("launch_config");
  expect(selectsByPath.get("public_benchmark_submissions")?.at(-1)).not.toContain("category_scores");
  expect(selectsByPath.get("benchmark_submissions")?.[0]).toContain("launch_config");
  expect(selectsByPath.get("benchmark_submissions")?.at(-1)).not.toContain("category_scores");
});

it("logs structured warnings on Edge fallback and column downgrade, and errors on checkAmIAdmin RPC failure", async () => {
  const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
  const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "test-key");

  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname === "/functions/v1/public-benchmarks") {
      return new Response("upstream down", { status: 503 });
    }
    const select = url.searchParams.get("select") ?? "";
    if (select.includes("median_agent_metrics")) {
      return Response.json(
        { code: "42703", message: "column public_community_aggregates.median_agent_metrics does not exist" },
        { status: 400 },
      );
    }
    return Response.json([], { headers: { "Content-Range": "*/0" } });
  });

  await fetchPublicBenchmarks();
  const warns = warnSpy.mock.calls.map((c) => JSON.parse(String(c[0])) as Record<string, unknown>);
  expect(warns.some((w) => w.event === "public_benchmarks_edge_fallback" && w.status === 503)).toBe(true);
  expect(
    warns.some(
      (w) =>
        w.event === "community_column_fallback" &&
        w.source === "public_community_aggregates" &&
        w.from_index === 0 &&
        w.to_index === 1,
    ),
  ).toBe(true);

  const supabaseBrowser = await import("@/lib/supabase-browser");
  const fakeClient = {
    auth: { getSession: async () => ({ data: { session: { access_token: "tok" } } }) },
    rpc: async () => ({ data: null, error: { message: "rpc boom", code: "57014" } }),
  };
  vi.spyOn(supabaseBrowser, "getSupabaseBrowserClient").mockReturnValue(
    fakeClient as unknown as ReturnType<typeof supabaseBrowser.getSupabaseBrowserClient>,
  );

  expect(await checkAmIAdmin()).toBe(false);
  expect(errSpy).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(errSpy.mock.calls[0]![0]))).toMatchObject({
    level: "error",
    component: "admin:client-api",
    event: "admin_check_rpc_failed",
    error: { message: "rpc boom", code: "57014" },
  });
});

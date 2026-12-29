import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("jsr:@supabase/supabase-js@2", () => ({
  createClient: vi.fn(),
}));

import { Pagination } from "@/components/ui/pagination";
import { mergeGalleryCursorPage, type GalleryCursor, type GalleryState } from "@/modules/community/gallery-paging";
import {
  clampPage,
  compactPagination,
  pageRange,
  pagination,
  parseFeedFilters,
  parsePositiveId,
  parseSearchFilters,
  parseStrictPositiveInt,
  parseToolFilters,
} from "@/modules/content/filters";
import { queryStaticFeed } from "@/modules/static/client-query";
import type { StaticFeedRecord } from "@/modules/static/types";

import { handlePublicBenchmarksRequest } from "../supabase/functions/public-benchmarks/handler";

interface AdminHandlerResponse {
  status: number;
  body: Record<string, unknown>;
}

const catalogModulePath = "../supabase/functions/admin-api/handlers-catalog.ts";
const feedbackModulePath = "../supabase/functions/admin-api/handlers-feedback.ts";
const { handleCatalogAction } = (await import(catalogModulePath)) as {
  handleCatalogAction: (
    db: unknown,
    action: string,
    payload: Record<string, unknown>,
  ) => Promise<AdminHandlerResponse | null>;
};
const { handleFeedbackAction } = (await import(feedbackModulePath)) as {
  handleFeedbackAction: (
    db: unknown,
    admin: { githubLogin: string },
    action: string,
    payload: Record<string, unknown>,
    env: Record<string, string | undefined>,
  ) => Promise<AdminHandlerResponse | null>;
};

describe("fixed-slot pagination math & strict filter parsing", () => {
  it("keeps a constant 7-slot desktop layout and 5-slot mobile layout across every page", () => {
    for (const totalPages of [8, 10, 25, 100]) {
      for (let page = 1; page <= totalPages; page += 1) {
        const desktop = pagination(page, totalPages);
        const mobile = compactPagination(page, totalPages);
        expect(desktop, `desktop p=${page}/${totalPages}`).toHaveLength(7);
        expect(mobile, `mobile p=${page}/${totalPages}`).toHaveLength(5);
        expect(desktop[0]).toBe(1);
        expect(desktop.at(-1)).toBe(totalPages);
        expect(desktop).toContain(page);
        expect(mobile[0]).toBe(1);
        expect(mobile.at(-1)).toBe(totalPages);
        expect(mobile).toContain(page);
      }
    }
    expect(pagination(1, 1)).toEqual([]);
    expect(pagination(2, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(compactPagination(2, 5)).toEqual([1, 2, 3, 4, 5]);
  });

  it("parses omitted page params cleanly without throwing under Zod v4", () => {
    expect(parseToolFilters({})).toMatchObject({ q: "", sort: "recommended", page: 1 });
    expect(parseFeedFilters({})).toMatchObject({ sort: "latest", page: 1 });
    expect(parseSearchFilters({})).toMatchObject({ q: "", page: 1 });
  });

  it("computes /feed snapshotBefore from MAX(id) even when newest publishedAt has a smaller id", () => {
    const records: StaticFeedRecord[] = [
      {
        id: 1,
        sourceId: 1,
        sourceName: "Source",
        sourceTrust: "official",
        itemType: "release",
        title: "Newest by time, smallest id",
        titleZh: null,
        url: "https://example.com/1",
        excerpt: "Excerpt 1",
        summaryZh: null,
        author: null,
        publishedAt: "2026-12-20T12:00:00Z",
        score: 10,
        isFeatured: false,
        searchTitle: "newest",
        searchBody: "",
      },
      {
        id: 168,
        sourceId: 1,
        sourceName: "Source",
        sourceTrust: "official",
        itemType: "release",
        title: "Older by time, largest id",
        titleZh: null,
        url: "https://example.com/168",
        excerpt: "Excerpt 168",
        summaryZh: null,
        author: null,
        publishedAt: "2026-12-10T12:00:00Z",
        score: 5,
        isFeatured: false,
        searchTitle: "older",
        searchBody: "",
      },
    ];
    const page1 = queryStaticFeed(records, parseFeedFilters({}), 1);
    expect(page1.snapshotBefore).toBe(168);
    const page2 = queryStaticFeed(
      records,
      parseFeedFilters({ page: "2", before: String(page1.snapshotBefore) }),
      1,
    );
    expect(page2.total).toBe(2);
    expect(page2.items.map((item) => item.id)).toEqual([168]);
  });

  it("rejects non-integer floats and clamps out-of-range pages cleanly", () => {
    expect(parsePositiveId("10001")).toBe(10001);
    expect(parsePositiveId("79999")).toBe(79999);
    expect(parsePositiveId("99999999999999999999")).toBeUndefined();
    expect(parsePositiveId("0")).toBeUndefined();
    expect(parseStrictPositiveInt("10001")).toBe(10000);
    expect(parseStrictPositiveInt("2.5")).toBeUndefined();
    expect(parseStrictPositiveInt("0")).toBeUndefined();
    expect(parseStrictPositiveInt("-3")).toBeUndefined();
    expect(parseStrictPositiveInt("4")).toBe(4);
    expect(parseToolFilters({ page: "2.5", pageSize: "50" })).toMatchObject({
      page: 1,
      pageSize: 50,
    });
    expect(parseFeedFilters({ page: "3", before: "420", pageSize: "25" })).toMatchObject({
      page: 3,
      before: 420,
      pageSize: 25,
    });
    expect(clampPage(99, 88, 25)).toBe(4);
    expect(clampPage(99, 0, 25)).toBe(1);
    expect(pageRange(3, 25, 238)).toEqual({
      start: 51,
      end: 75,
      total: 238,
      page: 3,
      totalPages: 10,
    });
  });

  it("renders accessible nav landmark, range summary, aria-current, disabled ends, and module strip", () => {
    const html = renderToStaticMarkup(
      createElement(Pagination, {
        page: 1,
        totalPages: 10,
        total: 238,
        pageSize: 25,
        hrefFor: (p) => `/directory?page=${p}`,
        locale: "en",
      }),
    );
    const $ = load(html);
    expect($("nav[aria-label='Pagination']")).toHaveLength(1);
    expect($.text()).toContain("1–25 of 238");
    expect($("[aria-current='page']").first().text().trim()).toBe("1");
    expect($("[aria-label='Previous page'][aria-disabled='true']").length).toBeGreaterThanOrEqual(1);
    expect($("a[aria-label='Next page'][href='/directory?page=2']").length).toBeGreaterThanOrEqual(1);

    const moduleHtml = renderToStaticMarkup(
      createElement(Pagination, {
        page: 2,
        totalPages: 4,
        total: 88,
        pageSize: 25,
        variant: "module",
        onPageChange: () => {},
        locale: "zh",
      }),
    );
    const $m = load(moduleHtml);
    expect($m("nav").attr("class")).toContain("border-t");
    expect($m.text()).toContain("第 26–50 条，共 88 条");
  });
});

describe("mergeGalleryCursorPage keyset cursor stability", () => {
  interface Item {
    id: number;
    ts: string;
    caseId: string;
  }
  const keyOf = (item: Item) => `${item.id}:${item.caseId}`;
  const cursorOf = (item: Item): GalleryCursor => ({
    verifiedAt: item.ts,
    submissionId: item.id,
    caseId: item.caseId,
  });

  it("advances cursor across batches without losing rows or prematurely stalling", () => {
    const empty: GalleryState<Item> = { rows: [], total: null, done: false };
    const b1 = mergeGalleryCursorPage(
      empty,
      {
        rows: [
          { id: 10, ts: "2026-12-20T00:00:00Z", caseId: "a" },
          { id: 9, ts: "2026-12-19T00:00:00Z", caseId: "a" },
        ],
        total: 4,
        snapshotBefore: "2026-12-20T00:00:00Z",
      },
      2,
      keyOf,
      cursorOf,
    );
    expect(b1.addedCount).toBe(2);
    expect(b1.next.done).toBe(false);
    expect(b1.next.cursor).toEqual({
      verifiedAt: "2026-12-19T00:00:00Z",
      submissionId: 9,
      caseId: "a",
    });

    const b2 = mergeGalleryCursorPage(
      b1.next,
      {
        rows: [
          { id: 8, ts: "2026-12-18T00:00:00Z", caseId: "a" },
          { id: 7, ts: "2026-12-17T00:00:00Z", caseId: "a" },
        ],
        total: null,
        snapshotBefore: "2026-12-20T00:00:00Z",
      },
      2,
      keyOf,
      cursorOf,
    );
    expect(b2.addedCount).toBe(2);
    expect(b2.next.done).toBe(true);
    expect(b2.next.rows.map((r) => r.id)).toEqual([10, 9, 8, 7]);
  });
});

describe("server pagination & out-of-range clamping in public-benchmarks and admin-api", () => {
  it("clamps out-of-range page and pins snapshotBefore on public-benchmarks scope=submissions", async () => {
    const rows = Array.from({ length: 30 }, (_, idx) => ({
      id: 100 - idx,
      artifact_id: `model-${idx}`,
      verified_at: `2026-12-${String(30 - idx).padStart(2, "0")}T00:00:00Z`,
    }));
    const seenUrls: URL[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(String(input));
      seenUrls.push(url);
      const offset = Number(url.searchParams.get("offset") ?? "0");
      const limit = Number(url.searchParams.get("limit") ?? "25");
      if (offset >= rows.length) {
        return new Response(JSON.stringify({ code: "PGRST103", message: "Range not satisfiable" }), {
          status: 416,
          headers: { "content-range": `*/${rows.length}` },
        });
      }
      const slice = rows.slice(offset, offset + limit);
      return Response.json(slice, {
        headers: { "content-range": `${offset}-${offset + slice.length - 1}/${rows.length}` },
      });
    };

    const res = await handlePublicBenchmarksRequest(
      new Request("https://supabase.example.test/functions/v1/public-benchmarks?scope=submissions&page=9&page_size=25&q=model"),
      { supabaseUrl: "https://supabase.example.test", supabaseAnonKey: "anon", fetchImpl },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.page).toBe(2);
    expect(body.pageSize).toBe(25);
    expect(body.submissionTotal).toBe(30);
    expect(body.submissions).toHaveLength(5);
    expect(seenUrls[0]?.searchParams.get("or")).toContain("model_title.ilike");
  });

  it("clamps out-of-range PGRST103 in admin tools.list instead of returning HTTP 500", async () => {
    const allTools = Array.from({ length: 28 }, (_, i) => ({ id: i + 1, name: `Tool ${i + 1}`, slug: `tool-${i + 1}` }));
    const orders: string[] = [];
    const makeChain = () => {
      const chain = {
        eq: () => chain,
        or: () => chain,
        order(col: string) {
          orders.push(col);
          return chain;
        },
        async range(from: number, to: number) {
          if (from >= allTools.length) {
            return { data: null, count: null, error: { code: "PGRST103", message: "Range not satisfiable" } };
          }
          return { data: allTools.slice(from, to + 1), count: allTools.length, error: null };
        },
      };
      return chain;
    };
    const db = {
      from: () => ({ select: () => makeChain() }),
    };

    const res = await handleCatalogAction(db as never, "tools.list", { page: 99, pageSize: 25 });
    expect(res?.status).toBe(200);
    expect(res?.body.page).toBe(2);
    expect(res?.body.total).toBe(28);
    expect((res?.body.items as unknown[]).length).toBe(3);
    expect(orders).toContain("id");
  });

  it("returns filtered total, clamped page, and feedback.get in admin feedback handlers", async () => {
    const sampleRows = Array.from({ length: 30 }, (_, i) => ({
      id: 30 - i,
      user_id: "11111111-1111-1111-1111-111111111111",
      schema_version: "feedback-ticket.v1",
      source: "web",
      category: "bug",
      title: `Ticket ${30 - i}`,
      description: "Details",
      status: "open",
      error_code: "",
      app_version: "",
      os_platform: "",
      hardware_label: "",
      hardware_class: "",
      diagnostics: null,
      attachments: [],
      admin_reply: "",
      admin_replied_at: null,
      admin_replied_by: null,
      github_issue_repo: null,
      github_issue_number: null,
      github_issue_url: null,
      created_at: "2026-12-20T00:00:00.000Z",
      updated_at: "2026-12-20T00:00:00.000Z",
    }));
    const db = {
      from(table: string) {
        if (table === "user_profiles") {
          return {
            select: () => ({
              in: async () => ({
                data: [{ user_id: "11111111-1111-1111-1111-111111111111", github_login: "alice", avatar_url: "" }],
                error: null,
              }),
            }),
          };
        }
        const chain = {
          eq: (_c: string, v: unknown) => ({
            ...chain,
            maybeSingle: async () => ({ data: sampleRows.find((r) => r.id === v) ?? null, error: null }),
          }),
          ilike: () => chain,
          or: () => chain,
          order: () => chain,
          async range(from: number, to: number) {
            if (from >= sampleRows.length) {
              return { data: null, count: null, error: { code: "PGRST103", message: "Range not satisfiable" } };
            }
            return { data: sampleRows.slice(from, to + 1), count: sampleRows.length, error: null };
          },
        };
        return { select: () => chain };
      },
      async rpc() {
        return { data: { open: 30, investigating: 0, resolved: 0, closed: 0 }, error: null };
      },
    };

    const listRes = await handleFeedbackAction(
      db as never,
      { githubLogin: "boss" },
      "feedback.list",
      { status: "open", page: 9, pageSize: 25 },
      {},
    );
    expect(listRes?.status).toBe(200);
    expect(listRes?.body.total).toBe(30);
    expect(listRes?.body.page).toBe(2);
    expect((listRes?.body.items as unknown[]).length).toBe(5);

    const getRes = await handleFeedbackAction(
      db as never,
      { githubLogin: "boss" },
      "feedback.get",
      { id: 12 },
      {},
    );
    expect(getRes?.status).toBe(200);
    expect((getRes?.body.ticket as { id: number }).id).toBe(12);
  });
});

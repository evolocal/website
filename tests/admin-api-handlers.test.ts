import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("jsr:@supabase/supabase-js@2", () => ({
  createClient: vi.fn(),
}));

import {
  validateFeedItemEdit,
  validateSourceInput,
  validateToolInput,
} from "../supabase/functions/admin-api/helpers";

interface HandlerResponse {
  status: number;
  body: Record<string, unknown>;
}

interface VerifiedAdmin {
  userId: string;
  githubId: string;
  githubLogin: string;
  displayName: string;
  avatarUrl: string;
}

const handlersPath = "../supabase/functions/admin-api/handlers.ts";
const catalogPath = "../supabase/functions/admin-api/handlers-catalog.ts";

const { dispatchAdminAction } = (await import(handlersPath)) as {
  dispatchAdminAction: (
    db: unknown,
    admin: VerifiedAdmin,
    action: string,
    payload: Record<string, unknown>,
  ) => Promise<HandlerResponse>;
};
const { handleCatalogAction } = (await import(catalogPath)) as {
  handleCatalogAction: (
    db: unknown,
    action: string,
    payload: Record<string, unknown>,
  ) => Promise<HandlerResponse | null>;
};

const ADMIN: VerifiedAdmin = {
  userId: "11111111-1111-1111-1111-111111111111",
  githubId: "999",
  githubLogin: "boss",
  displayName: "Boss",
  avatarUrl: "",
};

const VALID_TOOL_DATA = {
  slug: "my-tool",
  name: "MyTool",
  tagline: "Run models locally on laptop",
  summary: "A".repeat(50),
  bestFor: "Local AI developers",
  highlights: ["Fast inference", "Simple CLI", "Open weights"],
  category: "inference",
  platforms: ["macos", "linux"],
  license: "MIT",
  isOpenSource: true,
  pricing: "open",
  hardware: "cpu",
  websiteUrl: "https://example.com",
};

const VALID_SOURCE_DATA = {
  name: "Test RSS",
  type: "rss",
  url: "https://example.com/feed.xml",
  trust: "community",
  minScore: 5,
  autoApprove: false,
  enabled: true,
};

function stubDenoEnv(envMap: Record<string, string | undefined>) {
  (globalThis as unknown as { Deno?: { env: { get: (k: string) => string | undefined } } }).Deno = {
    env: { get: (k: string) => envMap[k] },
  };
}

describe("admin-api handlers: bulk IDs, 0-row 404s, dashboard errors, and strict input validation", () => {
  const prevFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = prevFetch;
    stubDenoEnv({});
    vi.restoreAllMocks();
  });

  it("deduplicates bulk IDs before checking MAX_BULK_IDS and rejects invalid or >200 distinct IDs", async () => {
    stubDenoEnv({});
    let updatedIds: number[] = [];
    const db = {
      from(table: string) {
        if (table !== "feed_items") throw new Error(`unexpected table ${table}`);
        return {
          update: () => ({
            in: (_: string, ids: number[]) => ({
              select: async () => {
                updatedIds = ids;
                return { data: ids.map((id) => ({ id })), error: null };
              },
            }),
          }),
        };
      },
      rpc: async () => ({ data: null, error: null }),
    };

    const dupRes = await dispatchAdminAction(db as never, ADMIN, "queue.setStatus", {
      ids: [...Array(200).fill(1), 2, 3],
      status: "approved",
    });
    expect(dupRes.status).toBe(200);
    expect(updatedIds).toEqual([1, 2, 3]);

    const tooMany = await dispatchAdminAction(db as never, ADMIN, "queue.setStatus", {
      ids: Array.from({ length: 201 }, (_, i) => i + 1),
      status: "approved",
    });
    expect(tooMany.status).toBe(400);

    for (const badIds of [[1, "not-a-number"], [1, 0], [1, -5], [true], "1,2"]) {
      const badRes = await dispatchAdminAction(db as never, ADMIN, "queue.setStatus", {
        ids: badIds,
        status: "approved",
      });
      expect(badRes.status).toBe(400);
    }
  });

  it("returns 404 on 0-row mutations and never triggers GitHub deploy when 0 rows are approved", async () => {
    stubDenoEnv({
      GITHUB_DEPLOY_TOKEN: "ghp_deploy",
      GITHUB_DEPLOY_REPO: "evolocal/website",
    });
    let deployTriggered = false;
    globalThis.fetch = vi.fn(async () => {
      deployTriggered = true;
      return new Response(null, { status: 204 });
    }) as unknown as typeof fetch;

    const zeroRowDb = {
      from(table: string) {
        if (table === "feed_items") {
          return {
            update: () => ({
              in: () => ({ select: async () => ({ data: [], error: null }) }),
              eq: () => ({ select: async () => ({ data: [], error: null }) }),
            }),
            delete: () => ({
              eq: () => ({ select: async () => ({ data: [], error: null }) }),
            }),
          };
        }
        if (table === "user_profiles") {
          return {
            update: () => ({
              eq: () => ({ select: async () => ({ data: [], error: null }) }),
            }),
          };
        }
        throw new Error(`unexpected table ${table}`);
      },
      rpc: async () => ({ data: null, error: null }),
    };

    const statusRes = await dispatchAdminAction(zeroRowDb as never, ADMIN, "queue.setStatus", {
      ids: [999999],
      status: "approved",
    });
    expect(statusRes.status).toBe(404);

    const deployRes = await dispatchAdminAction(zeroRowDb as never, ADMIN, "queue.approveAndDeploy", {
      ids: [999999],
    });
    expect(deployRes.status).toBe(404);
    expect(deployTriggered).toBe(false);

    const deleteRes = await dispatchAdminAction(zeroRowDb as never, ADMIN, "queue.delete", {
      id: 999999,
    });
    expect(deleteRes.status).toBe(404);

    const trustRes = await dispatchAdminAction(zeroRowDb as never, ADMIN, "benchmarks.setTrustLevel", {
      userId: "non-existent-uuid",
      trustLevel: "blocked",
    });
    expect(trustRes.status).toBe(404);

    const noSelectZeroDb = {
      from(table: string) {
        if (table === "feed_items") {
          return { update: () => ({ in: async () => ({ data: [], error: null }) }) };
        }
        if (table === "user_profiles") {
          return { update: () => ({ eq: async () => ({ data: null, error: null }) }) };
        }
        throw new Error(`unexpected table ${table}`);
      },
      rpc: async () => ({ data: null, error: null }),
    };
    const noSelectDeploy = await dispatchAdminAction(noSelectZeroDb as never, ADMIN, "queue.approveAndDeploy", {
      ids: [999999],
    });
    expect(noSelectDeploy.status).toBe(404);
    expect(deployTriggered).toBe(false);
    const noSelectTrust = await dispatchAdminAction(noSelectZeroDb as never, ADMIN, "benchmarks.setTrustLevel", {
      userId: "non-existent-uuid",
      trustLevel: "blocked",
    });
    expect(noSelectTrust.status).toBe(404);
  });

  it("returns 404 on 0-row catalog mutations, blocks seed_managed tools with 409, and rejects non-boolean toggle flags", async () => {
    const makeCatalogDb = (
      affectedRows: Array<{ id: number; seed_managed?: boolean }>,
      slugMatches: Array<{ id: number; seed_managed?: boolean }> = [],
    ) => ({
      from(table: string) {
        if (table === "tools" || table === "sources") {
          return {
            select: () => ({
              eq: (col: string) => ({
                limit: async () => ({
                  data: col === "id" ? affectedRows : slugMatches,
                  error: null,
                }),
              }),
            }),
            update: () => ({
              eq: () => ({ select: async () => ({ data: affectedRows, error: null }) }),
            }),
            delete: () => ({
              eq: () => ({ select: async () => ({ data: affectedRows, error: null }) }),
            }),
          };
        }
        throw new Error(`unexpected table ${table}`);
      },
    });

    const zeroDb = makeCatalogDb([]);
    expect((await handleCatalogAction(zeroDb as never, "tools.update", { id: 99, data: VALID_TOOL_DATA }))?.status).toBe(404);
    expect((await handleCatalogAction(zeroDb as never, "tools.setPublished", { id: 99, published: false }))?.status).toBe(404);
    expect((await handleCatalogAction(zeroDb as never, "tools.delete", { id: 99 }))?.status).toBe(404);
    expect((await handleCatalogAction(zeroDb as never, "sources.update", { id: 99, data: VALID_SOURCE_DATA }))?.status).toBe(404);
    expect((await handleCatalogAction(zeroDb as never, "sources.setEnabled", { id: 99, enabled: false }))?.status).toBe(404);
    expect((await handleCatalogAction(zeroDb as never, "sources.setAutoApprove", { id: 99, autoApprove: true }))?.status).toBe(404);
    expect((await handleCatalogAction(zeroDb as never, "sources.delete", { id: 99 }))?.status).toBe(404);

    const seedManagedDb = makeCatalogDb([{ id: 7, seed_managed: true }], [{ id: 7, seed_managed: true }]);
    expect(await handleCatalogAction(seedManagedDb as never, "tools.create", { data: VALID_TOOL_DATA })).toMatchObject({
      status: 409,
      body: { error: "seed_managed_tool" },
    });
    expect(await handleCatalogAction(seedManagedDb as never, "tools.update", { id: 7, data: VALID_TOOL_DATA })).toMatchObject({
      status: 409,
      body: { error: "seed_managed_tool" },
    });
    expect(await handleCatalogAction(seedManagedDb as never, "tools.setPublished", { id: 7, published: false })).toMatchObject({
      status: 409,
      body: { error: "seed_managed_tool" },
    });
    expect(await handleCatalogAction(seedManagedDb as never, "tools.delete", { id: 7 })).toMatchObject({
      status: 409,
      body: { error: "seed_managed_tool" },
    });

    const okDb = makeCatalogDb([{ id: 1, seed_managed: false }]);
    expect((await handleCatalogAction(okDb as never, "tools.setPublished", { id: 1, published: "false" }))?.status).toBe(400);
    expect((await handleCatalogAction(okDb as never, "sources.setEnabled", { id: 1, enabled: "false" }))?.status).toBe(400);
    expect((await handleCatalogAction(okDb as never, "sources.setAutoApprove", { id: 1, autoApprove: "false" }))?.status).toBe(400);

    expect((await handleCatalogAction(okDb as never, "tools.setPublished", { id: 1, published: false }))).toEqual({
      status: 200,
      body: { published: false },
    });
    expect((await handleCatalogAction(okDb as never, "sources.delete", { id: 1 }))).toEqual({
      status: 200,
      body: { deleted: true },
    });
  });

  it("surfaces admin_feedback_counts RPC error in dashboard.get instead of returning 200 with zeroed counts", async () => {
    stubDenoEnv({});
    const db = {
      from(table: string) {
        if (table === "ingest_runs") {
          return { select: () => ({ order: () => ({ limit: async () => ({ data: [], error: null }) }) }) };
        }
        throw new Error(`unexpected table ${table}`);
      },
      async rpc(fn: string) {
        if (fn === "admin_feedback_counts") return { data: null, error: { message: "permission denied" } };
        if (fn === "admin_list_queue_items") return { data: { items: [], total: 0 }, error: null };
        return { data: { pending: 1, approved: 0, rejected: 0, archived: 0 }, error: null };
      },
    };

    const res = await dispatchAdminAction(db as never, ADMIN, "dashboard.get", {});
    expect(res.status).toBe(500);
    expect(res.body.error).toBe("permission denied");
  });

  it("rejects non-boolean enabled in admins.toggle and forceDeploy in workflows.triggerIngest", async () => {
    stubDenoEnv({});
    const db = {
      from(table: string) {
        if (table === "admin_github_accounts") {
          return {
            select: () => ({
              eq: () => ({ maybeSingle: async () => ({ data: { id: 2, github_id: "888" }, error: null }) }),
            }),
            update: () => ({
              eq: () => ({ select: async () => ({ data: [{ id: 2 }], error: null }) }),
            }),
          };
        }
        throw new Error(`unexpected table ${table}`);
      },
      rpc: async () => ({ data: null, error: null }),
    };

    const badToggle = await dispatchAdminAction(db as never, ADMIN, "admins.toggle", {
      id: 2,
      enabled: "false",
    });
    expect(badToggle.status).toBe(400);

    const okToggle = await dispatchAdminAction(db as never, ADMIN, "admins.toggle", {
      id: 2,
      enabled: false,
    });
    expect(okToggle).toEqual({ status: 200, body: { enabled: false } });

    const badForceDeploy = await dispatchAdminAction(db as never, ADMIN, "workflows.triggerIngest", {
      forceDeploy: "false",
    });
    expect(badForceDeploy.status).toBe(400);
  });

  it("enforces strict boolean, numeric minScore, and platform validation in helpers.ts", () => {
    for (const badMinScore of ["   ", false, true, [], [5], {}, "1e1", "0x10", "-1", "21", 1.5]) {
      const res = validateSourceInput({ ...VALID_SOURCE_DATA, minScore: badMinScore });
      expect(res.ok, `minScore=${JSON.stringify(badMinScore)}`).toBe(false);
      if (!res.ok) expect(res.fieldErrors.minScore).toEqual(["最低分数阈值需为 0～20 的整数"]);
    }

    for (const badBool of ["false", "true", 0, 1, null]) {
      const srcRes = validateSourceInput({ ...VALID_SOURCE_DATA, autoApprove: badBool, enabled: badBool });
      expect(srcRes.ok).toBe(false);
      if (!srcRes.ok) {
        expect(srcRes.fieldErrors.autoApprove).toEqual(["必须为布尔值"]);
        expect(srcRes.fieldErrors.enabled).toEqual(["必须为布尔值"]);
      }

      const toolRes = validateToolInput({
        ...VALID_TOOL_DATA,
        isOpenSource: badBool,
        featured: badBool,
        published: badBool,
      });
      expect(toolRes.ok).toBe(false);
      if (!toolRes.ok) {
        expect(toolRes.fieldErrors.isOpenSource).toEqual(["必须为布尔值"]);
        expect(toolRes.fieldErrors.featured).toEqual(["必须为布尔值"]);
        expect(toolRes.fieldErrors.published).toEqual(["必须为布尔值"]);
      }

      const feedRes = validateFeedItemEdit({
        url: "https://example.com/post",
        itemType: "blog",
        isFeatured: badBool,
      });
      expect(feedRes.ok).toBe(false);
      if (!feedRes.ok) expect(feedRes.fieldErrors.isFeatured).toEqual(["必须为布尔值"]);
    }

    for (const badPlatforms of [["macos", "typo-os"], ["macos", 123], ["macos", ""], []]) {
      const res = validateToolInput({ ...VALID_TOOL_DATA, platforms: badPlatforms });
      expect(res.ok, `platforms=${JSON.stringify(badPlatforms)}`).toBe(false);
      if (!res.ok) expect(res.fieldErrors.platforms).toEqual([expect.stringMatching(/运行平台/)]);
    }

    expect(validateSourceInput({ ...VALID_SOURCE_DATA, minScore: "" })).toMatchObject({
      ok: true,
      data: { minScore: null },
    });
    expect(validateSourceInput({ ...VALID_SOURCE_DATA, minScore: "12" })).toMatchObject({
      ok: true,
      data: { minScore: 12 },
    });
    expect(validateSourceInput({ ...VALID_SOURCE_DATA, minScore: " 12 " })).toMatchObject({
      ok: true,
      data: { minScore: 12 },
    });
    expect(validateToolInput(VALID_TOOL_DATA)).toMatchObject({
      ok: true,
      data: { platforms: ["macos", "linux"], isOpenSource: true },
    });
  });

  it("enriches benchmarks.list with launch_config and propagates lookup failures as 500", async () => {
    const makeDb = (lookupError: { message: string } | null) => ({
      rpc: async (name: string) => {
        if (name === "admin_benchmark_counts") {
          return { data: { pending: 1, approved: 0, rejected: 0, withdrawn: 0 }, error: null };
        }
        if (name === "admin_list_benchmark_submissions_paged") {
          return { data: { items: [{ id: 77, artifact_id: "m-ovr" }], total: 1, page: 1 }, error: null };
        }
        return { data: null, error: null };
      },
      from: (table: string) => {
        if (table !== "benchmark_submissions") throw new Error(`unexpected table ${table}`);
        return {
          select: () => ({
            in: async () =>
              lookupError
                ? { data: null, error: lookupError }
                : { data: [{ id: 77, launch_config: { memory_override: true } }], error: null },
          }),
        };
      },
    });

    const okRes = await dispatchAdminAction(makeDb(null) as never, ADMIN, "benchmarks.list", {
      status: "pending",
      page: 1,
      pageSize: 20,
    });
    expect(okRes.status).toBe(200);
    expect((okRes.body.items as Array<Record<string, unknown>>)[0]?.launch_config).toEqual({
      memory_override: true,
    });

    const errRes = await dispatchAdminAction(
      makeDb({ message: "statement timeout" }) as never,
      ADMIN,
      "benchmarks.list",
      { status: "pending", page: 1, pageSize: 20 },
    );
    expect(errRes.status).toBe(500);
    expect(errRes.body.error).toContain("statement timeout");
  });
});

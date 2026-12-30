import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

import {
  TOOL_CATEGORY_META,
  executeMutationReturningCount,
  repoFullNameOf,
  toSearchField,
  validateSourceInput,
  validateToolInput,
} from "./helpers.ts";

export interface HandlerResponse {
  status: number;
  body: Record<string, unknown>;
}

const ok = (body: Record<string, unknown>, status = 200): HandlerResponse => ({ status, body });
const fail = (error: string, status = 400, extra?: Record<string, unknown>): HandlerResponse => ({
  status,
  body: { error, ...(extra ?? {}) },
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parsePosInt(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^[1-9]\d*$/.test(trimmed)) return null;
    const n = Number(trimmed);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  return null;
}

function isRangeOutOfBounds(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = "code" in err ? String(err.code ?? "") : "";
  const message = "message" in err ? String(err.message ?? "") : "";
  return code === "PGRST103" || /range not satisfiable/i.test(message);
}

function quoteFilter(v: string): string {
  return `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

const SEED_MANAGED_TOOL_MESSAGE =
  "Seeded tools are managed via content/seed/tools/*.json in Git.";

function seedManagedToolFail(withSlugError = false): HandlerResponse {
  return fail("seed_managed_tool", 409, {
    message: SEED_MANAGED_TOOL_MESSAGE,
    ...(withSlugError
      ? { fieldErrors: { slug: ["该 slug 为 Git 种子工具，请修改 content/seed/tools/*.json"] } }
      : {}),
  });
}

async function fetchToolSeedState(
  db: SupabaseClient,
  id: number,
): Promise<{ found: false; error?: string } | { found: true; seedManaged: boolean }> {
  const { data, error } = await db.from("tools").select("id, seed_managed").eq("id", id).limit(1);
  if (error) return { found: false, error: error.message };
  const row = data?.[0];
  if (!row) return { found: false };
  return { found: true, seedManaged: row.seed_managed === true };
}

export async function handleCatalogAction(
  db: SupabaseClient,
  action: string,
  payload: Record<string, unknown>,
): Promise<HandlerResponse | null> {
  switch (action) {
    case "tools.list": {
      const requestedPage = Math.max(1, parsePosInt(payload.page) ?? 1);
      const pageSize = Math.min(Math.max(parsePosInt(payload.pageSize) ?? 25, 1), 100);
      const category = typeof payload.category === "string" ? payload.category.trim() : "";
      const q = typeof payload.q === "string" ? payload.q.trim() : "";

      const buildQuery = () => {
        let query = db
          .from("tools")
          .select("id, slug, name, tagline, category, published, featured, seed_managed, stars, verified_at, updated_at", {
            count: "exact",
          });
        if (category && Object.prototype.hasOwnProperty.call(TOOL_CATEGORY_META, category)) {
          query = query.eq("category", category);
        }
        if (q) {
          const escaped = q.replace(/[\\%_]/g, "\\$&");
          const pattern = quoteFilter(`%${escaped}%`);
          query = query.or(`name.ilike.${pattern},slug.ilike.${pattern}`);
        }
        return query
          .order("featured", { ascending: false })
          .order("stars", { ascending: false, nullsFirst: false })
          .order("name", { ascending: true })
          .order("id", { ascending: true });
      };

      const from = (requestedPage - 1) * pageSize;
      const first = await buildQuery().range(from, from + pageSize - 1);
      let data = first.data ?? [];
      let total = first.count ?? data.length;
      let resolvedPage = requestedPage;

      if (first.error && isRangeOutOfBounds(first.error)) {
        const probe = await buildQuery().range(0, 0);
        if (probe.error && !isRangeOutOfBounds(probe.error)) {
          return fail(probe.error.message, 500);
        }
        total = probe.count ?? 0;
        resolvedPage = Math.max(1, Math.ceil(total / pageSize));
        if (total > 0) {
          const retryFrom = (resolvedPage - 1) * pageSize;
          const retry = await buildQuery().range(retryFrom, retryFrom + pageSize - 1);
          if (retry.error) return fail(retry.error.message, 500);
          data = retry.data ?? [];
          if (typeof retry.count === "number") total = retry.count;
        } else {
          data = [];
        }
      } else if (first.error) {
        return fail(first.error.message, 500);
      } else if (total > 0 && from >= total) {
        resolvedPage = Math.max(1, Math.ceil(total / pageSize));
        const retryFrom = (resolvedPage - 1) * pageSize;
        const retry = await buildQuery().range(retryFrom, retryFrom + pageSize - 1);
        if (retry.error) return fail(retry.error.message, 500);
        data = retry.data ?? [];
        if (typeof retry.count === "number") total = retry.count;
      } else if (total === 0) {
        resolvedPage = 1;
      }

      return ok({ items: data, total, page: resolvedPage, pageSize });
    }

    case "tools.get": {
      const id = parsePosInt(payload.id);
      if (!id) return fail("无效的工具 ID", 400);
      const { data, error } = await db.from("tools").select("*").eq("id", id).maybeSingle();
      if (error) return fail(error.message, 500);
      if (!data) return fail("工具不存在", 404);
      return ok({ tool: data });
    }

    case "tools.create": {
      const parsed = validateToolInput(payload.data);
      if (!parsed.ok) return fail(parsed.error, 400, { fieldErrors: parsed.fieldErrors });
      const input = parsed.data;

      const { data: taken, error: takenErr } = await db
        .from("tools")
        .select("id, seed_managed")
        .eq("slug", input.slug)
        .limit(1);
      if (takenErr) return fail(takenErr.message, 500);
      if (taken && taken.length > 0) {
        if (taken[0]?.seed_managed === true) return seedManagedToolFail(true);
        return fail("保存失败", 409, { fieldErrors: { slug: ["这个 slug 已经被另一个条目占用了"] } });
      }

      const cat = TOOL_CATEGORY_META[input.category];
      const now = new Date().toISOString();
      const { data: created, error } = await db
        .from("tools")
        .insert({
          slug: input.slug,
          name: input.name,
          tagline: input.tagline,
          summary: input.summary,
          best_for: input.bestFor,
          highlights: input.highlights,
          category: input.category,
          platforms: input.platforms,
          license: input.license,
          is_open_source: input.isOpenSource,
          pricing: input.pricing,
          hardware: input.hardware,
          hardware_note: input.hardwareNote,
          website_url: input.websiteUrl,
          repo_url: input.repoUrl,
          repo_full_name: repoFullNameOf(input.repoUrl),
          docs_url: input.docsUrl,
          featured: input.featured,
          published: input.published,
          verified_at: now,
          updated_at: now,
          search_title: toSearchField(input.name, input.tagline),
          search_body: toSearchField(
            input.summary,
            input.bestFor,
            ...input.highlights,
            input.hardwareNote,
            input.license,
            cat?.label,
            cat?.en,
          ),
        })
        .select("id")
        .single();

      if (error) {
        if (error.code === "23505") {
          return fail("保存失败", 409, { fieldErrors: { slug: ["这个 slug 已经被另一个条目占用了"] } });
        }
        return fail(error.message, 500);
      }
      return ok({ id: created.id, message: "已创建工具。" }, 201);
    }

    case "tools.update": {
      const id = parsePosInt(payload.id);
      if (!id) return fail("无效的工具 ID", 400);
      const parsed = validateToolInput(payload.data);
      if (!parsed.ok) return fail(parsed.error, 400, { fieldErrors: parsed.fieldErrors });
      const input = parsed.data;

      const target = await fetchToolSeedState(db, id);
      if (!target.found) return target.error ? fail(target.error, 500) : fail("工具不存在", 404);
      if (target.seedManaged) return seedManagedToolFail();

      const { data: clash, error: clashErr } = await db
        .from("tools")
        .select("id, seed_managed")
        .eq("slug", input.slug)
        .limit(2);
      if (clashErr) return fail(clashErr.message, 500);
      const conflicting = clash?.find((row) => row.id !== id);
      if (conflicting) {
        if (conflicting.seed_managed === true) return seedManagedToolFail(true);
        return fail("保存失败", 409, { fieldErrors: { slug: ["这个 slug 已经被另一个条目占用了"] } });
      }

      const cat = TOOL_CATEGORY_META[input.category];
      const now = new Date().toISOString();
      const { count, error } = await executeMutationReturningCount(
        db
          .from("tools")
          .update({
            slug: input.slug,
            name: input.name,
            tagline: input.tagline,
            summary: input.summary,
            best_for: input.bestFor,
            highlights: input.highlights,
            category: input.category,
            platforms: input.platforms,
            license: input.license,
            is_open_source: input.isOpenSource,
            pricing: input.pricing,
            hardware: input.hardware,
            hardware_note: input.hardwareNote,
            website_url: input.websiteUrl,
            repo_url: input.repoUrl,
            repo_full_name: repoFullNameOf(input.repoUrl),
            docs_url: input.docsUrl,
            featured: input.featured,
            published: input.published,
            verified_at: now,
            updated_at: now,
            search_title: toSearchField(input.name, input.tagline),
            search_body: toSearchField(
              input.summary,
              input.bestFor,
              ...input.highlights,
              input.hardwareNote,
              input.license,
              cat?.label,
              cat?.en,
            ),
          })
          .eq("id", id),
        "id",
      );

      if (error) {
        if (error.code === "23505") {
          return fail("保存失败", 409, { fieldErrors: { slug: ["这个 slug 已经被另一个条目占用了"] } });
        }
        return fail(error.message, 500);
      }
      if (count === 0) return fail("工具不存在", 404);
      return ok({ message: "已保存。" });
    }

    case "tools.setPublished": {
      const id = parsePosInt(payload.id);
      if (!id) return fail("无效的工具 ID", 400);
      if (typeof payload.published !== "boolean") return fail("published 必须为布尔值。", 400);
      const target = await fetchToolSeedState(db, id);
      if (!target.found) return target.error ? fail(target.error, 500) : fail("工具不存在", 404);
      if (target.seedManaged) return seedManagedToolFail();
      const published = payload.published;
      const { count, error } = await executeMutationReturningCount(
        db
          .from("tools")
          .update({ published, updated_at: new Date().toISOString() })
          .eq("id", id),
        "id",
      );
      if (error) return fail(error.message, 500);
      if (count === 0) return fail("工具不存在", 404);
      return ok({ published });
    }

    case "tools.delete": {
      const id = parsePosInt(payload.id);
      if (!id) return fail("无效的工具 ID", 400);
      const target = await fetchToolSeedState(db, id);
      if (!target.found) return target.error ? fail(target.error, 500) : fail("工具不存在", 404);
      if (target.seedManaged) return seedManagedToolFail();
      const { count, error } = await executeMutationReturningCount(
        db.from("tools").delete().eq("id", id),
        "id",
      );
      if (error) return fail(error.message, 500);
      if (count === 0) return fail("工具不存在", 404);
      return ok({ deleted: true });
    }

    case "sources.list": {
      const { data, error } = await db.from("sources").select("*").order("id", { ascending: true });
      if (error) return fail(error.message, 500);
      return ok({ items: data ?? [] });
    }

    case "sources.get": {
      const id = parsePosInt(payload.id);
      if (!id) return fail("无效的来源 ID", 400);
      const [sourceRes, countsRes] = await Promise.all([
        db.from("sources").select("*").eq("id", id).maybeSingle(),
        db.rpc("admin_source_feed_counts", { p_source_id: id }),
      ]);
      if (sourceRes.error) return fail(sourceRes.error.message, 500);
      if (!sourceRes.data) return fail("来源不存在", 404);
      if (countsRes.error || !isRecord(countsRes.data)) {
        return fail(countsRes.error?.message || "无法读取来源关联动态数量，请重试。", 500);
      }
      return ok({
        source: sourceRes.data,
        feedCounts: {
          total: Number(countsRes.data.total ?? 0),
          approved: Number(countsRes.data.approved ?? 0),
        },
      });
    }

    case "sources.create": {
      const parsed = validateSourceInput(payload.data);
      if (!parsed.ok) return fail(parsed.error, 400, { fieldErrors: parsed.fieldErrors });
      const input = parsed.data;
      const { data: created, error } = await db
        .from("sources")
        .insert({
          name: input.name,
          type: input.type,
          url: input.url,
          query: input.query,
          home_url: input.homeUrl,
          trust: input.trust,
          auto_approve: input.autoApprove,
          enabled: input.enabled,
          min_score: input.minScore,
          note: input.note,
        })
        .select("id")
        .single();
      if (error) return fail(error.message, 500);
      return ok({ id: created.id, message: "已添加来源。" }, 201);
    }

    case "sources.update": {
      const id = parsePosInt(payload.id);
      if (!id) return fail("无效的来源 ID", 400);
      const parsed = validateSourceInput(payload.data);
      if (!parsed.ok) return fail(parsed.error, 400, { fieldErrors: parsed.fieldErrors });
      const input = parsed.data;
      const { count, error } = await executeMutationReturningCount(
        db
          .from("sources")
          .update({
            name: input.name,
            type: input.type,
            url: input.url,
            query: input.query,
            home_url: input.homeUrl,
            trust: input.trust,
            auto_approve: input.autoApprove,
            enabled: input.enabled,
            min_score: input.minScore,
            note: input.note,
            updated_at: new Date().toISOString(),
          })
          .eq("id", id),
        "id",
      );
      if (error) return fail(error.message, 500);
      if (count === 0) return fail("来源不存在", 404);
      return ok({ message: "已保存。" });
    }

    case "sources.setEnabled": {
      const id = parsePosInt(payload.id);
      if (!id) return fail("无效的来源 ID", 400);
      if (typeof payload.enabled !== "boolean") return fail("enabled 必须为布尔值。", 400);
      const enabled = payload.enabled;
      const { count, error } = await executeMutationReturningCount(
        db
          .from("sources")
          .update({ enabled, updated_at: new Date().toISOString() })
          .eq("id", id),
        "id",
      );
      if (error) return fail(error.message, 500);
      if (count === 0) return fail("来源不存在", 404);
      return ok({ enabled });
    }

    case "sources.setAutoApprove": {
      const id = parsePosInt(payload.id);
      if (!id) return fail("无效的来源 ID", 400);
      if (typeof payload.autoApprove !== "boolean") return fail("autoApprove 必须为布尔值。", 400);
      const autoApprove = payload.autoApprove;
      const { count, error } = await executeMutationReturningCount(
        db
          .from("sources")
          .update({ auto_approve: autoApprove, updated_at: new Date().toISOString() })
          .eq("id", id),
        "id",
      );
      if (error) return fail(error.message, 500);
      if (count === 0) return fail("来源不存在", 404);
      return ok({ autoApprove });
    }

    case "sources.delete": {
      const id = parsePosInt(payload.id);
      if (!id) return fail("无效的来源 ID", 400);
      const { count, error } = await executeMutationReturningCount(
        db.from("sources").delete().eq("id", id),
        "id",
      );
      if (error) return fail(error.message, 500);
      if (count === 0) return fail("来源不存在", 404);
      return ok({ deleted: true });
    }

    default:
      return null;
  }
}

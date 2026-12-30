import type { LoadedSeedBundle, SeedOptions } from "./seed-runner";

function containsNul(value: unknown): boolean {
  if (typeof value === "string") return value.includes("\u0000");
  if (Array.isArray(value)) return value.some(containsNul);
  if (value && typeof value === "object") return Object.values(value).some(containsNul);
  return false;
}

function pgText(value: string | null | undefined): string {
  if (value === null || value === undefined) return "NULL";
  if (value.includes("\u0000")) {
    throw new Error("SQL 文本字段包含非法 NUL (\\u0000) 字节");
  }
  if (/[\r\n\\]/.test(value)) {
    const escaped = value
      .replaceAll("\\", "\\\\")
      .replaceAll("'", "''")
      .replaceAll("\r", "\\r")
      .replaceAll("\n", "\\n");
    return `E'${escaped}'`;
  }
  return `'${value.replaceAll("'", "''")}'`;
}

function pgBool(value: boolean | undefined, fallback = false): string {
  return (value ?? fallback) ? "TRUE" : "FALSE";
}

function pgInt(value: number | null | undefined): string {
  if (value === null || value === undefined) return "NULL";
  if (!Number.isSafeInteger(value)) {
    throw new Error(`SQL 整数字段非法: ${String(value)}`);
  }
  return String(value);
}

function pgJsonb(value: unknown): string {
  const normalized = value ?? [];
  if (containsNul(normalized)) {
    throw new Error("SQL JSONB 字段包含非法 NUL (\\u0000) 字节");
  }
  return `${pgText(JSON.stringify(normalized))}::jsonb`;
}

function pgTimestamptz(value: Date | null | undefined, fallback = "NULL"): string {
  if (!value) return fallback;
  return `${pgText(value.toISOString())}::timestamptz`;
}

export function renderSeedPreviewSql(
  bundle: LoadedSeedBundle,
  options: Pick<SeedOptions, "prune">,
): string {
  const seedToolsBody =
    bundle.tools.length > 0
      ? ["  VALUES", bundle.tools.map((tool) => `  (${pgText(tool.slug)})`).join(",\n")].join("\n")
      : "  SELECT NULL::text WHERE FALSE";
  const pruneSelect = options.prune
    ? [
        "UNION ALL",
        "SELECT 'tools' AS target, 'prune' AS action, t.slug",
        'FROM "tools" t',
        "LEFT JOIN seed_tools s ON s.slug = t.slug",
        "WHERE s.slug IS NULL",
      ].join("\n")
    : "";

  return [
    "-- 只读预演 SQL：通过 `npx supabase db query --remote --read-only -f <file>` 执行",
    "WITH seed_tools(slug) AS (",
    seedToolsBody,
    ")",
    "SELECT 'tools' AS target, 'add' AS action, s.slug",
    "FROM seed_tools s",
    'LEFT JOIN "tools" t ON t.slug = s.slug',
    "WHERE t.slug IS NULL",
    pruneSelect,
    "ORDER BY target, action, slug;",
    "",
  ]
    .filter((line) => line !== "")
    .join("\n") + "\n";
}

export function renderSeedApplySql(
  bundle: LoadedSeedBundle,
  options: Pick<SeedOptions, "update" | "prune">,
): string {
  if (options.prune && bundle.tools.length === 0) {
    throw new Error("拒绝生成 --prune SQL：种子工具列表为空，防止误清整表。");
  }

  const lines: string[] = [
    "-- 单事务原子同步 SQL：通过 `npx supabase db query --remote -f <file>` 执行",
    "BEGIN;",
    "SET LOCAL statement_timeout = '30s';",
    "SET LOCAL lock_timeout = '10s';",
    "",
  ];

  for (const source of bundle.sources) {
    lines.push(
      'INSERT INTO "sources" ("name", "type", "url", "query", "home_url", "trust", "auto_approve", "min_score", "note")',
      `SELECT ${pgText(source.name)}, ${pgText(source.type)}, ${pgText(source.url)}, ${pgText(source.query)}, ${pgText(source.homeUrl)}, ${pgText(source.trust)}, ${pgBool(source.autoApprove)}, ${pgInt(source.minScore)}, ${pgText(source.note)}`,
      'WHERE NOT EXISTS (SELECT 1 FROM "sources" s WHERE s."type" = ' +
        `${pgText(source.type)} AND COALESCE(s."url", '') = ${pgText(source.url ?? "")} AND COALESCE(s."query", '') = ${pgText(source.query ?? "")});`,
    );
  }
  lines.push("");

  if (bundle.tools.length > 0) {
    const toolRows = bundle.tools
      .map(
        (tool) =>
          `  (${pgText(tool.slug)}, ${pgText(tool.name)}, ${pgText(tool.tagline)}, ${pgText(tool.summary)}, ${pgText(tool.bestFor)}, ` +
          `${pgJsonb(tool.highlights)}, ${pgText(tool.category)}, ${pgJsonb(tool.platforms)}, ${pgText(tool.license)}, ` +
          `${pgBool(tool.isOpenSource)}, ${pgText(tool.pricing)}, ${pgText(tool.hardware)}, ${pgText(tool.hardwareNote)}, ` +
          `${pgText(tool.websiteUrl)}, ${pgText(tool.repoUrl)}, ${pgText(tool.repoFullName)}, ${pgText(tool.docsUrl)}, ` +
          `${pgBool(tool.featured)}, ${pgBool(tool.published, true)}, ${pgBool(tool.seedManaged, true)}, ` +
          `${pgTimestamptz(tool.verifiedAt)}, ${pgText(tool.searchTitle)}, ${pgText(tool.searchBody)}, ${pgTimestamptz(tool.updatedAt, "NOW()")})`,
      )
      .join(",\n");

    lines.push(
      'INSERT INTO "tools" ("slug", "name", "tagline", "summary", "best_for", "highlights", "category", "platforms", "license", "is_open_source", "pricing", "hardware", "hardware_note", "website_url", "repo_url", "repo_full_name", "docs_url", "featured", "published", "seed_managed", "verified_at", "search_title", "search_body", "updated_at")',
      "VALUES",
      toolRows,
      options.update
        ? [
            'ON CONFLICT ("slug") DO UPDATE SET',
            '  "name" = EXCLUDED."name",',
            '  "tagline" = EXCLUDED."tagline",',
            '  "summary" = EXCLUDED."summary",',
            '  "best_for" = EXCLUDED."best_for",',
            '  "highlights" = EXCLUDED."highlights",',
            '  "category" = EXCLUDED."category",',
            '  "platforms" = EXCLUDED."platforms",',
            '  "license" = EXCLUDED."license",',
            '  "is_open_source" = EXCLUDED."is_open_source",',
            '  "pricing" = EXCLUDED."pricing",',
            '  "hardware" = EXCLUDED."hardware",',
            '  "hardware_note" = EXCLUDED."hardware_note",',
            '  "website_url" = EXCLUDED."website_url",',
            '  "repo_url" = EXCLUDED."repo_url",',
            '  "repo_full_name" = EXCLUDED."repo_full_name",',
            '  "docs_url" = EXCLUDED."docs_url",',
            '  "featured" = EXCLUDED."featured",',
            '  "published" = EXCLUDED."published",',
            '  "seed_managed" = EXCLUDED."seed_managed",',
            '  "verified_at" = EXCLUDED."verified_at",',
            '  "search_title" = EXCLUDED."search_title",',
            '  "search_body" = EXCLUDED."search_body",',
            '  "updated_at" = EXCLUDED."updated_at";',
          ].join("\n")
        : 'ON CONFLICT ("slug") DO NOTHING;',
      "",
    );
  }

  if (options.prune) {
    const slugs = bundle.tools.map((tool) => pgText(tool.slug)).join(", ");
    lines.push(`DELETE FROM "tools" WHERE "slug" NOT IN (${slugs});`, "");
  }

  lines.push("COMMIT;", "");
  return lines.join("\n");
}

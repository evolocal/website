import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

import { buildTsqueryFromGroups, normalizeQueryText, queryTokenGroups } from "./tokenize";

// Postgres 的 ts_rank 无法区分多词 OR 的命中个数，且 @@ 不能按单个权重过滤，因此拆列逐词计数。
export function relevanceScore(anyVector: SQLWrapper, titleVector: SQLWrapper, tokens: string[]): SQL<number> {
  // Drizzle 会把直接绑定的 JS 数组压平，需用 sql.join 手动构造 array[...]::text[]。
  const tokenArray = sql.join(
    tokens.map((token) => sql`${token}`),
    sql`, `,
  );
  const titleHits = sql`(select count(*) from unnest(array[${tokenArray}]::text[]) as t(tok)
    where ${titleVector} @@ to_tsquery('simple', t.tok || ':*'))`;
  const anyHits = sql`(select count(*) from unnest(array[${tokenArray}]::text[]) as t(tok)
    where ${anyVector} @@ to_tsquery('simple', t.tok || ':*'))`;
  return sql<number>`(${titleHits}) * 2 + (${anyHits})`.mapWith(Number);
}

export function matchesQuery(vector: SQLWrapper, tsquery: string): SQL {
  return sql`${vector} @@ to_tsquery('simple', ${tsquery})`;
}

export interface ParsedQuery {
  /** 归一化后的原始查询词，用于与工具名称、slug 做精确比对。 */
  raw: string;
  tokens: string[];
  /** 查询片段分组：组内 OR、组间 AND。 */
  groups: string[][];
  tsquery: string;
}

export function parseQuery(query: string): ParsedQuery | null {
  const groups = queryTokenGroups(query);
  const tsquery = buildTsqueryFromGroups(groups);
  if (!tsquery) return null;
  return { raw: normalizeQueryText(query), tokens: [...new Set(groups.flat())], groups, tsquery };
}

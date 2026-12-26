import { sql, type SQL, type SQLWrapper } from "drizzle-orm";

import { buildTsqueryFromGroups, normalizeQueryText, queryTokenGroups } from "./tokenize";

export function relevanceScore(anyVector: SQLWrapper, titleVector: SQLWrapper, tokens: string[]): SQL<number> {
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
  raw: string;
  tokens: string[];
  groups: string[][];
  tsquery: string;
}

export function parseQuery(query: string): ParsedQuery | null {
  const groups = queryTokenGroups(query);
  const tsquery = buildTsqueryFromGroups(groups);
  if (!tsquery) return null;
  return { raw: normalizeQueryText(query), tokens: [...new Set(groups.flat())], groups, tsquery };
}

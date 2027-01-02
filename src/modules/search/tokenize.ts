const CJK_RUN =
  /([\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]+)|([\p{L}\p{N}]+)/gu;

const CPP_TERM_RE = /(?<![a-z0-9])c\+\+(?!\+)/g;
const CSHARP_TERM_RE = /(?<![a-z0-9])c#(?!#)/g;

const STOP_SINGLE_CHARS = new Set("的了和与或及在是为对把被给从到这那也都就而等于");

export const MAX_QUERY_TOKENS = 12;

function preprocessForTokenize(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(CPP_TERM_RE, " cpp ")
    .replace(CSHARP_TERM_RE, " csharp ");
}

function runTokens(run: string, cjk: boolean): string[] {
  if (!cjk) {
    return Array.from(run).length >= 2 ? [run] : [];
  }
  const chars = Array.from(run);
  if (chars.length === 1) {
    const [ch] = chars;
    return ch !== undefined && !STOP_SINGLE_CHARS.has(ch) ? [ch] : [];
  }
  const bigrams: string[] = [];
  for (let i = 0; i < chars.length - 1; i++) bigrams.push(`${chars[i]}${chars[i + 1]}`);
  return bigrams;
}

export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  for (const match of preprocessForTokenize(text).matchAll(CJK_RUN)) {
    tokens.push(...runTokens(match[0], match[1] !== undefined));
  }
  return tokens;
}

export function tokenizeGroups(text: string): string[][] {
  const groups: string[][] = [];
  for (const match of preprocessForTokenize(text).matchAll(CJK_RUN)) {
    const tokens = [...new Set(runTokens(match[0], match[1] !== undefined))];
    if (tokens.length > 0) groups.push(tokens);
  }
  return groups;
}

export function queryTokenGroups(query: string): string[][] {
  const groups: string[][] = [];
  const seen = new Set<string>();
  let budget = MAX_QUERY_TOKENS;
  for (const group of tokenizeGroups(query)) {
    if (budget <= 0) break;
    const key = group.join("\0");
    if (seen.has(key)) continue;
    seen.add(key);
    const slice = group.slice(0, budget);
    groups.push(slice);
    budget -= slice.length;
  }
  return groups;
}

export function joinUnique(tokens: Iterable<string>): string {
  return [...new Set(tokens)].join(" ");
}

export function toSearchField(...parts: Array<string | null | undefined>): string {
  return joinUnique(parts.flatMap((part) => (part ? tokenize(part) : [])));
}

export function mergeSearchFields(...fields: Array<string | null | undefined>): string {
  return joinUnique(fields.flatMap((field) => (field ? field.split(/\s+/).filter(Boolean) : [])));
}

export function scoreSearchRecord(
  record: { searchTitle: string; searchBody: string },
  queryGroups: readonly string[][],
): number {
  if (queryGroups.length === 0) return 0;
  const titleWords = record.searchTitle ? record.searchTitle.split(" ") : [];
  const bodyWords = record.searchBody ? record.searchBody.split(" ") : [];

  const matchedTitle = new Set<string>();
  const matchedAny = new Set<string>();
  for (const group of queryGroups) {
    let groupMatched = false;
    for (const token of group) {
      if (matchedTitle.has(token)) {
        groupMatched = true;
        continue;
      }
      if (titleWords.some((word) => word.startsWith(token))) {
        matchedTitle.add(token);
        matchedAny.add(token);
        groupMatched = true;
        continue;
      }
      if (matchedAny.has(token) || bodyWords.some((word) => word.startsWith(token))) {
        matchedAny.add(token);
        groupMatched = true;
      }
    }
    if (!groupMatched) return 0;
  }
  return matchedTitle.size * 2 + matchedAny.size;
}

export function normalizeQueryText(query: string): string {
  return query.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}

export function buildTsqueryFromGroups(groups: string[][]): string | null {
  if (groups.length === 0) return null;
  return groups
    .map((group) =>
      group.length === 1
        ? `${group[0]}:*`
        : `(${group.map((token) => `${token}:*`).join(" | ")})`,
    )
    .join(" & ");
}

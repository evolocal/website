import { type LexiconRule, LEXICON, sourceBonus } from "./lexicon";
import type { SourceRow } from "./types";

export interface ScoredEntry {
  relevant: boolean;
  score: number;
  matchedTerms: string[];
}

interface CompiledRule extends LexiconRule {
  matchers: RegExp[];
}

function compileRule(rule: LexiconRule): CompiledRule {
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return {
    ...rule,
    matchers: rule.terms.map((term) => {
      const wholeWord = term.startsWith("~");
      const body = escape(wholeWord ? term.slice(1) : term);
      return wholeWord ? new RegExp(`(^|[^\\p{L}\\p{N}])${body}(?=$|[^\\p{L}\\p{N}])`, "iu") : new RegExp(body, "iu");
    }),
  };
}

const COMPILED: CompiledRule[] = LEXICON.map(compileRule);

function ruleHits(rule: CompiledRule, text: string): string[] {
  const hits: string[] = [];
  for (let i = 0; i < rule.matchers.length; i++) {
    const matcher = rule.matchers[i];
    const term = rule.terms[i];
    if (matcher && term !== undefined && matcher.test(text)) hits.push(term);
  }
  return hits;
}

const HN_POINT_BONUS_CAP = 3;

export function scoreEntry(
  entry: { title: string; excerpt: string; extraPoints?: number },
  source: SourceRow,
): ScoredEntry {
  const text = `${entry.title}\n${entry.excerpt}`;
  const matchedTerms: string[] = [];
  let lexiconScore = 0;

  for (const rule of COMPILED) {
    const hits = ruleHits(rule, text);
    if (hits.length === 0) continue;
    lexiconScore += rule.weight;
    matchedTerms.push(...hits);
  }

  const officialRelease = source.type === "github_releases" && source.trust === "official";
  const relevant = lexiconScore > 0 || officialRelease;

  let score = 0;
  if (relevant) {
    const extraPoints =
      typeof entry.extraPoints === "number" && Number.isFinite(entry.extraPoints)
        ? Math.max(0, entry.extraPoints)
        : 0;
    const popularity = Math.min(HN_POINT_BONUS_CAP, Math.floor(extraPoints / 25));
    score = lexiconScore + sourceBonus(source) + popularity;
  }

  return {
    relevant,
    score,
    matchedTerms: [...new Set(matchedTerms)],
  };
}

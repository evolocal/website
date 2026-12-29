import { classifyUtility } from "@/lib/tw-merge-groups";
import { CONFLICTING_GROUPS } from "@/lib/tw-merge-tables";

const ORDER_SENSITIVE_MODIFIERS = new Set([
  "*",
  "**",
  "before",
  "after",
  "placeholder",
  "file",
  "marker",
  "selection",
  "first-line",
  "first-letter",
  "backdrop",
]);

interface ParsedToken {
  raw: string;
  modifierKey: string;
  group: string | null;
}

function splitModifiers(token: string): { modifiers: string[]; base: string } {
  const modifiers: string[] = [];
  let bracketDepth = 0;
  let parenDepth = 0;
  let start = 0;

  for (let i = 0; i < token.length; i += 1) {
    const ch = token[i];
    if (ch === "[") {
      bracketDepth += 1;
    } else if (ch === "]") {
      bracketDepth = Math.max(0, bracketDepth - 1);
    } else if (ch === "(") {
      parenDepth += 1;
    } else if (ch === ")") {
      parenDepth = Math.max(0, parenDepth - 1);
    } else if (ch === ":" && bracketDepth === 0 && parenDepth === 0) {
      modifiers.push(token.slice(start, i));
      start = i + 1;
    }
  }

  return { modifiers, base: token.slice(start) };
}

function normalizeModifiers(modifiers: readonly string[]): string {
  if (modifiers.length === 0) return "";
  if (modifiers.length === 1) return `${modifiers[0]}:`;

  const out: string[] = [];
  let segment: string[] = [];

  for (const mod of modifiers) {
    const isOrderSensitive = mod.startsWith("[") || ORDER_SENSITIVE_MODIFIERS.has(mod);
    if (isOrderSensitive) {
      if (segment.length > 0) {
        segment.sort();
        out.push(...segment);
        segment = [];
      }
      out.push(mod);
    } else {
      segment.push(mod);
    }
  }

  if (segment.length > 0) {
    segment.sort();
    out.push(...segment);
  }

  return `${out.join(":")}:`;
}

function parseToken(raw: string): ParsedToken {
  const { modifiers, base: rawBase } = splitModifiers(raw);
  let base = rawBase;
  let important = false;

  if (base.startsWith("!")) {
    important = true;
    base = base.slice(1);
  } else if (base.endsWith("!")) {
    important = true;
    base = base.slice(0, -1);
  }

  const positiveBase = base.startsWith("-") && !base.startsWith("--") ? base.slice(1) : base;
  const classification = classifyUtility(positiveBase);
  const modifierKey = `${normalizeModifiers(modifiers)}${important ? "!" : ""}`;

  if (!classification) {
    return { raw, modifierKey, group: null };
  }

  return {
    raw,
    modifierKey,
    group: classification.group,
  };
}

export function mergeTailwindClasses(classList: string): string {
  const trimmed = classList.trim();
  if (!trimmed) return "";

  const rawTokens = trimmed.split(/\s+/);
  if (rawTokens.length <= 1) return trimmed;

  const seen = new Set<string>();
  const kept: string[] = [];

  for (let i = rawTokens.length - 1; i >= 0; i -= 1) {
    const raw = rawTokens[i];
    if (!raw) continue;

    const parsed = parseToken(raw);
    if (!parsed.group) {
      kept.push(raw);
      continue;
    }

    const fullKey = `${parsed.modifierKey}|${parsed.group}`;
    if (seen.has(fullKey)) continue;

    kept.push(raw);
    seen.add(fullKey);

    const conflicts = CONFLICTING_GROUPS[parsed.group];
    if (conflicts) {
      for (const cg of conflicts) {
        seen.add(`${parsed.modifierKey}|${cg}`);
      }
    }
  }

  kept.reverse();
  return kept.join(" ");
}

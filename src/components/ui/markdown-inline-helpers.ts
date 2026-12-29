import type { PhrasingContent } from "@/components/ui/markdown-ast";

export const ASCII_PUNCT_RE = /^[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]$/;
const ENTITY_RE = /^&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z][a-zA-Z0-9]{1,31}));/;

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00A0",
  mdash: "\u2014",
  ndash: "\u2013",
  hellip: "\u2026",
  copy: "\u00A9",
  reg: "\u00AE",
  trade: "\u2122",
  times: "\u00D7",
  middot: "\u00B7",
  rarr: "\u2192",
  larr: "\u2190",
  laquo: "\u00AB",
  raquo: "\u00BB",
  lsquo: "\u2018",
  rsquo: "\u2019",
  ldquo: "\u201C",
  rdquo: "\u201D",
};

export function normalizeRefLabel(label: string): string {
  return label.trim().replace(/\s+/g, " ").toLowerCase();
}

export function decodeEntityAt(src: string, pos: number): { text: string; length: number } | null {
  const match = ENTITY_RE.exec(src.slice(pos));
  if (!match) return null;
  if (match[1]) {
    const code = Number.parseInt(match[1], 10);
    const safe = code === 0 || code > 0x10ffff ? 0xfffd : code;
    return { text: String.fromCodePoint(safe), length: match[0].length };
  }
  if (match[2]) {
    const code = Number.parseInt(match[2], 16);
    const safe = code === 0 || code > 0x10ffff ? 0xfffd : code;
    return { text: String.fromCodePoint(safe), length: match[0].length };
  }
  if (match[3]) {
    const named = NAMED_ENTITIES[match[3]];
    if (named) return { text: named, length: match[0].length };
  }
  return null;
}

export function decodeEntitiesAndEscapes(value: string): string {
  let out = "";
  let i = 0;
  while (i < value.length) {
    const ch = value.charAt(i);
    if (ch === "\\" && i + 1 < value.length && ASCII_PUNCT_RE.test(value.charAt(i + 1))) {
      out += value.charAt(i + 1);
      i += 2;
      continue;
    }
    if (ch === "&") {
      const decoded = decodeEntityAt(value, i);
      if (decoded) {
        out += decoded.text;
        i += decoded.length;
        continue;
      }
    }
    out += ch;
    i += 1;
  }
  return out;
}

export function countRun(src: string, pos: number, ch: string): number {
  let end = pos;
  while (end < src.length && src.charAt(end) === ch) end += 1;
  return end - pos;
}

export function findClosingBackticks(src: string, start: number, count: number): number {
  let i = start;
  while (i < src.length) {
    if (src.charAt(i) === "`") {
      const run = countRun(src, i, "`");
      if (run === count) return i;
      i += run;
    } else {
      i += 1;
    }
  }
  return -1;
}

export function findMatchingBracket(src: string, openPos: number): number {
  let depth = 1;
  let i = openPos + 1;
  while (i < src.length) {
    const ch = src.charAt(i);
    if (ch === "\\" && i + 1 < src.length) {
      i += 2;
      continue;
    }
    if (ch === "`") {
      const run = countRun(src, i, "`");
      const close = findClosingBackticks(src, i + run, run);
      i = close === -1 ? i + run : close + run;
      continue;
    }
    if (ch === "[") {
      depth += 1;
    } else if (ch === "]") {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

function parseLinkDestination(src: string, pos: number): { url: string; next: number } | null {
  let i = pos;
  if (i >= src.length) return { url: "", next: i };

  if (src.charAt(i) === "<") {
    i += 1;
    const start = i;
    while (i < src.length) {
      const ch = src.charAt(i);
      if (ch === "\\" && i + 1 < src.length) {
        i += 2;
        continue;
      }
      if (ch === "\n" || ch === "<") return null;
      if (ch === ">") {
        return { url: decodeEntitiesAndEscapes(src.slice(start, i)), next: i + 1 };
      }
      i += 1;
    }
    return null;
  }

  const start = i;
  let parenDepth = 0;
  while (i < src.length) {
    const ch = src.charAt(i);
    if (ch === "\\" && i + 1 < src.length && ASCII_PUNCT_RE.test(src.charAt(i + 1))) {
      i += 2;
      continue;
    }
    if (ch <= " " || ch === "\x7f") break;
    if (ch === "(") {
      parenDepth += 1;
    } else if (ch === ")") {
      if (parenDepth === 0) break;
      parenDepth -= 1;
    }
    i += 1;
  }
  if (parenDepth !== 0) return null;
  return { url: decodeEntitiesAndEscapes(src.slice(start, i)), next: i };
}

function parseLinkTitle(src: string, pos: number): { title: string; next: number } | null {
  const open = src.charAt(pos);
  const close = open === '"' ? '"' : open === "'" ? "'" : open === "(" ? ")" : null;
  if (!close) return null;
  let i = pos + 1;
  const start = i;
  while (i < src.length) {
    const ch = src.charAt(i);
    if (ch === "\\" && i + 1 < src.length) {
      i += 2;
      continue;
    }
    if (open === "(" && ch === "(") return null;
    if (ch === close) {
      return { title: decodeEntitiesAndEscapes(src.slice(start, i)), next: i + 1 };
    }
    i += 1;
  }
  return null;
}

export function parseInlineLinkTail(
  src: string,
  openParenPos: number,
): { url: string; title?: string; next: number } | null {
  let i = openParenPos + 1;
  while (i < src.length && /[ \t\n]/.test(src.charAt(i))) i += 1;
  if (src.charAt(i) === ")") return { url: "", next: i + 1 };

  const dest = parseLinkDestination(src, i);
  if (!dest) return null;
  i = dest.next;

  const wsStart = i;
  while (i < src.length && /[ \t\n]/.test(src.charAt(i))) i += 1;

  let title: string | undefined;
  const ch = src.charAt(i);
  if (i > wsStart && i < src.length && (ch === '"' || ch === "'" || ch === "(")) {
    const parsedTitle = parseLinkTitle(src, i);
    if (!parsedTitle) return null;
    title = parsedTitle.title;
    i = parsedTitle.next;
    while (i < src.length && /[ \t\n]/.test(src.charAt(i))) i += 1;
  }

  if (src.charAt(i) !== ")") return null;
  return { url: dest.url, title, next: i + 1 };
}

export function extractPlainAlt(nodes: readonly PhrasingContent[]): string {
  let out = "";
  for (const node of nodes) {
    if (node.type === "text" || node.type === "inlineCode") out += node.value;
    else if (node.type === "image") out += node.alt ?? "";
    else if (node.type === "break") out += "\n";
    else if ("children" in node) out += extractPlainAlt(node.children);
  }
  return out;
}

export function trimGfmAutolink(raw: string): string {
  let end = raw.length;
  while (end > 0) {
    const last = raw.charAt(end - 1);
    if (/[?!.,:*_~'"]/.test(last)) {
      end -= 1;
      continue;
    }
    if (last === ")") {
      let opens = 0;
      let closes = 0;
      for (let k = 0; k < end; k += 1) {
        if (raw.charAt(k) === "(") opens += 1;
        else if (raw.charAt(k) === ")") closes += 1;
      }
      if (closes > opens) {
        end -= 1;
        continue;
      }
    }
    if (last === ";") {
      const entityTail = /&[a-zA-Z0-9]+;$/.exec(raw.slice(0, end));
      if (entityTail) {
        end -= entityTail[0].length;
        continue;
      }
    }
    break;
  }
  return raw.slice(0, end);
}

export function mergeAdjacentText(nodes: PhrasingContent[]): PhrasingContent[] {
  const merged: PhrasingContent[] = [];
  for (const node of nodes) {
    const prev = merged[merged.length - 1];
    if (node.type === "text" && prev && prev.type === "text" && !node.data && !prev.data) {
      prev.value += node.value;
    } else {
      merged.push(node);
    }
  }
  return merged;
}

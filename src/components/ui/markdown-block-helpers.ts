import type { AlignType, BlockContent, TableCell, TableRow } from "@/components/ui/markdown-ast";
import { decodeEntitiesAndEscapes } from "@/components/ui/markdown-inline-helpers";

export const FENCE_CLOSE_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
export const ATX_HEADING_RE = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/;
export const THEMATIC_BREAK_RE = /^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
export const BLOCKQUOTE_RE = /^ {0,3}> ?(.*)$/;
export const SETEXT_RE = /^ {0,3}(=+|-+)[ \t]*$/;
export const TASK_PREFIX_RE = /^\[([ xX])\][ \t]+/;
export const REF_DEF_RE =
  /^ {0,3}\[([^\]]+)\]:[ \t]*(?:<([^>\n]+)>|(\S+))(?:[ \t]+(?:"([^"]*)"|'([^']*)'|\(([^)]*)\)))?[ \t]*$/;
export const HTML_BLOCK_START_RE =
  /^ {0,3}(?:<!--|<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h1|h2|h3|h4|h5|h6|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|pre|script|search|section|style|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:\s|\/?>|$))/i;

const FENCE_OPEN_RE = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const UL_ITEM_RE = /^( {0,3})([-*+])(?:([ \t]+)(.*)|[ \t]*)$/;
const OL_ITEM_RE = /^( {0,3})(\d{1,9})([.)])(?:([ \t]+)(.*)|[ \t]*)$/;

export interface ListMarkerInfo {
  ordered: boolean;
  delimiter: string;
  start: number;
  contentIndent: number;
  firstLine: string;
  isEmpty: boolean;
}

export interface FenceOpenInfo {
  indent: number;
  char: "`" | "~";
  length: number;
  lang?: string;
  meta?: string;
}

export function isBlank(line: string): boolean {
  return /^[ \t]*$/.test(line);
}

export function leadingColumns(line: string): number {
  let cols = 0;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line.charAt(i);
    if (ch === " ") cols += 1;
    else if (ch === "\t") cols += 4 - (cols % 4);
    else break;
  }
  return cols;
}

export function stripColumns(line: string, count: number): string {
  let cols = 0;
  let i = 0;
  while (i < line.length && cols < count) {
    const ch = line.charAt(i);
    if (ch === " ") {
      cols += 1;
      i += 1;
    } else if (ch === "\t") {
      const nextCols = cols + (4 - (cols % 4));
      if (nextCols > count) {
        return " ".repeat(nextCols - count) + line.slice(i + 1);
      }
      cols = nextCols;
      i += 1;
    } else {
      break;
    }
  }
  return line.slice(i);
}

export function stripUpToSpaces(line: string, count: number): string {
  let i = 0;
  while (i < count && i < line.length && line.charAt(i) === " ") i += 1;
  return line.slice(i);
}

export function stripClosingHashes(raw: string): string {
  const trimmed = raw.trim();
  if (/^#+$/.test(trimmed)) return "";
  return trimmed.replace(/[ \t]+#+$/, "").trim();
}

export function parseFenceOpen(line: string): FenceOpenInfo | null {
  const match = FENCE_OPEN_RE.exec(line);
  if (!match || !match[2]) return null;
  const indent = match[1]?.length ?? 0;
  const marker = match[2];
  const info = (match[3] ?? "").trim();
  const char = marker.charAt(0) === "~" ? "~" : "`";
  if (char === "`" && info.includes("`")) return null;
  if (!info) return { indent, char, length: marker.length };
  const wsIdx = info.search(/[ \t]/);
  if (wsIdx === -1) {
    return { indent, char, length: marker.length, lang: decodeEntitiesAndEscapes(info) };
  }
  const meta = info.slice(wsIdx).trim();
  return {
    indent,
    char,
    length: marker.length,
    lang: decodeEntitiesAndEscapes(info.slice(0, wsIdx)),
    ...(meta ? { meta } : {}),
  };
}

export function matchListMarker(line: string): ListMarkerInfo | null {
  const ul = UL_ITEM_RE.exec(line);
  if (ul && ul[2]) {
    const lead = ul[1]?.length ?? 0;
    const marker = ul[2];
    const ws = ul[3] ?? "";
    const rest = ul[4] ?? "";
    const wsCols = ws ? leadingColumns(ws) : 0;
    const isEmpty = rest.trim().length === 0;
    const pad = isEmpty || wsCols >= 5 ? 1 : Math.max(1, wsCols);
    const firstLine = wsCols >= 5 ? " ".repeat(wsCols - 1) + rest : rest;
    return { ordered: false, delimiter: marker, start: 1, contentIndent: lead + marker.length + pad, firstLine, isEmpty };
  }

  const ol = OL_ITEM_RE.exec(line);
  if (ol && ol[2] && ol[3]) {
    const lead = ol[1]?.length ?? 0;
    const digits = ol[2];
    const delim = ol[3];
    const ws = ol[4] ?? "";
    const rest = ol[5] ?? "";
    const wsCols = ws ? leadingColumns(ws) : 0;
    const isEmpty = rest.trim().length === 0;
    const pad = isEmpty || wsCols >= 5 ? 1 : Math.max(1, wsCols);
    const firstLine = wsCols >= 5 ? " ".repeat(wsCols - 1) + rest : rest;
    return {
      ordered: true,
      delimiter: delim,
      start: Number.parseInt(digits, 10),
      contentIndent: lead + digits.length + 1 + pad,
      firstLine,
      isEmpty,
    };
  }

  return null;
}

export function splitTableRow(line: string): string[] {
  const trimmed = line.trim();
  const cells: string[] = [];
  let current = "";
  let i = 0;

  while (i < trimmed.length) {
    const ch = trimmed.charAt(i);
    if (ch === "\\" && trimmed.charAt(i + 1) === "|") {
      current += "|";
      i += 2;
      continue;
    }
    if (ch === "|") {
      cells.push(current.trim());
      current = "";
      i += 1;
      continue;
    }
    current += ch;
    i += 1;
  }
  cells.push(current.trim());

  if (trimmed.startsWith("|") && cells.length > 0 && cells[0] === "") {
    cells.shift();
  }
  if (trimmed.endsWith("|") && !trimmed.endsWith("\\|") && cells.length > 0 && cells[cells.length - 1] === "") {
    cells.pop();
  }

  return cells;
}

function parseTableDelimiterRow(line: string): AlignType[] | null {
  const trimmed = line.trim();
  if (!trimmed || !/^[|:\-\s]+$/.test(trimmed) || !trimmed.includes("-")) return null;
  const rawCells = splitTableRow(trimmed);
  if (rawCells.length === 0) return null;

  const align: AlignType[] = [];
  for (const cell of rawCells) {
    if (!/^:?-+:?$/.test(cell)) return null;
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    if (left && right) align.push("center");
    else if (left) align.push("left");
    else if (right) align.push("right");
    else align.push(null);
  }
  return align;
}

export function isTableStart(lines: readonly string[], index: number): { headers: string[]; align: AlignType[] } | null {
  const headerLine = lines[index];
  const delimLine = lines[index + 1];
  if (headerLine === undefined || delimLine === undefined) return null;
  if (!headerLine.includes("|") && !delimLine.includes("|")) return null;
  const align = parseTableDelimiterRow(delimLine);
  if (!align) return null;
  const headers = splitTableRow(headerLine);
  if (headers.length !== align.length || headers.length === 0) return null;
  return { headers, align };
}

export function parseTableBlock(
  lines: readonly string[],
  startIndex: number,
  headers: string[],
  align: AlignType[],
): { block: BlockContent; nextIndex: number } {
  const makeRow = (cells: string[]): TableRow => {
    const normalized: TableCell[] = [];
    for (let col = 0; col < headers.length; col += 1) {
      const text = cells[col] ?? "";
      normalized.push({ type: "tableCell", children: text ? [{ type: "text", value: text }] : [] });
    }
    return { type: "tableRow", children: normalized };
  };

  const rows: TableRow[] = [makeRow(headers)];
  let i = startIndex + 2;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (
      isBlank(line) ||
      parseFenceOpen(line) ||
      ATX_HEADING_RE.test(line) ||
      THEMATIC_BREAK_RE.test(line) ||
      BLOCKQUOTE_RE.test(line) ||
      matchListMarker(line)
    ) {
      break;
    }
    rows.push(makeRow(splitTableRow(line)));
    i += 1;
  }

  return {
    block: { type: "table", align, children: rows },
    nextIndex: i,
  };
}

export function parseHtmlBlock(lines: readonly string[], startIndex: number): { block: BlockContent; nextIndex: number } {
  const first = lines[startIndex] ?? "";
  const htmlLines: string[] = [first];
  let i = startIndex + 1;

  if (/^ {0,3}<!--/.test(first)) {
    if (!first.includes("-->")) {
      while (i < lines.length) {
        const cur = lines[i] ?? "";
        htmlLines.push(cur);
        i += 1;
        if (cur.includes("-->")) break;
      }
    }
    return { block: { type: "html", value: htmlLines.join("\n") }, nextIndex: i };
  }

  const rawTagMatch = /^ {0,3}<(script|style|pre)(?:\s|>|$)/i.exec(first);
  if (rawTagMatch && rawTagMatch[1]) {
    const closeRe = new RegExp(`</${rawTagMatch[1]}>`, "i");
    if (!closeRe.test(first)) {
      while (i < lines.length) {
        const cur = lines[i] ?? "";
        htmlLines.push(cur);
        i += 1;
        if (closeRe.test(cur)) break;
      }
    }
    return { block: { type: "html", value: htmlLines.join("\n") }, nextIndex: i };
  }

  while (i < lines.length && !isBlank(lines[i] ?? "")) {
    htmlLines.push(lines[i] ?? "");
    i += 1;
  }
  return { block: { type: "html", value: htmlLines.join("\n") }, nextIndex: i };
}

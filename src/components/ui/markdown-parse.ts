import type {
  BlockContent,
  FootnoteDefinition,
  LinkDefinition,
  ListItem,
  Root,
} from "@/components/ui/markdown-ast";
import {
  ATX_HEADING_RE,
  BLOCKQUOTE_RE,
  FENCE_CLOSE_RE,
  HTML_BLOCK_START_RE,
  isBlank,
  isTableStart,
  leadingColumns,
  matchListMarker,
  parseFenceOpen,
  parseHtmlBlock,
  parseTableBlock,
  REF_DEF_RE,
  SETEXT_RE,
  stripClosingHashes,
  stripColumns,
  stripUpToSpaces,
  TASK_PREFIX_RE,
  THEMATIC_BREAK_RE,
  type ListMarkerInfo,
} from "@/components/ui/markdown-block-helpers";
import { parseInline } from "@/components/ui/markdown-inline";
import { decodeEntitiesAndEscapes, normalizeRefLabel } from "@/components/ui/markdown-inline-helpers";

const FOOTNOTE_DEF_RE = /^[ ]{0,3}\[\^([^\]\s]+)\]:[ \t]*(.*)$/;

function interruptsParagraph(lines: readonly string[], index: number): boolean {
  const line = lines[index];
  if (line === undefined || isBlank(line)) return true;
  if (parseFenceOpen(line)) return true;
  if (ATX_HEADING_RE.test(line)) return true;
  if (THEMATIC_BREAK_RE.test(line)) return true;
  if (BLOCKQUOTE_RE.test(line)) return true;
  if (isTableStart(lines, index)) return true;
  if (HTML_BLOCK_START_RE.test(line)) return true;
  if (FOOTNOTE_DEF_RE.test(line)) return true;
  const list = matchListMarker(line);
  if (list && !list.isEmpty && (!list.ordered || list.start === 1)) return true;
  return false;
}

function parseListBlock(
  lines: readonly string[],
  startIndex: number,
  firstMarker: ListMarkerInfo,
  definitions: Map<string, LinkDefinition>,
  footnotes: Map<string, FootnoteDefinition>,
): { block: BlockContent; nextIndex: number } {
  const items: ListItem[] = [];
  let listSpread = false;
  let i = startIndex;

  while (i < lines.length) {
    const marker = matchListMarker(lines[i] ?? "");
    if (!marker || marker.ordered !== firstMarker.ordered || marker.delimiter !== firstMarker.delimiter) {
      break;
    }

    const itemLines: string[] = [marker.firstLine];
    i += 1;
    let sawBlankInItem = false;
    let pendingBlanks = 0;

    while (i < lines.length) {
      const cur = lines[i] ?? "";
      if (isBlank(cur)) {
        pendingBlanks += 1;
        i += 1;
        continue;
      }

      const cols = leadingColumns(cur);
      if (cols >= marker.contentIndent) {
        if (pendingBlanks > 0) {
          for (let b = 0; b < pendingBlanks; b += 1) itemLines.push("");
          sawBlankInItem = true;
          pendingBlanks = 0;
        }
        itemLines.push(stripColumns(cur, marker.contentIndent));
        i += 1;
        continue;
      }

      if (pendingBlanks > 0) break;
      if (interruptsParagraph(lines, i)) break;
      if (matchListMarker(cur)) break;

      itemLines.push(cur.trimStart());
      i += 1;
    }

    const itemChildren = parseBlocks(itemLines, definitions, footnotes);
    let checked: boolean | null = null;
    const firstChild = itemChildren[0];
    if (firstChild && firstChild.type === "paragraph") {
      const firstText = firstChild.children[0];
      if (firstText && firstText.type === "text") {
        const taskMatch = TASK_PREFIX_RE.exec(firstText.value);
        if (taskMatch && taskMatch[1]) {
          checked = taskMatch[1] !== " ";
          firstText.value = firstText.value.slice(taskMatch[0].length);
        }
      }
    }

    const itemSpread = sawBlankInItem && itemChildren.length > 1;
    if (itemSpread) listSpread = true;

    items.push({
      type: "listItem",
      spread: itemSpread,
      children: itemChildren,
      ...(checked !== null ? { checked } : {}),
    });

    if (pendingBlanks > 0 && i < lines.length) {
      const nextMarker = matchListMarker(lines[i] ?? "");
      if (nextMarker && nextMarker.ordered === firstMarker.ordered && nextMarker.delimiter === firstMarker.delimiter) {
        listSpread = true;
      }
    }
  }

  if (listSpread) {
    for (const item of items) item.spread = true;
  }

  return {
    block: {
      type: "list",
      ordered: firstMarker.ordered,
      ...(firstMarker.ordered ? { start: firstMarker.start } : {}),
      spread: listSpread,
      children: items,
    },
    nextIndex: i,
  };
}

function parseBlocks(
  lines: readonly string[],
  definitions: Map<string, LinkDefinition>,
  footnotes: Map<string, FootnoteDefinition>,
): BlockContent[] {
  const blocks: BlockContent[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (isBlank(line)) {
      i += 1;
      continue;
    }

    if (leadingColumns(line) >= 4) {
      const codeLines: string[] = [];
      while (i < lines.length) {
        const cur = lines[i] ?? "";
        if (isBlank(cur)) {
          codeLines.push("");
          i += 1;
        } else if (leadingColumns(cur) >= 4) {
          codeLines.push(stripColumns(cur, 4));
          i += 1;
        } else {
          break;
        }
      }
      while (codeLines.length > 0 && isBlank(codeLines[codeLines.length - 1] ?? "")) {
        codeLines.pop();
      }
      blocks.push({ type: "code", value: codeLines.join("\n") });
      continue;
    }

    const fence = parseFenceOpen(line);
    if (fence) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const cur = lines[i] ?? "";
        const closeMatch = FENCE_CLOSE_RE.exec(cur);
        const closeMarker = closeMatch?.[1];
        if (closeMarker && closeMarker.charAt(0) === fence.char && closeMarker.length >= fence.length) {
          i += 1;
          break;
        }
        codeLines.push(stripUpToSpaces(cur, fence.indent));
        i += 1;
      }
      blocks.push({
        type: "code",
        ...(fence.lang ? { lang: fence.lang } : {}),
        ...(fence.meta ? { meta: fence.meta } : {}),
        value: codeLines.join("\n"),
      });
      continue;
    }

    const headingMatch = ATX_HEADING_RE.exec(line);
    if (headingMatch && headingMatch[1]) {
      const raw = stripClosingHashes(headingMatch[2] ?? "");
      blocks.push({
        type: "heading",
        depth: headingMatch[1].length,
        children: raw ? [{ type: "text", value: raw }] : [],
      });
      i += 1;
      continue;
    }

    if (THEMATIC_BREAK_RE.test(line)) {
      blocks.push({ type: "thematicBreak" });
      i += 1;
      continue;
    }

    const bqMatch = BLOCKQUOTE_RE.exec(line);
    if (bqMatch) {
      const quoteLines: string[] = [bqMatch[1] ?? ""];
      i += 1;
      while (i < lines.length) {
        const cur = lines[i] ?? "";
        const nextBq = BLOCKQUOTE_RE.exec(cur);
        if (nextBq) {
          quoteLines.push(nextBq[1] ?? "");
          i += 1;
          continue;
        }
        if (isBlank(cur) || interruptsParagraph(lines, i)) break;
        const prevQuote = quoteLines[quoteLines.length - 1] ?? "";
        if (isBlank(prevQuote) || ATX_HEADING_RE.test(prevQuote) || THEMATIC_BREAK_RE.test(prevQuote)) {
          break;
        }
        quoteLines.push(cur);
        i += 1;
      }
      blocks.push({ type: "blockquote", children: parseBlocks(quoteLines, definitions, footnotes) });
      continue;
    }

    const tableStart = isTableStart(lines, i);
    if (tableStart) {
      const { block, nextIndex } = parseTableBlock(lines, i, tableStart.headers, tableStart.align);
      blocks.push(block);
      i = nextIndex;
      continue;
    }

    const listMarker = matchListMarker(line);
    if (listMarker) {
      const { block, nextIndex } = parseListBlock(lines, i, listMarker, definitions, footnotes);
      blocks.push(block);
      i = nextIndex;
      continue;
    }

    const fnMatch = FOOTNOTE_DEF_RE.exec(line);
    if (fnMatch && fnMatch[1]) {
      const label = fnMatch[1];
      const key = normalizeRefLabel(label);
      const fnLines: string[] = [];
      const firstBody = fnMatch[2] ?? "";
      if (firstBody.length > 0) fnLines.push(firstBody);
      i += 1;
      let pendingBlanks = 0;
      while (i < lines.length) {
        const cur = lines[i] ?? "";
        if (isBlank(cur)) {
          pendingBlanks += 1;
          i += 1;
          continue;
        }
        if (leadingColumns(cur) >= 4) {
          if (pendingBlanks > 0 && fnLines.length > 0) {
            for (let b = 0; b < pendingBlanks; b += 1) fnLines.push("");
          }
          pendingBlanks = 0;
          fnLines.push(stripColumns(cur, 4));
          i += 1;
          continue;
        }
        if (pendingBlanks > 0 || interruptsParagraph(lines, i) || REF_DEF_RE.test(cur)) break;
        fnLines.push(cur.trimStart());
        i += 1;
      }
      if (key && !footnotes.has(key)) {
        footnotes.set(key, {
          identifier: key,
          label,
          children: parseBlocks(fnLines, definitions, footnotes),
        });
      }
      continue;
    }

    const refMatch = REF_DEF_RE.exec(line);
    if (refMatch && refMatch[1]) {
      const key = normalizeRefLabel(refMatch[1]);
      if (key && !definitions.has(key)) {
        const rawUrl = refMatch[2] ?? refMatch[3] ?? "";
        const rawTitle = refMatch[4] ?? refMatch[5] ?? refMatch[6];
        definitions.set(key, {
          url: decodeEntitiesAndEscapes(rawUrl),
          ...(rawTitle !== undefined ? { title: decodeEntitiesAndEscapes(rawTitle) } : {}),
        });
      }
      i += 1;
      continue;
    }

    if (HTML_BLOCK_START_RE.test(line)) {
      const { block, nextIndex } = parseHtmlBlock(lines, i);
      blocks.push(block);
      i = nextIndex;
      continue;
    }

    const paraLines: string[] = [line.trimStart()];
    i += 1;
    let setextDepth: number | null = null;
    while (i < lines.length) {
      const cur = lines[i] ?? "";
      const setextMatch = SETEXT_RE.exec(cur);
      if (setextMatch && setextMatch[1]) {
        setextDepth = setextMatch[1].startsWith("=") ? 1 : 2;
        i += 1;
        break;
      }
      if (interruptsParagraph(lines, i)) break;
      paraLines.push(cur.trimStart());
      i += 1;
    }
    const lastIdx = paraLines.length - 1;
    const lastLine = paraLines[lastIdx] ?? "";
    paraLines[lastIdx] = lastLine.replace(/[ \t]+$/, "");
    const value = paraLines.join("\n");
    if (setextDepth !== null) {
      blocks.push({ type: "heading", depth: setextDepth, children: value ? [{ type: "text", value }] : [] });
    } else {
      blocks.push({ type: "paragraph", children: [{ type: "text", value }] });
    }
  }

  return blocks;
}

function resolveBlockInlines(
  blocks: BlockContent[],
  definitions: ReadonlyMap<string, LinkDefinition>,
  footnoteIds: ReadonlySet<string>,
): void {
  for (const block of blocks) {
    if (block.type === "paragraph" || block.type === "heading") {
      const first = block.children[0];
      if (block.children.length === 1 && first && first.type === "text") {
        block.children = parseInline(first.value, definitions, false, footnoteIds);
      }
    } else if (block.type === "blockquote") {
      resolveBlockInlines(block.children, definitions, footnoteIds);
    } else if (block.type === "list") {
      for (const item of block.children) {
        resolveBlockInlines(item.children, definitions, footnoteIds);
      }
    } else if (block.type === "table") {
      for (const row of block.children) {
        for (const cell of row.children) {
          const first = cell.children[0];
          if (cell.children.length === 1 && first && first.type === "text") {
            cell.children = parseInline(first.value, definitions, false, footnoteIds);
          }
        }
      }
    }
  }
}

export function parseMarkdown(markdown: string): Root {
  const normalized = markdown.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const definitions = new Map<string, LinkDefinition>();
  const footnotes = new Map<string, FootnoteDefinition>();
  const children = parseBlocks(lines, definitions, footnotes);
  const footnoteIds = new Set(footnotes.keys());
  resolveBlockInlines(children, definitions, footnoteIds);
  const footnoteList: FootnoteDefinition[] = [];
  for (const def of footnotes.values()) {
    resolveBlockInlines(def.children, definitions, footnoteIds);
    footnoteList.push(def);
  }
  return {
    type: "root",
    children,
    ...(footnoteList.length > 0 ? { footnotes: footnoteList } : {}),
  };
}

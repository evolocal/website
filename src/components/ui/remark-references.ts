import type { Heading, Link, List, ListItem, Paragraph, PhrasingContent, Root } from "@/components/ui/markdown-ast";

import { visitMdast } from "@/components/ui/mdast-visit";

import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommonMessages } from "@/lib/i18n/messages/common";

const REF_LINE_RE = /^\[(\d+)\]\s+(.+?)\s*[:：]\s*(https?:\/\/\S+)$/;
const CITE_RE = /\[(\d+)\]/g;

interface ParsedReference {
  num: string;
  label: string;
  url: string;
}

function extractPlainText(node: Paragraph | Heading): string | null {
  let out = "";
  for (const child of node.children) {
    if (child.type === "text") {
      out += child.value;
    } else if (child.type === "break") {
      out += "\n";
    } else if (child.type === "link") {
      const inner = child.children.map((c) => (c.type === "text" ? c.value : "")).join("");
      out += inner || child.url;
    } else {
      return null;
    }
  }
  return out;
}

function parseReferenceBlock(paragraph: Paragraph): ParsedReference[] | null {
  const plain = extractPlainText(paragraph);
  if (!plain) return null;

  const lines = plain
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;

  const refs: ParsedReference[] = [];
  for (const line of lines) {
    const match = REF_LINE_RE.exec(line);
    if (!match || !match[1] || !match[2] || !match[3]) return null;
    refs.push({ num: match[1], label: match[2].trim(), url: match[3].trim() });
  }
  return refs;
}

function buildReferenceList(refs: ParsedReference[]): List {
  const children: ListItem[] = refs.map((ref) => {
    const numNode: PhrasingContent = {
      type: "emphasis",
      children: [{ type: "text", value: `[${ref.num}]` }],
      data: { hName: "span", hProperties: { className: ["article-ref__num"] } },
    };
    const linkNode: Link = {
      type: "link",
      url: ref.url,
      children: [{ type: "text", value: ref.label }],
      data: { hProperties: { className: ["article-ref__link"] } },
    };
    const urlNode: PhrasingContent = {
      type: "emphasis",
      children: [{ type: "text", value: ref.url.replace(/^https?:\/\//, "") }],
      data: { hName: "span", hProperties: { className: ["article-ref__url"] } },
    };

    return {
      type: "listItem",
      spread: false,
      data: { hProperties: { id: `ref-${ref.num}`, className: ["article-ref"] } },
      children: [
        {
          type: "paragraph",
          children: [numNode, linkNode, urlNode],
        },
      ],
    };
  });

  return {
    type: "list",
    ordered: false,
    spread: false,
    data: { hProperties: { className: ["article-refs"] } },
    children,
  };
}

function linkifyInlineCitations(tree: Root, refNums: Set<string>, locale: Locale) {
  if (refNums.size === 0) return;
  const referenceAria = getCommonMessages(locale).markdown.referenceAria;

  visitMdast(tree, "paragraph", (paragraph) => {
    const classes = paragraph.data?.hProperties?.className;
    if (Array.isArray(classes) && classes.includes("article-refs-heading")) return;

    const nextChildren: PhrasingContent[] = [];
    let mutated = false;

    for (const child of paragraph.children) {
      if (child.type !== "text" || !CITE_RE.test(child.value)) {
        nextChildren.push(child);
        continue;
      }

      CITE_RE.lastIndex = 0;
      let cursor = 0;
      let match: RegExpExecArray | null;
      while ((match = CITE_RE.exec(child.value)) !== null) {
        const num = match[1];
        if (!num || !refNums.has(num)) continue;

        if (match.index > cursor) {
          nextChildren.push({ type: "text", value: child.value.slice(cursor, match.index) });
        }
        nextChildren.push({
          type: "link",
          url: `#ref-${num}`,
          children: [{ type: "text", value: `[${num}]` }],
          data: {
            hProperties: {
              className: ["article-cite"],
              "aria-label": referenceAria(num),
            },
          },
        });
        cursor = match.index + match[0].length;
        mutated = true;
      }

      if (cursor < child.value.length) {
        nextChildren.push({ type: "text", value: child.value.slice(cursor) });
      }
    }

    if (mutated) {
      paragraph.children = nextChildren;
    }
  });
}

export function remarkReferences(locale: Locale = DEFAULT_LOCALE) {
  return (tree: Root) => {
    const refNums = new Set<string>();

    for (let i = 0; i < tree.children.length; i++) {
      const node = tree.children[i];
      if (!node || node.type !== "paragraph") continue;

      const refs = parseReferenceBlock(node);
      if (!refs) continue;

      for (const ref of refs) refNums.add(ref.num);
      tree.children[i] = buildReferenceList(refs);

      const prev = tree.children[i - 1];
      if (prev && (prev.type === "paragraph" || prev.type === "heading")) {
        const headingText = extractPlainText(prev)?.trim();
        if (headingText && /^(?:参考链接|参考文献|参考资料|References?)$/i.test(headingText)) {
          prev.data = {
            ...prev.data,
            hProperties: { ...(prev.data?.hProperties ?? {}), className: ["article-refs-heading"] },
          };
        }
      }
    }

    linkifyInlineCitations(tree, refNums, locale);
  };
}

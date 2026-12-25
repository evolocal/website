export interface XmlElement {
  name: string;
  rawName: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  text: string;
  nodes: Array<string | XmlElement>;
}

const MAX_DEPTH = 256;

const XML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

const XML_ENTITY_RE = /&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|(amp|lt|gt|quot|apos));/g;

const XHTML_BLOCK_TAGS = new Set([
  "p",
  "div",
  "li",
  "ul",
  "ol",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "tr",
  "td",
  "th",
  "table",
  "blockquote",
  "pre",
  "section",
  "article",
  "aside",
  "header",
  "footer",
  "br",
]);

function isWs(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

function isNameStartChar(code: number): boolean {
  return (
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a) ||
    code === 0x5f ||
    code === 0x3a ||
    code >= 0xc0
  );
}

function isNameChar(code: number): boolean {
  return (
    isNameStartChar(code) ||
    (code >= 0x30 && code <= 0x39) ||
    code === 0x2d ||
    code === 0x2e ||
    code === 0xb7
  );
}

function stripNs(name: string): string {
  const colon = name.indexOf(":");
  return colon === -1 ? name : name.slice(colon + 1);
}

function decodeCodePoint(cp: number): string {
  if (!Number.isFinite(cp) || cp < 1 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
    return "\uFFFD";
  }
  return String.fromCodePoint(cp);
}

export function decodeXmlEntities(input: string): string {
  if (!input.includes("&")) return input;
  return input.replace(XML_ENTITY_RE, (_match, dec?: string, hex?: string, named?: string) => {
    if (dec !== undefined) return decodeCodePoint(Number.parseInt(dec, 10));
    if (hex !== undefined) return decodeCodePoint(Number.parseInt(hex, 16));
    return named ? (XML_ENTITIES[named] ?? _match) : _match;
  });
}

export function parseXml(input: string): XmlElement | null {
  const normalized = (input.charCodeAt(0) === 0xfeff ? input.slice(1) : input).replace(/\r\n?/g, "\n");
  const len = normalized.length;
  const stack: XmlElement[] = [];
  let root: XmlElement | null = null;
  let pos = 0;

  while (pos < len) {
    const lt = normalized.indexOf("<", pos);
    if (lt === -1) {
      if (stack.length > 0) return null;
      if (normalized.slice(pos).trim() !== "") return null;
      break;
    }

    if (lt > pos) {
      const chunk = normalized.slice(pos, lt);
      if (stack.length === 0) {
        if (chunk.trim() !== "") return null;
      } else {
        const decoded = decodeXmlEntities(chunk);
        const top = stack[stack.length - 1]!;
        top.text += decoded;
        top.nodes.push(decoded);
      }
      pos = lt;
    }

    if (normalized.startsWith("<!--", pos)) {
      const end = normalized.indexOf("-->", pos + 4);
      if (end === -1) return null;
      pos = end + 3;
      continue;
    }

    if (normalized.startsWith("<![CDATA[", pos)) {
      if (stack.length === 0) return null;
      const end = normalized.indexOf("]]>", pos + 9);
      if (end === -1) return null;
      const cdata = normalized.slice(pos + 9, end);
      const top = stack[stack.length - 1]!;
      top.text += cdata;
      top.nodes.push(cdata);
      pos = end + 3;
      continue;
    }

    if (normalized.startsWith("<?", pos)) {
      const end = normalized.indexOf("?>", pos + 2);
      if (end === -1) return null;
      pos = end + 2;
      continue;
    }

    if (normalized.startsWith("<!DOCTYPE", pos)) {
      if (root !== null || stack.length > 0) return null;
      pos += 9;
      let bracketDepth = 0;
      let quote = "";
      let closed = false;
      while (pos < len) {
        const ch = normalized[pos]!;
        if (quote) {
          if (ch === quote) quote = "";
          pos += 1;
          continue;
        }
        if (normalized.startsWith("<!--", pos)) {
          const end = normalized.indexOf("-->", pos + 4);
          if (end === -1) return null;
          pos = end + 3;
          continue;
        }
        if (ch === '"' || ch === "'") {
          quote = ch;
        } else if (ch === "[") {
          bracketDepth += 1;
        } else if (ch === "]") {
          if (bracketDepth === 0) return null;
          bracketDepth -= 1;
        } else if (ch === ">" && bracketDepth === 0) {
          pos += 1;
          closed = true;
          break;
        }
        pos += 1;
      }
      if (!closed || bracketDepth !== 0 || quote !== "") return null;
      continue;
    }

    if (normalized.startsWith("</", pos)) {
      pos += 2;
      const nameStart = pos;
      while (pos < len && isNameChar(normalized.charCodeAt(pos))) pos += 1;
      if (pos === nameStart || !isNameStartChar(normalized.charCodeAt(nameStart))) return null;
      const closeName = normalized.slice(nameStart, pos);
      while (pos < len && isWs(normalized.charCodeAt(pos))) pos += 1;
      if (normalized[pos] !== ">") return null;
      pos += 1;

      const top = stack.pop();
      if (!top || top.rawName !== closeName) return null;
      continue;
    }

    if (stack.length === 0 && root !== null) return null;
    if (stack.length >= MAX_DEPTH) return null;

    pos += 1;
    const tagStart = pos;
    if (pos >= len || !isNameStartChar(normalized.charCodeAt(pos))) return null;
    while (pos < len && isNameChar(normalized.charCodeAt(pos))) pos += 1;
    const rawName = normalized.slice(tagStart, pos);

    const attrs: Record<string, string> = {};
    let selfClosing = false;
    let closed = false;
    let sawSpace = false;

    while (pos < len) {
      const wsStart = pos;
      while (pos < len && isWs(normalized.charCodeAt(pos))) pos += 1;
      if (pos > wsStart) sawSpace = true;
      if (pos >= len) return null;

      const ch = normalized[pos]!;
      if (ch === ">") {
        pos += 1;
        closed = true;
        break;
      }
      if (ch === "/" && normalized[pos + 1] === ">") {
        selfClosing = true;
        pos += 2;
        closed = true;
        break;
      }
      if (!sawSpace) return null;

      const attrStart = pos;
      if (!isNameStartChar(normalized.charCodeAt(pos))) return null;
      while (pos < len && isNameChar(normalized.charCodeAt(pos))) pos += 1;
      const rawAttrName = normalized.slice(attrStart, pos);

      while (pos < len && isWs(normalized.charCodeAt(pos))) pos += 1;
      if (normalized[pos] !== "=") return null;
      pos += 1;
      while (pos < len && isWs(normalized.charCodeAt(pos))) pos += 1;

      const q = normalized[pos];
      if (q !== '"' && q !== "'") return null;
      pos += 1;
      const valEnd = normalized.indexOf(q, pos);
      if (valEnd === -1) return null;
      const rawVal = normalized.slice(pos, valEnd);
      if (rawVal.includes("<")) return null;
      pos = valEnd + 1;
      sawSpace = false;

      if (rawAttrName !== "xmlns" && !rawAttrName.startsWith("xmlns:")) {
        const localAttr = stripNs(rawAttrName);
        if (!(localAttr in attrs) || !rawAttrName.includes(":")) {
          attrs[localAttr] = decodeXmlEntities(rawVal);
        }
      }
    }

    if (!closed) return null;

    const el: XmlElement = {
      name: stripNs(rawName),
      rawName,
      attrs,
      children: [],
      text: "",
      nodes: [],
    };

    if (stack.length === 0) {
      root = el;
    } else {
      const parent = stack[stack.length - 1]!;
      parent.children.push(el);
      parent.nodes.push(el);
    }

    if (!selfClosing) stack.push(el);
  }

  if (stack.length !== 0 || root === null) return null;
  return root;
}

export function findChild(el: XmlElement, localName: string): XmlElement | undefined {
  for (const child of el.children) {
    if (child.name === localName) return child;
  }
  return undefined;
}

export function findChildren(el: XmlElement, localName: string): XmlElement[] {
  const matches: XmlElement[] = [];
  for (const child of el.children) {
    if (child.name === localName) matches.push(child);
  }
  return matches;
}

export function elementText(el: XmlElement | undefined): string {
  if (!el) return "";
  if (el.children.length === 0) return el.text;
  let out = "";
  for (const node of el.nodes) {
    if (typeof node === "string") {
      out += node;
    } else {
      const isBlock = XHTML_BLOCK_TAGS.has(node.name.toLowerCase());
      if (isBlock) out += "\n";
      out += elementText(node);
      if (isBlock) out += "\n";
    }
  }
  return out;
}

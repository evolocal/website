export const MAX_SVG_BYTES = 64 * 1024;

const XML_DECL_RE =
  /^<\?xml\s+version\s*=\s*(?:"1\.[01]"|'1\.[01]')(?:\s+encoding\s*=\s*(?:"[A-Za-z][A-Za-z0-9._-]*"|'[A-Za-z][A-Za-z0-9._-]*'))?(?:\s+standalone\s*=\s*(?:"(?:yes|no)"|'(?:yes|no)'))?\s*\?>$/;
const SVG_EVENT_ATTR_RE = /^on[a-z]+$/i;
const DANGEROUS_SCHEME_RE = /(?:javascript|vbscript):/i;
const DANGEROUS_URL_SCHEME_RE = /(?:javascript|vbscript|data):/i;
const CSS_DANGEROUS_URL_COMPACT_RE = /(?:url|image-set|src)\(['"]?(?:javascript|vbscript|data):/i;
const CSS_IMPORT_RE = /@import(?![a-z0-9_-])/i;
const CSS_EXPRESSION_COMPACT_RE = /expression\(/i;
const XHTML_NS_RE = /\/1999\/xhtml\b/i;

const FORBIDDEN_TAGS = new Set([
  "script",
  "foreignobject",
  "iframe",
  "object",
  "embed",
  "applet",
  "base",
  "meta",
  "link",
  "set",
  "handler",
  "listener",
  "frame",
  "frameset",
  "portal",
]);

const URL_BEARING_ATTRS = new Set([
  "href",
  "src",
  "action",
  "formaction",
  "from",
  "to",
  "by",
  "values",
  "data",
  "poster",
  "background",
  "codebase",
  "cite",
  "ping",
]);

const FORBIDDEN_ANIMATE_TARGETS = new Set([
  "href",
  "src",
  "srcdoc",
  "action",
  "formaction",
  "style",
  "data",
  "codebase",
  "background",
  "poster",
  "cite",
  "ping",
  "usemap",
  "longdesc",
  "attributename",
  "begin",
  "end",
  "from",
  "to",
  "by",
  "values",
]);

function utf8Length(s: string): number {
  return new TextEncoder().encode(s).byteLength;
}

function decodeBasicEntities(input: string): string {
  return input
    .replace(/&#(?:x([0-9a-f]+)|(\d+));?/gi, (match, hex?: string, dec?: string) => {
      const code = hex ? Number.parseInt(hex, 16) : Number.parseInt(dec ?? "", 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return match;
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    })
    .replace(/&colon;/gi, ":")
    .replace(/&lpar;/gi, "(")
    .replace(/&rpar;/gi, ")")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&(?:tab|newline);/gi, "");
}

function stripCssComments(input: string): string {
  let out = "";
  let i = 0;
  while (i < input.length) {
    const start = input.indexOf("/*", i);
    if (start === -1) {
      out += input.slice(i);
      break;
    }
    const end = input.indexOf("*/", start + 2);
    if (end === -1) {
      out += input.slice(i);
      break;
    }
    out += input.slice(i, start);
    i = end + 2;
  }
  return out;
}

function decodeCssEscapes(input: string): string {
  return input
    .replace(/\\([0-9a-f]{1,6})[\t\n\f\r ]?/gi, (match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    })
    .replace(/\\(?:\r\n|[\n\r\f])/g, "")
    .replace(/\\([^\n\r\f])/g, "$1");
}

function normalizeCss(rawCss: string): { decoded: string; compact: string } {
  const decoded = decodeCssEscapes(stripCssComments(decodeBasicEntities(rawCss)));
  return { decoded, compact: decoded.replace(/[\u0000-\u0020\u007f]+/g, "") };
}

function hasUnsafeCss(rawCss: string): boolean {
  const { decoded, compact } = normalizeCss(rawCss);
  return (
    DANGEROUS_SCHEME_RE.test(compact) ||
    CSS_DANGEROUS_URL_COMPACT_RE.test(compact) ||
    CSS_IMPORT_RE.test(decoded) ||
    CSS_EXPRESSION_COMPACT_RE.test(compact)
  );
}

function hasUnsafeCssUrl(rawVal: string): boolean {
  if (!rawVal.includes("(") && !rawVal.includes("\\") && !rawVal.includes("&")) {
    return false;
  }
  const { compact } = normalizeCss(rawVal);
  return CSS_DANGEROUS_URL_COMPACT_RE.test(compact);
}

function localXmlName(name: string): string {
  const idx = name.lastIndexOf(":");
  return (idx >= 0 ? name.slice(idx + 1) : name).toLowerCase();
}

function isTagNameChar(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 45 ||
    code === 46 ||
    code === 58 ||
    code === 95
  );
}

function isTagStartChar(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95;
}

function isAsciiSpace(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 12 || code === 13;
}

function hasNonSpace(s: string, start: number, end: number): boolean {
  for (let k = start; k < end; k++) {
    const code = s.charCodeAt(k);
    if (!isAsciiSpace(code) && !(k === 0 && code === 0xfeff)) return true;
  }
  return false;
}

function parseCleanCloseTag(
  svg: string,
  lt: number,
  expectedRawName?: string,
): { end: number; rawName: string } | null {
  const len = svg.length;
  if (lt + 2 >= len || svg.charCodeAt(lt) !== 60 || svg.charCodeAt(lt + 1) !== 47) return null;
  let pos = lt + 2;
  if (!isTagStartChar(svg.charCodeAt(pos))) return null;
  const nameStart = pos;
  pos++;
  while (pos < len && isTagNameChar(svg.charCodeAt(pos))) pos++;
  const rawName = svg.slice(nameStart, pos);
  if (expectedRawName !== undefined && rawName.toLowerCase() !== expectedRawName.toLowerCase()) {
    return null;
  }
  while (pos < len && isAsciiSpace(svg.charCodeAt(pos))) pos++;
  if (pos >= len || svg.charCodeAt(pos) !== 62) return null;
  return { end: pos + 1, rawName };
}

function hasUnsafeAttributeValue(attrLower: string, attrLocal: string, rawVal: string): boolean {
  const decoded = decodeBasicEntities(rawVal);
  const compact = decoded.replace(/[\u0000-\u0020\u007f]+/g, "");

  if (DANGEROUS_SCHEME_RE.test(compact)) return true;
  if (URL_BEARING_ATTRS.has(attrLocal) && DANGEROUS_URL_SCHEME_RE.test(compact)) return true;
  if ((attrLower === "xmlns" || attrLower.startsWith("xmlns:")) && XHTML_NS_RE.test(compact)) {
    return true;
  }
  if (attrLocal === "attributename") {
    const target = localXmlName(compact);
    if (target.startsWith("on") || FORBIDDEN_ANIMATE_TARGETS.has(target)) return true;
  }
  if (attrLocal === "style") return hasUnsafeCss(rawVal);
  return hasUnsafeCssUrl(rawVal);
}

function parseStyleElementEnd(svg: string, start: number, rawTagName: string): number | null {
  let pos = start;
  let css = "";
  while (pos < svg.length) {
    const lt = svg.indexOf("<", pos);
    if (lt === -1) return null;
    css += svg.slice(pos, lt);
    if (svg.startsWith("<![CDATA[", lt)) {
      const cdataStart = lt + 9;
      const cdataEnd = svg.indexOf("]]>", cdataStart);
      if (cdataEnd === -1) return null;
      const cdataBody = svg.slice(cdataStart, cdataEnd);
      if (cdataBody.includes("<")) return null;
      css += cdataBody;
      pos = cdataEnd + 3;
      continue;
    }
    const closeTag = parseCleanCloseTag(svg, lt, rawTagName);
    if (!closeTag || hasUnsafeCss(css)) return null;
    return closeTag.end;
  }
  return null;
}

function isValidSvgDocument(svg: string): boolean {
  const len = svg.length;
  let i = 0;
  let seenXmlDecl = false;
  let seenRoot = false;
  let rootClosed = false;
  const svgStack: string[] = [];

  while (i < len) {
    const lt = svg.indexOf("<", i);
    if (lt === -1) {
      if ((!seenRoot || rootClosed) && hasNonSpace(svg, i, len)) return false;
      break;
    }
    if ((!seenRoot || rootClosed) && hasNonSpace(svg, i, lt)) return false;
    if (lt + 1 >= len) return false;

    if (svg.startsWith("<!--", lt)) {
      if (svg.startsWith("<!-->", lt) || svg.startsWith("<!--->", lt)) return false;
      const end = svg.indexOf("-->", lt + 4);
      if (end === -1) return false;
      if (svg.slice(lt + 4, end).includes("--!>")) return false;
      i = end + 3;
      continue;
    }

    if (svg.startsWith("<![CDATA[", lt)) {
      if (!seenRoot || rootClosed) return false;
      const end = svg.indexOf("]]>", lt + 9);
      if (end === -1) return false;
      i = end + 3;
      continue;
    }

    const nextCode = svg.charCodeAt(lt + 1);
    if (nextCode === 33) {
      return false;
    }

    if (nextCode === 63) {
      const end = svg.indexOf("?>", lt + 2);
      if (end === -1 || seenRoot || seenXmlDecl || hasNonSpace(svg, 0, lt)) return false;
      if (!XML_DECL_RE.test(svg.slice(lt, end + 2))) return false;
      seenXmlDecl = true;
      i = end + 2;
      continue;
    }

    if (nextCode === 47) {
      if (!seenRoot || rootClosed) return false;
      const closeTag = parseCleanCloseTag(svg, lt);
      if (!closeTag) return false;
      const closeLocal = localXmlName(closeTag.rawName);
      if (FORBIDDEN_TAGS.has(closeLocal)) return false;
      if (closeLocal === "svg") {
        const expected = svgStack.pop();
        if (!expected || expected.toLowerCase() !== closeTag.rawName.toLowerCase()) return false;
        if (svgStack.length === 0) rootClosed = true;
      }
      i = closeTag.end;
      continue;
    }

    if (!isTagStartChar(nextCode)) {
      if (!seenRoot || rootClosed) return false;
      i = lt + 1;
      continue;
    }

    if (rootClosed) return false;

    let pos = lt + 1;
    while (pos < len && isTagNameChar(svg.charCodeAt(pos))) pos++;
    const rawTagName = svg.slice(lt + 1, pos);
    const tagLocal = localXmlName(rawTagName);

    if (!seenRoot) {
      if (tagLocal !== "svg") return false;
      seenRoot = true;
    }
    if (FORBIDDEN_TAGS.has(tagLocal)) return false;

    let selfClosing = false;
    let closedTag = false;
    while (pos < len) {
      while (pos < len && isAsciiSpace(svg.charCodeAt(pos))) pos++;
      if (pos >= len) break;

      const ch = svg.charCodeAt(pos);
      if (ch === 62) {
        pos++;
        closedTag = true;
        break;
      }
      if (ch === 47) {
        if (pos + 1 < len && svg.charCodeAt(pos + 1) === 62) {
          selfClosing = true;
          pos += 2;
          closedTag = true;
          break;
        }
        return false;
      }
      if (!isTagStartChar(ch)) return false;

      const attrStart = pos;
      pos++;
      while (pos < len && isTagNameChar(svg.charCodeAt(pos))) pos++;
      const attrName = svg.slice(attrStart, pos);
      const attrLower = attrName.toLowerCase();
      const attrLocal = localXmlName(attrName);

      if (
        SVG_EVENT_ATTR_RE.test(attrName) ||
        SVG_EVENT_ATTR_RE.test(attrLocal) ||
        attrLocal === "srcdoc"
      ) {
        return false;
      }

      while (pos < len && isAsciiSpace(svg.charCodeAt(pos))) pos++;
      if (pos >= len) return false;

      if (svg.charCodeAt(pos) === 61) {
        pos++;
        while (pos < len && isAsciiSpace(svg.charCodeAt(pos))) pos++;
        if (pos >= len) return false;

        const q = svg.charCodeAt(pos);
        let valStart: number;
        let valEnd: number;
        if (q === 34 || q === 39) {
          pos++;
          valStart = pos;
          const closeQuote = svg.indexOf(q === 34 ? '"' : "'", pos);
          if (closeQuote === -1) return false;
          valEnd = closeQuote;
          pos = closeQuote + 1;
        } else {
          valStart = pos;
          while (pos < len) {
            const c = svg.charCodeAt(pos);
            if (isAsciiSpace(c) || c === 62 || c === 47) break;
            if (c === 60 || c === 34 || c === 39 || c === 96) return false;
            pos++;
          }
          valEnd = pos;
          if (valEnd === valStart) return false;
        }

        const rawVal = svg.slice(valStart, valEnd);
        if (rawVal.includes("<")) return false;
        if (hasUnsafeAttributeValue(attrLower, attrLocal, rawVal)) return false;
      }
    }

    if (!closedTag) return false;

    if (tagLocal === "svg") {
      if (selfClosing) {
        if (svgStack.length === 0) rootClosed = true;
      } else {
        svgStack.push(rawTagName);
      }
    }

    if (tagLocal === "style" && !selfClosing) {
      const styleEnd = parseStyleElementEnd(svg, pos, rawTagName);
      if (styleEnd === null) return false;
      pos = styleEnd;
    }

    i = pos;
  }

  return seenRoot && rootClosed && svgStack.length === 0;
}

export function isAcceptableSvg(svg: string): boolean {
  return (
    svg.trim().length > 0 &&
    !svg.includes("\u0000") &&
    utf8Length(svg) <= MAX_SVG_BYTES &&
    isValidSvgDocument(svg)
  );
}

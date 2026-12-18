export const MAX_SVG_BYTES = 64 * 1024;

const SVG_OPEN_TAG_RE = /<(?:[A-Za-z_][\w.-]*:)?svg[\s>/]/i;
const SVG_FORBIDDEN_DECL_RE = /<!\s*(?:DOCTYPE|ENTITY)\b/i;
const SVG_EVENT_ATTR_RE = /^on[a-z]+$/i;
const SVG_JS_SCHEME_RE = /javascript:/i;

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
    .replace(/&(?:tab|newline);/gi, "");
}

function containsJsScheme(value: string): boolean {
  const normalized = decodeBasicEntities(value).replace(/[\u0000-\u0020]+/g, "");
  return SVG_JS_SCHEME_RE.test(normalized);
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

function hasUnsafeSvgContent(svg: string): boolean {
  const len = svg.length;
  let i = 0;

  while (i < len) {
    const lt = svg.indexOf("<", i);
    if (lt === -1 || lt + 1 >= len) break;

    if (svg.startsWith("<!--", lt)) {
      const end = svg.indexOf("-->", lt + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }
    if (svg.startsWith("<![CDATA[", lt)) {
      const end = svg.indexOf("]]>", lt + 9);
      i = end === -1 ? len : end + 3;
      continue;
    }

    const nextCode = svg.charCodeAt(lt + 1);
    if (!isTagStartChar(nextCode)) {
      i = lt + 1;
      continue;
    }

    let pos = lt + 1;
    while (pos < len && isTagNameChar(svg.charCodeAt(pos))) pos++;
    const tagLocal = localXmlName(svg.slice(lt + 1, pos));
    if (tagLocal === "script" || tagLocal === "foreignobject") {
      return true;
    }

    let selfClosing = false;
    while (pos < len) {
      while (pos < len && isAsciiSpace(svg.charCodeAt(pos))) pos++;
      if (pos >= len) break;

      const ch = svg.charCodeAt(pos);
      if (ch === 62) {
        pos++;
        break;
      }
      if (ch === 47) {
        pos++;
        if (pos < len && svg.charCodeAt(pos) === 62) {
          selfClosing = true;
          pos++;
          break;
        }
        continue;
      }

      const attrStart = pos;
      while (pos < len) {
        const c = svg.charCodeAt(pos);
        if (isAsciiSpace(c) || c === 61 || c === 62 || c === 47) break;
        pos++;
      }
      const attrName = svg.slice(attrStart, pos);
      while (pos < len && isAsciiSpace(svg.charCodeAt(pos))) pos++;

      if (pos < len && svg.charCodeAt(pos) === 61) {
        if (SVG_EVENT_ATTR_RE.test(attrName) || SVG_EVENT_ATTR_RE.test(localXmlName(attrName))) {
          return true;
        }
        pos++;
        while (pos < len && isAsciiSpace(svg.charCodeAt(pos))) pos++;
        if (pos < len) {
          const q = svg.charCodeAt(pos);
          let valStart: number;
          let valEnd: number;
          if (q === 34 || q === 39) {
            pos++;
            valStart = pos;
            const closeQuote = svg.indexOf(q === 34 ? '"' : "'", pos);
            valEnd = closeQuote === -1 ? len : closeQuote;
            pos = closeQuote === -1 ? len : closeQuote + 1;
          } else {
            valStart = pos;
            while (pos < len) {
              const c = svg.charCodeAt(pos);
              if (isAsciiSpace(c) || c === 62) break;
              pos++;
            }
            valEnd = pos;
          }
          if (containsJsScheme(svg.slice(valStart, valEnd))) {
            return true;
          }
        }
      } else if (attrStart === pos) {
        pos++;
      }
    }

    if (tagLocal === "style" && !selfClosing && pos < len) {
      const rest = svg.slice(pos);
      const closeMatch = /<\/(?:[A-Za-z_][\w.-]*:)?style\s*>/i.exec(rest);
      const styleEnd = closeMatch ? pos + closeMatch.index : len;
      if (containsJsScheme(svg.slice(pos, styleEnd))) {
        return true;
      }
      pos = closeMatch ? styleEnd + closeMatch[0].length : len;
    }

    i = pos;
  }

  return false;
}

export function isAcceptableSvg(svg: string): boolean {
  return (
    svg.trim().length > 0 &&
    utf8Length(svg) <= MAX_SVG_BYTES &&
    SVG_OPEN_TAG_RE.test(svg) &&
    !SVG_FORBIDDEN_DECL_RE.test(svg) &&
    !hasUnsafeSvgContent(svg)
  );
}

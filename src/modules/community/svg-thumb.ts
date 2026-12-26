const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

interface RootSvgTag {
  nameEnd: number;
  prefix: string | null;
  hasXmlns: boolean;
  hasXmlnsXlink: boolean;
}

function isAsciiSpace(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 12 || code === 13;
}

function isTagStartChar(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95;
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

function findRootSvgTag(doc: string): RootSvgTag | null {
  const len = doc.length;
  let i = 0;

  while (i < len) {
    while (i < len && isAsciiSpace(doc.charCodeAt(i))) i++;
    if (i >= len || doc.charCodeAt(i) !== 60) return null;

    if (doc.startsWith("<!--", i)) {
      if (doc.startsWith("<!-->", i) || doc.startsWith("<!--->", i)) return null;
      const end = doc.indexOf("-->", i + 4);
      if (end === -1 || doc.slice(i + 4, end).includes("--!>")) return null;
      i = end + 3;
      continue;
    }

    if (doc.startsWith("<?", i)) {
      const end = doc.indexOf("?>", i + 2);
      if (end === -1) return null;
      i = end + 2;
      continue;
    }

    if (doc.startsWith("<!", i)) return null;

    let pos = i + 1;
    if (pos >= len || !isTagStartChar(doc.charCodeAt(pos))) return null;
    while (pos < len && isTagNameChar(doc.charCodeAt(pos))) pos++;

    const rawName = doc.slice(i + 1, pos);
    const nameEnd = pos;
    const colon = rawName.lastIndexOf(":");
    const prefix = colon >= 0 ? rawName.slice(0, colon) : null;
    const local = (colon >= 0 ? rawName.slice(colon + 1) : rawName).toLowerCase();
    if (local !== "svg") return null;

    const requiredXmlnsAttr = prefix ? `xmlns:${prefix}` : "xmlns";
    let hasXmlns = false;
    let hasXmlnsXlink = false;

    while (pos < len) {
      while (pos < len && isAsciiSpace(doc.charCodeAt(pos))) pos++;
      if (pos >= len) return null;

      const ch = doc.charCodeAt(pos);
      if (ch === 62) {
        return { nameEnd, prefix, hasXmlns, hasXmlnsXlink };
      }
      if (ch === 47) {
        if (pos + 1 < len && doc.charCodeAt(pos + 1) === 62) {
          return { nameEnd, prefix, hasXmlns, hasXmlnsXlink };
        }
        return null;
      }
      if (!isTagStartChar(ch)) return null;

      const attrStart = pos;
      pos++;
      while (pos < len && isTagNameChar(doc.charCodeAt(pos))) pos++;
      const attrName = doc.slice(attrStart, pos);

      while (pos < len && isAsciiSpace(doc.charCodeAt(pos))) pos++;
      if (pos >= len) return null;

      if (doc.charCodeAt(pos) === 61) {
        if (attrName === requiredXmlnsAttr) hasXmlns = true;
        if (attrName === "xmlns:xlink") hasXmlnsXlink = true;
        pos++;
        while (pos < len && isAsciiSpace(doc.charCodeAt(pos))) pos++;
        if (pos >= len) return null;

        const q = doc.charCodeAt(pos);
        if (q === 34 || q === 39) {
          const closeQuote = doc.indexOf(q === 34 ? '"' : "'", pos + 1);
          if (closeQuote === -1) return null;
          pos = closeQuote + 1;
        } else {
          while (pos < len) {
            const c = doc.charCodeAt(pos);
            if (isAsciiSpace(c) || c === 62 || c === 47) break;
            pos++;
          }
        }
      }
    }

    return null;
  }

  return null;
}

export function svgDataUri(svg: string): string {
  let doc = svg.trim();
  const root = findRootSvgTag(doc);
  if (root) {
    const missing: string[] = [];
    if (!root.hasXmlns) {
      const xmlnsAttr = root.prefix ? `xmlns:${root.prefix}` : "xmlns";
      missing.push(`${xmlnsAttr}="${SVG_NS}"`);
    }
    if (/\bxlink:/.test(doc) && !root.hasXmlnsXlink) {
      missing.push(`xmlns:xlink="${XLINK_NS}"`);
    }
    if (missing.length > 0) {
      doc = `${doc.slice(0, root.nameEnd)} ${missing.join(" ")}${doc.slice(root.nameEnd)}`;
    }
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(doc)}`;
}

const WIN1252_C1: Record<number, number> = {
  0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026,
  0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160,
  0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019,
  0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014,
  0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153,
  0x9e: 0x017e, 0x9f: 0x0178,
};

const NAMED_CHAR_REFS: Record<string, string> = {
  amp: "&", AMP: "&", lt: "<", LT: "<", gt: ">", GT: ">", quot: '"', QUOT: '"', apos: "'",
  nbsp: "\u00a0", ensp: "\u2002", emsp: "\u2003", thinsp: "\u2009", hairsp: "\u200a",
  shy: "\u00ad", zwnj: "\u200c", zwj: "\u200d", lrm: "\u200e", rlm: "\u200f",
  Tab: "\t", NewLine: "\n",
  ndash: "\u2013", mdash: "\u2014", lsquo: "\u2018", rsquo: "\u2019", sbquo: "\u201a",
  ldquo: "\u201c", rdquo: "\u201d", bdquo: "\u201e", lsaquo: "\u2039", rsaquo: "\u203a",
  laquo: "\u00ab", raquo: "\u00bb", hellip: "\u2026", prime: "\u2032", Prime: "\u2033",
  bull: "\u2022", middot: "\u00b7", sect: "\u00a7", para: "\u00b6",
  dagger: "\u2020", Dagger: "\u2021", permil: "\u2030", iexcl: "\u00a1", iquest: "\u00bf",
  copy: "\u00a9", COPY: "\u00a9", reg: "\u00ae", REG: "\u00ae", trade: "\u2122", TRADE: "\u2122",
  euro: "\u20ac", pound: "\u00a3", yen: "\u00a5", cent: "\u00a2", curren: "\u00a4",
  deg: "\u00b0", micro: "\u00b5", not: "\u00ac", brvbar: "\u00a6", macr: "\u00af",
  acute: "\u00b4", cedil: "\u00b8", uml: "\u00a8", ordf: "\u00aa", ordm: "\u00ba",
  sup1: "\u00b9", sup2: "\u00b2", sup3: "\u00b3", frac14: "\u00bc", frac12: "\u00bd", frac34: "\u00be",
  times: "\u00d7", divide: "\u00f7", plusmn: "\u00b1", minus: "\u2212",
  ne: "\u2260", le: "\u2264", ge: "\u2265", approx: "\u2248", equiv: "\u2261",
  infin: "\u221e", sum: "\u2211", prod: "\u220f", radic: "\u221a", int: "\u222b",
  part: "\u2202", empty: "\u2205", nabla: "\u2207", isin: "\u2208", notin: "\u2209",
  cap: "\u2229", cup: "\u222a", sub: "\u2282", sup: "\u2283", sube: "\u2286", supe: "\u2287",
  and: "\u2227", or: "\u2228", oplus: "\u2295", otimes: "\u2297", perp: "\u22a5", sdot: "\u22c5",
  forall: "\u2200", exist: "\u2203", sim: "\u223c", cong: "\u2245", asymp: "\u2248",
  larr: "\u2190", uarr: "\u2191", rarr: "\u2192", darr: "\u2193", harr: "\u2194",
  lArr: "\u21d0", uArr: "\u21d1", rArr: "\u21d2", dArr: "\u21d3", hArr: "\u21d4", crarr: "\u21b5",
  num: "#", excl: "!", dollar: "$", percnt: "%", lpar: "(", rpar: ")", ast: "*", plus: "+",
  comma: ",", period: ".", sol: "/", colon: ":", semi: ";", equals: "=", quest: "?", commat: "@",
  lsqb: "[", bsol: "\\", rsqb: "]", Hat: "^", lowbar: "_", grave: "`", lcub: "{", verbar: "|",
  rcub: "}", tilde: "\u02dc", circ: "\u02c6",
  alpha: "\u03b1", beta: "\u03b2", gamma: "\u03b3", delta: "\u03b4", epsilon: "\u03b5",
  zeta: "\u03b6", eta: "\u03b7", theta: "\u03b8", iota: "\u03b9", kappa: "\u03ba",
  lambda: "\u03bb", mu: "\u03bc", nu: "\u03bd", xi: "\u03be", omicron: "\u03bf",
  pi: "\u03c0", rho: "\u03c1", sigma: "\u03c3", tau: "\u03c4", upsilon: "\u03c5",
  phi: "\u03c6", chi: "\u03c7", psi: "\u03c8", omega: "\u03c9",
  Alpha: "\u0391", Beta: "\u0392", Gamma: "\u0393", Delta: "\u0394", Theta: "\u0398",
  Lambda: "\u039b", Pi: "\u03a0", Sigma: "\u03a3", Phi: "\u03a6", Psi: "\u03a8", Omega: "\u03a9",
  Agrave: "\u00c0", Aacute: "\u00c1", Acirc: "\u00c2", Atilde: "\u00c3", Auml: "\u00c4",
  Aring: "\u00c5", AElig: "\u00c6", Ccedil: "\u00c7", Egrave: "\u00c8", Eacute: "\u00c9",
  Ecirc: "\u00ca", Euml: "\u00cb", Igrave: "\u00cc", Iacute: "\u00cd", Icirc: "\u00ce",
  Iuml: "\u00cf", Ntilde: "\u00d1", Ograve: "\u00d2", Oacute: "\u00d3", Ocirc: "\u00d4",
  Otilde: "\u00d5", Ouml: "\u00d6", Oslash: "\u00d8", Ugrave: "\u00d9", Uacute: "\u00da",
  Ucirc: "\u00db", Uuml: "\u00dc", szlig: "\u00df",
  agrave: "\u00e0", aacute: "\u00e1", acirc: "\u00e2", atilde: "\u00e3", auml: "\u00e4",
  aring: "\u00e5", aelig: "\u00e6", ccedil: "\u00e7", egrave: "\u00e8", eacute: "\u00e9",
  ecirc: "\u00ea", euml: "\u00eb", igrave: "\u00ec", iacute: "\u00ed", icirc: "\u00ee",
  iuml: "\u00ef", ntilde: "\u00f1", ograve: "\u00f2", oacute: "\u00f3", ocirc: "\u00f4",
  otilde: "\u00f5", ouml: "\u00f6", oslash: "\u00f8", ugrave: "\u00f9", uacute: "\u00fa",
  ucirc: "\u00fb", uuml: "\u00fc", yuml: "\u00ff",
  OElig: "\u0152", oelig: "\u0153", Scaron: "\u0160", scaron: "\u0161", Yuml: "\u0178",
  // Common HTML5 aliases, comparison/math symbols, arrows, bullets, and checkmarks
  leq: "\u2264", geq: "\u2265", neq: "\u2260", pm: "\u00b1", mp: "\u2213", div: "\u00f7",
  cdot: "\u010b", centerdot: "\u00b7", CenterDot: "\u00b7", ll: "\u226a", gg: "\u226b",
  simeq: "\u2243", prop: "\u221d", propto: "\u221d", ang: "\u2220", angle: "\u2220",
  there4: "\u2234", therefore: "\u2234", becaus: "\u2235", because: "\u2235",
  check: "\u2713", checkmark: "\u2713", cross: "\u2717", bullet: "\u2022",
  star: "\u2606", starf: "\u2605", bigstar: "\u2605", loz: "\u25ca",
  hearts: "\u2665", spades: "\u2660", clubs: "\u2663", diams: "\u2666",
  endash: "\u2013", emdash: "\u2014", dash: "\u2010", hyphen: "\u2010",
  mldr: "\u2026", vellip: "\u22ee", ctdot: "\u22ef", oline: "\u203e", frasl: "\u2044",
  NonBreakingSpace: "\u00a0", ZeroWidthSpace: "\u200b",
  lsquor: "\u201a", rsquor: "\u2019", ldquor: "\u201e", rdquor: "\u201d",
  OpenCurlyQuote: "\u2018", CloseCurlyQuote: "\u2019",
  OpenCurlyDoubleQuote: "\u201c", CloseCurlyDoubleQuote: "\u201d",
  LeftArrow: "\u2190", RightArrow: "\u2192", UpArrow: "\u2191", DownArrow: "\u2193",
  LeftRightArrow: "\u2194", DoubleLeftArrow: "\u21d0", DoubleRightArrow: "\u21d2",
  DoubleLeftRightArrow: "\u21d4", longrightarrow: "\u27f6", longleftarrow: "\u27f5",
  Longrightarrow: "\u27f9", Longleftarrow: "\u27f8", Longleftrightarrow: "\u27fa",
  mapsto: "\u21a6", vert: "|", VerticalBar: "\u2223",
  frac13: "\u2153", frac23: "\u2154", frac15: "\u2155", frac25: "\u2156", frac35: "\u2157",
  frac45: "\u2158", frac16: "\u2159", frac56: "\u215a", frac18: "\u215b", frac38: "\u215c",
  frac58: "\u215d", frac78: "\u215e",
};

const CHAR_REF_RE = /&(?:#(\d+)|#[xX]([0-9a-fA-F]+)|([A-Za-z][A-Za-z0-9]*));/g;

const IGNORED_RAW_TAGS = new Set(["script", "style", "noscript"]);

const KNOWN_HTML_TAGS = new Set(
  "a abbr acronym address applet area article aside audio b base basefont bdi bdo bgsound big blink blockquote body br button canvas caption center cite code col colgroup data datalist dd del details dfn dialog dir div dl dt em embed fieldset figcaption figure font footer form frame frameset h1 h2 h3 h4 h5 h6 head header hgroup hr html i iframe image img input ins isindex kbd keygen label legend li link listing main map mark marquee math menu menuitem meta meter multicol nav nextid nobr noembed noframes noscript object ol optgroup option output p param picture plaintext pre progress q rb rp rt rtc ruby s samp script search section select slot small source spacer span strike strong style sub summary sup svg table tbody td template textarea tfoot th thead time title tr track tt u ul var video wbr xmp".split(" "),
);

const BLOCK_TAGS = new Set([
  "p", "div", "li", "ul", "ol", "h1", "h2", "h3", "h4", "h5", "h6",
  "tr", "td", "th", "table", "blockquote", "pre", "section", "article",
  "aside", "header", "footer", "figure", "figcaption", "dd", "dt", "dl", "br",
]);

const PARAGRAPH_CLOSING_TAGS = new Set([
  "div", "section", "article", "main", "aside", "header", "footer", "nav",
  "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "table",
  "blockquote", "pre", "hr", "form", "body", "html",
]);

interface ScannedTag {
  name: string;
  closing: boolean;
  selfClosing: boolean;
  hasAttrs: boolean;
  attrs: Record<string, string>;
  end: number;
}

function isWs(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d || code === 0x0c;
}

function isAsciiLetter(code: number): boolean {
  return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);
}

function isTagNameChar(code: number): boolean {
  return isAsciiLetter(code) || (code >= 0x30 && code <= 0x39) || code === 0x2d || code === 0x3a;
}

function decodeNumericCodePoint(cp: number): string {
  if (!Number.isFinite(cp) || cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
    return "\uFFFD";
  }
  const mapped = WIN1252_C1[cp];
  return String.fromCodePoint(mapped ?? cp);
}

export function decodeHtmlEntities(input: string): string {
  if (!input.includes("&")) return input;
  return input.replace(CHAR_REF_RE, (match, dec?: string, hex?: string, named?: string) => {
    if (dec !== undefined) return decodeNumericCodePoint(Number.parseInt(dec, 10));
    if (hex !== undefined) return decodeNumericCodePoint(Number.parseInt(hex, 16));
    return named ? (NAMED_CHAR_REFS[named] ?? match) : match;
  });
}

function hasHtmlTag(html: string): boolean {
  const lastGt = html.lastIndexOf(">");
  if (lastGt === -1) return false;
  let pos = 0;
  while (pos < lastGt) {
    const lt = html.indexOf("<", pos);
    if (lt === -1 || lt >= lastGt) return false;
    const next = html.charCodeAt(lt + 1);
    if (isAsciiLetter(next) || next === 0x21 || next === 0x2f || next === 0x3f) {
      return true;
    }
    pos = lt + 1;
  }
  return false;
}

function findClosingRawTag(
  html: string,
  lowerTag: string,
  from: number,
): { found: boolean; contentEnd: number; afterEnd: number } {
  const len = html.length;
  const tagLen = lowerTag.length;
  let pos = from;

  while (pos < len) {
    const idx = html.indexOf("</", pos);
    if (idx === -1) return { found: false, contentEnd: len, afterEnd: len };
    const nameEnd = idx + 2 + tagLen;
    if (nameEnd <= len && html.slice(idx + 2, nameEnd).toLowerCase() === lowerTag) {
      let cursor = nameEnd;
      while (cursor < len && isWs(html.charCodeAt(cursor))) cursor += 1;
      if (cursor < len && html[cursor] === ">") {
        return { found: true, contentEnd: idx, afterEnd: cursor + 1 };
      }
    }
    pos = idx + 2;
  }

  return { found: false, contentEnd: len, afterEnd: len };
}

function scanUnquotedAttrEnd(html: string, start: number): number {
  let pos = start;
  while (pos < html.length) {
    const c = html.charCodeAt(pos);
    if (isWs(c) || c === 0x3e || (c === 0x2f && html[pos + 1] === ">")) break;
    pos += 1;
  }
  return pos;
}

function isUnclosedAttrQuote(html: string, valStart: number, valEnd: number): boolean {
  if (valEnd === -1) return true;
  let gtPos = -1;
  let ltPos = -1;
  for (let i = valStart; i < valEnd; i += 1) {
    const c = html.charCodeAt(i);
    if (c === 0x3e && gtPos === -1) gtPos = i;
    else if (c === 0x3c && ltPos === -1) ltPos = i;
    if (gtPos !== -1 && ltPos !== -1) break;
  }
  if (gtPos !== -1 && (ltPos === -1 || gtPos < ltPos)) {
    for (let i = gtPos + 1; i + 1 < valEnd; i += 1) {
      if (html.charCodeAt(i) === 0x3c && html.charCodeAt(i + 1) === 0x2f) return true;
    }
  }
  return false;
}

function scanHtmlTag(html: string, start: number, parseAttrs: boolean): ScannedTag | null {
  const len = html.length;
  let pos = start + 1;
  if (pos >= len) return null;

  const closing = html[pos] === "/";
  if (closing) pos += 1;

  if (pos >= len || !isAsciiLetter(html.charCodeAt(pos))) return null;
  const nameStart = pos;
  while (pos < len && isTagNameChar(html.charCodeAt(pos))) pos += 1;
  const name = html.slice(nameStart, pos).toLowerCase();

  if (!closing && (name === "http:" || name === "https:") && html.startsWith("//", pos)) return null;
  if (pos < len) {
    const afterName = html.charCodeAt(pos);
    if (!isWs(afterName) && afterName !== 0x3e && (closing || afterName !== 0x2f)) return null;
  }

  const attrs: Record<string, string> = {};
  let selfClosing = false;
  let hasAttrs = false;

  while (pos < len) {
    while (pos < len && isWs(html.charCodeAt(pos))) pos += 1;
    if (pos >= len) break;

    const ch = html[pos]!;
    if (ch === ">") return { name, closing, selfClosing, hasAttrs, attrs, end: pos + 1 };
    if (ch === "/") {
      if (html[pos + 1] === ">") {
        selfClosing = true;
        return { name, closing, selfClosing, hasAttrs, attrs, end: pos + 2 };
      }
      pos += 1;
      continue;
    }

    const attrStart = pos;
    while (pos < len) {
      const c = html.charCodeAt(pos);
      if (isWs(c) || c === 0x3d || c === 0x3e || c === 0x2f) break;
      pos += 1;
    }
    if (pos === attrStart) {
      pos += 1;
      continue;
    }
    hasAttrs = true;
    const attrName = parseAttrs ? html.slice(attrStart, pos).toLowerCase() : "";

    while (pos < len && isWs(html.charCodeAt(pos))) pos += 1;
    let attrVal = "";
    if (html[pos] === "=") {
      pos += 1;
      while (pos < len && isWs(html.charCodeAt(pos))) pos += 1;
      const q = html[pos];
      if (q === '"' || q === "'") {
        pos += 1;
        const valStart = pos;
        const valEnd = html.indexOf(q, pos);
        if (isUnclosedAttrQuote(html, valStart, valEnd)) {
          pos = scanUnquotedAttrEnd(html, pos);
          if (parseAttrs) attrVal = html.slice(valStart, pos);
        } else {
          if (parseAttrs) attrVal = html.slice(valStart, valEnd);
          pos = valEnd + 1;
        }
      } else {
        const valStart = pos;
        pos = scanUnquotedAttrEnd(html, pos);
        if (parseAttrs) attrVal = html.slice(valStart, pos);
      }
    }

    if (parseAttrs && attrName && !(attrName in attrs)) {
      attrs[attrName] = decodeHtmlEntities(attrVal);
    }
  }

  return { name, closing, selfClosing, hasAttrs, attrs, end: len };
}

function skipSpecialMarkup(html: string, pos: number): number {
  if (html.startsWith("<!--", pos)) {
    const end = html.indexOf("-->", pos + 4);
    return end === -1 ? html.length : end + 3;
  }
  if (html.startsWith("<![CDATA[", pos)) {
    const end = html.indexOf("]]>", pos + 9);
    return end === -1 ? html.length : end + 3;
  }
  const end = html.indexOf(">", pos + 2);
  return end === -1 ? html.length : end + 1;
}

export function extractHtmlTagAttrs(html: string, tagName: string): Array<Record<string, string>> {
  const target = tagName.toLowerCase();
  const len = html.length;
  const results: Array<Record<string, string>> = [];
  const missingClosingRawTags = new Set<string>();
  let pos = 0;

  while (pos < len) {
    const lt = html.indexOf("<", pos);
    if (lt === -1) break;

    const next = html[lt + 1];
    if (next === "!" || next === "?") {
      pos = skipSpecialMarkup(html, lt);
      continue;
    }

    const tag = scanHtmlTag(html, lt, true);
    if (!tag) {
      pos = lt + 1;
      continue;
    }

    pos = tag.end;
    if (!tag.closing && !tag.selfClosing && IGNORED_RAW_TAGS.has(tag.name)) {
      if (!missingClosingRawTags.has(tag.name)) {
        const closing = findClosingRawTag(html, tag.name, pos);
        if (closing.found) {
          pos = closing.afterEnd;
        } else {
          missingClosingRawTags.add(tag.name);
        }
      }
      continue;
    }

    if (!tag.closing && tag.name === target) {
      results.push(tag.attrs);
    }
  }

  return results;
}

export function htmlToText(html: string): string {
  if (!html) return "";
  if (!hasHtmlTag(html)) {
    return decodeHtmlEntities(html).replace(/\s+/g, " ").trim();
  }

  const len = html.length;
  const missingClosingRawTags = new Set<string>();
  let out = "";
  let pos = 0;

  while (pos < len) {
    const lt = html.indexOf("<", pos);
    if (lt === -1) {
      out += decodeHtmlEntities(html.slice(pos));
      break;
    }

    if (lt > pos) {
      out += decodeHtmlEntities(html.slice(pos, lt));
    }

    const next = html[lt + 1];
    if (next === "!" || next === "?") {
      pos = skipSpecialMarkup(html, lt);
      continue;
    }

    const tag = scanHtmlTag(html, lt, false);
    if (!tag) {
      out += "<";
      pos = lt + 1;
      continue;
    }

    const isKnownHtml =
      KNOWN_HTML_TAGS.has(tag.name) ||
      tag.hasAttrs ||
      tag.selfClosing ||
      tag.name.includes("-") ||
      tag.name.includes(":");
    if (!isKnownHtml) {
      out += decodeHtmlEntities(html.slice(lt, tag.end));
      pos = tag.end;
      continue;
    }

    if (!tag.closing && !tag.selfClosing && IGNORED_RAW_TAGS.has(tag.name)) {
      if (!missingClosingRawTags.has(tag.name)) {
        const closing = findClosingRawTag(html, tag.name, tag.end);
        if (closing.found) {
          pos = closing.afterEnd;
          continue;
        }
        missingClosingRawTags.add(tag.name);
      }
      out += decodeHtmlEntities(html.slice(lt, tag.end));
      pos = tag.end;
      continue;
    }

    pos = tag.end;
    if (BLOCK_TAGS.has(tag.name)) {
      out += "\n";
    }
  }

  return out.replace(/\s+/g, " ").trim();
}

export interface HtmlPageExcerpt {
  title: string;
  metaDescription: string;
  paragraphs: string[];
}

export function extractHtmlPageExcerpt(
  html: string,
  options: { maxParagraphs?: number; minParagraphLength?: number } = {},
): HtmlPageExcerpt {
  const maxParagraphs = options.maxParagraphs ?? 2;
  const minParagraphLength = options.minParagraphLength ?? 50;
  const len = html.length;
  let pos = 0;
  let title: string | null = null;
  let metaDesc = "";
  let ogDesc = "";
  const paragraphs: string[] = [];
  let inParagraph = false;
  let paragraphBuf = "";

  const flushParagraph = () => {
    if (!inParagraph) return;
    inParagraph = false;
    if (paragraphs.length < maxParagraphs) {
      const text = paragraphBuf.replace(/\s+/g, " ").trim();
      if (text.length >= minParagraphLength) paragraphs.push(text);
    }
    paragraphBuf = "";
  };

  while (pos < len) {
    const lt = html.indexOf("<", pos);
    if (lt === -1) {
      if (inParagraph) paragraphBuf += decodeHtmlEntities(html.slice(pos));
      break;
    }

    if (lt > pos && inParagraph) {
      paragraphBuf += decodeHtmlEntities(html.slice(pos, lt));
    }

    const next = html[lt + 1];
    if (next === "!" || next === "?") {
      pos = skipSpecialMarkup(html, lt);
      continue;
    }

    const tag = scanHtmlTag(html, lt, true);
    if (!tag) {
      if (inParagraph) paragraphBuf += "<";
      pos = lt + 1;
      continue;
    }

    pos = tag.end;

    if (!tag.closing && !tag.selfClosing && IGNORED_RAW_TAGS.has(tag.name)) {
      pos = findClosingRawTag(html, tag.name, pos).afterEnd;
      continue;
    }

    if (!tag.closing && !tag.selfClosing && tag.name === "title") {
      const rawTitle = findClosingRawTag(html, "title", pos);
      if (title === null) {
        title = decodeHtmlEntities(html.slice(pos, rawTitle.contentEnd)).trim();
      }
      pos = rawTitle.afterEnd;
      continue;
    }

    if (!tag.closing && tag.name === "meta") {
      const content = tag.attrs.content?.trim() ?? "";
      if (content) {
        const metaName = tag.attrs.name?.toLowerCase();
        const metaProp = tag.attrs.property?.toLowerCase();
        if (metaName === "description" && !metaDesc) metaDesc = content;
        if (metaProp === "og:description" && !ogDesc) ogDesc = content;
      }
      continue;
    }

    if (tag.name === "p") {
      if (tag.closing) {
        flushParagraph();
      } else if (!tag.selfClosing) {
        flushParagraph();
        if (paragraphs.length < maxParagraphs) inParagraph = true;
      }
      continue;
    }

    if (inParagraph) {
      if (tag.name === "br") {
        paragraphBuf += " ";
      } else if (PARAGRAPH_CLOSING_TAGS.has(tag.name)) {
        flushParagraph();
      }
    }
  }

  flushParagraph();

  return {
    title: title ?? "",
    metaDescription: metaDesc || ogDesc,
    paragraphs,
  };
}

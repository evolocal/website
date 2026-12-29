import type { LinkDefinition, PhrasingContent } from "@/components/ui/markdown-ast";
import {
  ASCII_PUNCT_RE,
  countRun,
  decodeEntityAt,
  extractPlainAlt,
  findClosingBackticks,
  findMatchingBracket,
  mergeAdjacentText,
  normalizeRefLabel,
  parseInlineLinkTail,
  trimGfmAutolink,
} from "@/components/ui/markdown-inline-helpers";

const UNICODE_PUNCT_RE = /[\p{P}\p{S}]/u;
const WHITESPACE_RE = /\s/u;
const ANGLE_URI_RE = /^<([a-zA-Z][a-zA-Z0-9+.-]{1,31}:[^\s<>]*)>/;
const ANGLE_EMAIL_RE =
  /^<([a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*)>/;
const INLINE_HTML_RE =
  /^(?:<!--[\s\S]*?-->|<\/[A-Za-z][A-Za-z0-9-]*\s*>|<[A-Za-z][A-Za-z0-9-]*(?:\s+[A-Za-z_:][A-Za-z0-9_.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?>)/;
const BARE_URL_RE = /^(?:https?:\/\/[^\s<]+|www\.[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+[^\s<]*)/;
const BARE_EMAIL_RE = /^[a-zA-Z0-9._+-]+@[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\.[a-zA-Z0-9-]+/;
const EMAIL_LOCAL_CHAR_RE = /^[a-zA-Z0-9._+-]$/;
const FOOTNOTE_REF_RE = /^\[\^([^\]\s[\]]+)\]/;
const EMPTY_FOOTNOTE_IDS: ReadonlySet<string> = new Set();

interface DelimiterState {
  char: "*" | "_" | "~";
  count: number;
  origCount: number;
  canOpen: boolean;
  canClose: boolean;
}

interface InlineToken {
  node: PhrasingContent;
  prev: InlineToken | null;
  next: InlineToken | null;
  delim?: DelimiterState;
}

function isWhitespaceChar(ch: string): boolean {
  return ch === "" || WHITESPACE_RE.test(ch);
}

function isPunctuationChar(ch: string): boolean {
  return ch !== "" && UNICODE_PUNCT_RE.test(ch);
}

interface TokenList {
  head: InlineToken | null;
  tail: InlineToken | null;
}

function unlinkToken(token: InlineToken, list: TokenList): void {
  if (token.prev) token.prev.next = token.next;
  else list.head = token.next;
  if (token.next) token.next.prev = token.prev;
  else list.tail = token.prev;
}

function canMatchDelimiters(opener: DelimiterState, closer: DelimiterState): boolean {
  if (opener.char !== closer.char || !opener.canOpen || !closer.canClose) return false;
  if (opener.char === "~") return opener.origCount === closer.origCount;
  if (
    (opener.canClose || closer.canOpen) &&
    (opener.origCount + closer.origCount) % 3 === 0 &&
    (opener.origCount % 3 !== 0 || closer.origCount % 3 !== 0)
  ) {
    return false;
  }
  return true;
}

function resolveDelimiters(list: TokenList): PhrasingContent[] {
  let closer = list.head;
  while (closer) {
    if (!closer.delim || !closer.delim.canClose || closer.delim.count <= 0) {
      closer = closer.next;
      continue;
    }

    let opener = closer.prev;
    while (opener) {
      if (opener.delim && opener.delim.count > 0 && canMatchDelimiters(opener.delim, closer.delim)) {
        break;
      }
      opener = opener.prev;
    }

    if (!opener || !opener.delim) {
      closer = closer.next;
      continue;
    }

    const ch = closer.delim.char;
    const use = ch === "~" ? closer.delim.origCount : opener.delim.count >= 2 && closer.delim.count >= 2 ? 2 : 1;

    const inner: PhrasingContent[] = [];
    let cur = opener.next;
    while (cur && cur !== closer) {
      inner.push(cur.node);
      cur = cur.next;
    }

    const children = mergeAdjacentText(inner);
    const wrapped: PhrasingContent =
      ch === "~"
        ? { type: "delete", children }
        : use === 2
          ? { type: "strong", children }
          : { type: "emphasis", children };

    const wrappedToken: InlineToken = { node: wrapped, prev: opener, next: closer };
    opener.next = wrappedToken;
    closer.prev = wrappedToken;

    opener.delim.count -= use;
    closer.delim.count -= use;
    opener.node = { type: "text", value: ch.repeat(opener.delim.count) };
    closer.node = { type: "text", value: ch.repeat(closer.delim.count) };

    if (opener.delim.count === 0) unlinkToken(opener, list);
    if (closer.delim.count === 0) {
      const nextCloser = closer.next;
      unlinkToken(closer, list);
      closer = nextCloser;
    }
  }

  const out: PhrasingContent[] = [];
  let cur = list.head;
  while (cur) {
    out.push(cur.node);
    cur = cur.next;
  }
  return mergeAdjacentText(out);
}

function canStartBareEmail(src: string, pos: number): boolean {
  if (pos === 0) return true;
  const prev = src.charAt(pos - 1);
  if (prev === "_") {
    if (pos === 1) return true;
    const before = src.charAt(pos - 2);
    return !EMAIL_LOCAL_CHAR_RE.test(before) && (isWhitespaceChar(before) || isPunctuationChar(before));
  }
  if (EMAIL_LOCAL_CHAR_RE.test(prev) || prev === "@" || prev === "/") return false;
  return isWhitespaceChar(prev) || isPunctuationChar(prev);
}

function canStartBareAutolink(src: string, pos: number): boolean {
  if (pos === 0) return true;
  const prev = src.charAt(pos - 1);
  return (
    WHITESPACE_RE.test(prev) ||
    prev === "(" ||
    prev === "*" ||
    prev === "_" ||
    prev === "~" ||
    prev === ":" ||
    prev === "："
  );
}

function tryParseLinkOrImage(
  source: string,
  bracketStart: number,
  isImage: boolean,
  definitions: ReadonlyMap<string, LinkDefinition>,
  inLink: boolean,
): { node: PhrasingContent; next: number } | null {
  const closeBracket = findMatchingBracket(source, bracketStart);
  if (closeBracket === -1) return null;

  const label = source.slice(bracketStart + 1, closeBracket);
  let url: string | null = null;
  let title: string | undefined;
  let nextPos = closeBracket + 1;

  if (source[nextPos] === "(") {
    const tail = parseInlineLinkTail(source, nextPos);
    if (tail) {
      url = tail.url;
      title = tail.title;
      nextPos = tail.next;
    }
  } else if (source[nextPos] === "[") {
    const refClose = findMatchingBracket(source, nextPos);
    if (refClose !== -1) {
      const rawRef = source.slice(nextPos + 1, refClose);
      const def = definitions.get(normalizeRefLabel(rawRef || label));
      if (def) {
        url = def.url;
        title = def.title;
        nextPos = refClose + 1;
      }
    }
  } else {
    const def = definitions.get(normalizeRefLabel(label));
    if (def) {
      url = def.url;
      title = def.title;
    }
  }

  if (url === null) return null;

  if (isImage) {
    const alt = extractPlainAlt(parseInline(label, definitions, true));
    return {
      node: title !== undefined ? { type: "image", url, alt, title } : { type: "image", url, alt },
      next: nextPos,
    };
  }

  if (inLink) return null;
  const children = parseInline(label, definitions, true);
  return {
    node: title !== undefined ? { type: "link", url, title, children } : { type: "link", url, children },
    next: nextPos,
  };
}

export function parseInline(
  source: string,
  definitions: ReadonlyMap<string, LinkDefinition>,
  inLink = false,
  footnoteIds: ReadonlySet<string> = EMPTY_FOOTNOTE_IDS,
): PhrasingContent[] {
  const list: TokenList = { head: null, tail: null };
  const hasAt = !inLink && source.includes("@");

  const push = (node: PhrasingContent, delim?: DelimiterState) => {
    const token: InlineToken = { node, prev: list.tail, next: null, delim };
    if (list.tail) list.tail.next = token;
    else list.head = token;
    list.tail = token;
  };

  let i = 0;
  while (i < source.length) {
    const ch = source.charAt(i);

    if (ch === "\\") {
      const next = source[i + 1];
      if (next === "\n") {
        push({ type: "break" });
        i += 2;
        while (i < source.length && source[i] === " ") i += 1;
        continue;
      }
      if (next !== undefined && ASCII_PUNCT_RE.test(next)) {
        push({ type: "text", value: next });
        i += 2;
        continue;
      }
      push({ type: "text", value: "\\" });
      i += 1;
      continue;
    }

    if (ch === "\n") {
      let trailingSpaces = 0;
      const lastToken = list.tail;
      if (lastToken && lastToken.node.type === "text" && !lastToken.delim) {
        const match = / +$/.exec(lastToken.node.value);
        if (match) {
          trailingSpaces = match[0].length;
          lastToken.node.value = lastToken.node.value.slice(0, -trailingSpaces);
          if (lastToken.node.value.length === 0) {
            unlinkToken(lastToken, list);
          }
        }
      }
      if (trailingSpaces >= 2) push({ type: "break" });
      else push({ type: "text", value: "\n" });
      i += 1;
      while (i < source.length && source[i] === " ") i += 1;
      continue;
    }

    if (ch === "`") {
      const run = countRun(source, i, "`");
      const close = findClosingBackticks(source, i + run, run);
      if (close === -1) {
        push({ type: "text", value: "`".repeat(run) });
        i += run;
      } else {
        let content = source.slice(i + run, close).replace(/\n/g, " ");
        if (content.length >= 2 && content.startsWith(" ") && content.endsWith(" ") && /[^ ]/.test(content)) {
          content = content.slice(1, -1);
        }
        push({ type: "inlineCode", value: content });
        i = close + run;
      }
      continue;
    }

    if (ch === "!" && source[i + 1] === "[") {
      const parsed = tryParseLinkOrImage(source, i + 1, true, definitions, inLink);
      if (parsed) {
        push(parsed.node);
        i = parsed.next;
        continue;
      }
      push({ type: "text", value: "!" });
      i += 1;
      continue;
    }

    if (ch === "[" && !inLink) {
      if (footnoteIds.size > 0 && source.charAt(i + 1) === "^") {
        const fnRefMatch = FOOTNOTE_REF_RE.exec(source.slice(i));
        if (fnRefMatch && fnRefMatch[1]) {
          const label = fnRefMatch[1];
          const identifier = normalizeRefLabel(label);
          if (footnoteIds.has(identifier)) {
            push({ type: "footnoteReference", identifier, label });
            i += fnRefMatch[0].length;
            continue;
          }
        }
      }
      const parsed = tryParseLinkOrImage(source, i, false, definitions, inLink);
      if (parsed) {
        push(parsed.node);
        i = parsed.next;
        continue;
      }
      push({ type: "text", value: "[" });
      i += 1;
      continue;
    }

    if (ch === "<") {
      const slice = source.slice(i);
      const uriMatch = !inLink ? ANGLE_URI_RE.exec(slice) : null;
      if (uriMatch && uriMatch[1]) {
        push({ type: "link", url: uriMatch[1], children: [{ type: "text", value: uriMatch[1] }] });
        i += uriMatch[0].length;
        continue;
      }
      const emailMatch = !inLink ? ANGLE_EMAIL_RE.exec(slice) : null;
      if (emailMatch && emailMatch[1]) {
        push({
          type: "link",
          url: `mailto:${emailMatch[1]}`,
          children: [{ type: "text", value: emailMatch[1] }],
        });
        i += emailMatch[0].length;
        continue;
      }
      const htmlMatch = INLINE_HTML_RE.exec(slice);
      if (htmlMatch) {
        push({ type: "html", value: htmlMatch[0] });
        i += htmlMatch[0].length;
        continue;
      }
      push({ type: "text", value: "<" });
      i += 1;
      continue;
    }

    if (ch === "*" || ch === "_" || ch === "~") {
      const run = countRun(source, i, ch);
      const before = i > 0 ? source.charAt(i - 1) : "";
      const after = i + run < source.length ? source.charAt(i + run) : "";
      const beforeWs = isWhitespaceChar(before);
      const afterWs = isWhitespaceChar(after);
      const beforePunct = isPunctuationChar(before);
      const afterPunct = isPunctuationChar(after);
      const leftFlanking = !afterWs && (!afterPunct || beforeWs || beforePunct);
      const rightFlanking = !beforeWs && (!beforePunct || afterWs || afterPunct);

      if (ch === "~") {
        if ((run === 1 || run === 2) && (leftFlanking || rightFlanking)) {
          push(
            { type: "text", value: "~".repeat(run) },
            { char: "~", count: run, origCount: run, canOpen: leftFlanking, canClose: rightFlanking },
          );
        } else {
          push({ type: "text", value: "~".repeat(run) });
        }
        i += run;
        continue;
      }

      const canOpen = ch === "*" ? leftFlanking : leftFlanking && (!rightFlanking || beforePunct);
      const canClose = ch === "*" ? rightFlanking : rightFlanking && (!leftFlanking || afterPunct);
      push(
        { type: "text", value: ch.repeat(run) },
        canOpen || canClose ? { char: ch, count: run, origCount: run, canOpen, canClose } : undefined,
      );
      i += run;
      continue;
    }

    if (ch === "&") {
      const decoded = decodeEntityAt(source, i);
      if (decoded) {
        push({ type: "text", value: decoded.text });
        i += decoded.length;
        continue;
      }
      push({ type: "text", value: "&" });
      i += 1;
      continue;
    }

    if (!inLink && (ch === "h" || ch === "w") && canStartBareAutolink(source, i)) {
      const bareMatch = BARE_URL_RE.exec(source.slice(i));
      if (bareMatch) {
        const urlText = trimGfmAutolink(bareMatch[0]);
        if (urlText.length > 0) {
          const url = urlText.startsWith("www.") ? `http://${urlText}` : urlText;
          push({ type: "link", url, children: [{ type: "text", value: urlText }] });
          i += urlText.length;
          continue;
        }
      }
    }

    if (hasAt && EMAIL_LOCAL_CHAR_RE.test(ch) && canStartBareEmail(source, i)) {
      const emailMatch = BARE_EMAIL_RE.exec(source.slice(i));
      if (emailMatch) {
        let email = emailMatch[0];
        while (email.endsWith(".")) email = email.slice(0, -1);
        const afterEmail = source.slice(i + email.length);
        const invalidTldTail = /^_[a-zA-Z0-9]/.test(afterEmail);
        const domain = email.slice(email.indexOf("@") + 1);
        if (!invalidTldTail && domain.includes(".") && !email.endsWith("-") && !email.endsWith("_")) {
          push({ type: "link", url: `mailto:${email}`, children: [{ type: "text", value: email }] });
          i += email.length;
          continue;
        }
      }
    }

    let next = i + 1;
    while (next < source.length) {
      const c = source.charAt(next);
      if (
        c === "\\" ||
        c === "\n" ||
        c === "`" ||
        c === "[" ||
        c === "!" ||
        c === "<" ||
        c === "*" ||
        c === "_" ||
        c === "~" ||
        c === "&" ||
        (!inLink && (c === "h" || c === "w") && canStartBareAutolink(source, next)) ||
        (hasAt && EMAIL_LOCAL_CHAR_RE.test(c) && canStartBareEmail(source, next))
      ) {
        break;
      }
      next += 1;
    }
    push({ type: "text", value: source.slice(i, next) });
    i = next;
  }

  return resolveDelimiters(list);
}

const HEADING_PATTERN = /^ {0,3}(#{2,3})[ \t]+(.+?)\s*$/;
const FENCE_OPEN_PATTERN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE_PATTERN = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;

export interface ArticleHeading {
  level: 2 | 3;
  text: string;
  id: string;
}

export function extractHeadings(body: string): ArticleHeading[] {
  const headings: ArticleHeading[] = [];
  let openFence: { char: "`" | "~"; length: number } | null = null;

  for (const line of body.split(/\r?\n/)) {
    if (openFence) {
      const closeMatch = line.match(FENCE_CLOSE_PATTERN);
      const closeMarker = closeMatch?.[1];
      if (
        closeMarker &&
        closeMarker[0] === openFence.char &&
        closeMarker.length >= openFence.length
      ) {
        openFence = null;
      }
      continue;
    }

    const fenceMatch = line.match(FENCE_OPEN_PATTERN);
    const marker = fenceMatch?.[1];
    const info = fenceMatch?.[2];
    if (marker && info !== undefined) {
      const char = marker[0] === "~" ? "~" : "`";
      if (char === "~" || !info.includes("`")) {
        openFence = { char, length: marker.length };
        continue;
      }
    }

    const match = line.match(HEADING_PATTERN);
    const rawHeading = match?.[2];
    if (!match || rawHeading === undefined) continue;
    const text = rawHeading
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/[*_`]/g, "")
      .trim();
    if (!text) continue;
    headings.push({ level: match[1] === "###" ? 3 : 2, text, id: `h-${headings.length + 1}` });
  }
  return headings;
}

const HEADING_PATTERN = /^(#{2,3})\s+(.+?)\s*$/gm;

export interface ArticleHeading {
  level: 2 | 3;
  text: string;
  id: string;
}

export function extractHeadings(body: string): ArticleHeading[] {
  const headings: ArticleHeading[] = [];
  for (const match of body.matchAll(HEADING_PATTERN)) {
    const text = (match[2] as string)
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/[*_`]/g, "")
      .trim();
    if (!text) continue;
    headings.push({ level: match[1] === "###" ? 3 : 2, text, id: `h-${headings.length + 1}` });
  }
  return headings;
}

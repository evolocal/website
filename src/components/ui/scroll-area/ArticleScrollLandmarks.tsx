"use client";

import { useEffect } from "react";

import { usePageScrollbarActions, type PageLandmark } from "./PageScrollbarContext";

function extractFirstPreviewLine(heading: HTMLElement): string | undefined {
  let cursor = heading.nextElementSibling;
  while (cursor) {
    const tag = cursor.tagName;
    if (tag === "H1" || tag === "H2" || tag === "H3" || tag === "H4") {
      return undefined;
    }
    if (tag === "P" || tag === "BLOCKQUOTE" || tag === "UL" || tag === "OL") {
      const sourceEl = tag === "UL" || tag === "OL" ? cursor.querySelector("li") : cursor;
      const text = sourceEl?.textContent?.replace(/\s+/g, " ").trim();
      if (text) {
        return text.length > 120 ? `${text.slice(0, 120).trimEnd()}...` : text;
      }
    }
    cursor = cursor.nextElementSibling;
  }
  return undefined;
}

export function ArticleScrollLandmarks({
  selector = ".article-body h2[id], .article-body h3[id]",
  watchKey,
}: {
  selector?: string;
  watchKey?: string;
}) {
  const actions = usePageScrollbarActions();

  useEffect(() => {
    if (!actions) return;

    const collect = () => {
      const nodes = document.querySelectorAll<HTMLElement>(selector);
      const landmarks: PageLandmark[] = [];
      for (const el of nodes) {
        const title = el.textContent?.replace(/\s+/g, " ").trim() ?? "";
        if (!title || !el.id) continue;
        landmarks.push({
          id: el.id,
          element: el,
          title,
          preview: extractFirstPreviewLine(el),
          tag: el.tagName === "H3" ? "H3" : "H2",
          level: el.tagName === "H3" ? 3 : 2,
        });
      }
      actions.setLandmarks(landmarks);
    };

    collect();
    const frameId = window.requestAnimationFrame(collect);
    return () => {
      window.cancelAnimationFrame(frameId);
      actions.setLandmarks([]);
    };
  }, [actions, selector, watchKey]);

  return null;
}

"use client";

import { useRef } from "react";

import type { ArticleHeading } from "@/modules/content/markdown";

interface BlogOutlineMobileProps {
  headings: readonly ArticleHeading[];
  headingLabel: string;
  navAriaLabel: string;
}

export function BlogOutlineMobile({
  headings,
  headingLabel,
  navAriaLabel,
}: BlogOutlineMobileProps) {
  const detailsRef = useRef<HTMLDetailsElement>(null);

  if (headings.length === 0) return null;

  const closeOutline = () => {
    if (detailsRef.current) {
      detailsRef.current.open = false;
    }
  };

  return (
    <details ref={detailsRef} className="blog-outline-mobile">
      <summary className="blog-outline-mobile__summary min-h-11 py-3">{headingLabel}</summary>
      <nav aria-label={navAriaLabel}>
        <ol className="blog-outline-mobile__list">
          {headings.map((heading) => (
            <li key={heading.id} data-level={heading.level}>
              <a
                href={`#${heading.id}`}
                className="blog-outline-mobile__link min-h-11"
                onClick={closeOutline}
              >
                {heading.text}
              </a>
            </li>
          ))}
        </ol>
      </nav>
    </details>
  );
}

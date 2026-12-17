import type { ReactNode } from "react";

import "./docs-layout.css";
import "./docs-mobile-and-end.css";
import { ArticleScrollLandmarks } from "@/components/ui/scroll-area";
import { DocsArticleEnd } from "./docs-article-end";
import { DocsMobileNav } from "./docs-mobile-nav";
import { DocsOutline } from "./docs-outline";
import { DocsPageList } from "./docs-page-list";
import type { DocsHeading, DocsPageGroup, DocsPagerLink } from "./docs-types";

export interface DocsLayoutProps {
  groups: readonly DocsPageGroup[];
  currentHref: string;
  headings: readonly DocsHeading[];
  banner: ReactNode;
  previous?: DocsPagerLink | null;
  next?: DocsPagerLink | null;
  children: ReactNode;
}

export function DocsLayout({
  groups,
  currentHref,
  headings,
  banner,
  previous,
  next,
  children,
}: DocsLayoutProps) {
  return (
    <div className="docs-shell">
      <ArticleScrollLandmarks watchKey={currentHref} />
      <div className="docs-grid">
        <DocsPageList groups={groups} currentHref={currentHref} />

        <article className="docs-main">
          <div data-header-banner className="docs-banner">
            {banner}
          </div>

          <div className="docs-content">{children}</div>

          <DocsArticleEnd previous={previous} next={next} />
        </article>

        <DocsOutline headings={headings} />
      </div>

      <DocsMobileNav groups={groups} currentHref={currentHref} headings={headings} />
    </div>
  );
}

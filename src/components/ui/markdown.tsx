import Link from "next/link";
import { isValidElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Root } from "mdast";

import "./markdown-media.css";
import { ArticleFigure, ZoomableImage } from "@/components/ui/article-image";
import { MarkdownCell, MarkdownTable } from "@/components/ui/markdown-table";
import { visitMdast } from "@/components/ui/mdast-visit";
import { MermaidDiagram } from "@/components/ui/mermaid-diagram";
import { remarkReferences } from "@/components/ui/remark-references";
import { remarkTableLabels } from "@/components/ui/remark-table-labels";
import { ScrollArea } from "@/components/ui/scroll-area";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { localizePath } from "@/lib/i18n/routing";
import { asRoute } from "@/lib/routes";

function remarkHeadingIds() {
  return (tree: Root) => {
    let index = 0;
    visitMdast(tree, "heading", (node) => {
      index += 1;
      node.data = {
        ...node.data,
        hProperties: { ...(node.data?.hProperties ?? {}), id: `h-${index}` },
      };
    });
  };
}

function resolveAssetSrc(src: string | undefined, assetBasePath?: string): string | undefined {
  if (!src || !assetBasePath) return src;
  if (src.startsWith("/") || /^(?:https?:|data:)/i.test(src)) return src;
  const base = assetBasePath.endsWith("/") ? assetBasePath.slice(0, -1) : assetBasePath;
  const clean = src.startsWith("./") ? src.slice(2) : src;
  return `${base}/${clean}`;
}

function extractMermaidCode(children: ReactNode): string | null {
  if (!isValidElement<{ className?: string; children?: ReactNode }>(children)) return null;
  const className = children.props.className ?? "";
  if (!/\blanguage-mermaid\b/.test(className)) return null;
  const raw = children.props.children;
  if (typeof raw === "string") return raw.trim();
  if (Array.isArray(raw)) return raw.map((part) => (typeof part === "string" ? part : "")).join("").trim();
  return null;
}

function buildComponents(locale: Locale, assetBasePath?: string): Components {
  const opensInNewTab = getCommonMessages(locale).markdown.opensInNewTab;

  return {
    a: ({ node, href, title, className, children, ...rest }) => {
      void node;
      if (!href) return <>{children}</>;
      if (href.startsWith("#")) {
        return (
          <a href={href} title={title} className={className} {...rest}>
            {children}
          </a>
        );
      }
      if (href.startsWith("/")) {
        return (
          <Link href={asRoute(localizePath(href, locale))} title={title} className={className}>
            {children}
          </Link>
        );
      }
      return (
        <a href={href} title={title} className={className} target="_blank" rel="noopener noreferrer" {...rest}>
          {children}
          <span className="sr-only">{opensInNewTab}</span>
        </a>
      );
    },
    p: ({ node, className, children }) => {
      const onlyChild = node?.children.length === 1 ? node.children[0] : null;
      if (onlyChild && onlyChild.type === "element" && onlyChild.tagName === "img") {
        const rawSrc = typeof onlyChild.properties?.src === "string" ? onlyChild.properties.src : undefined;
        const alt = typeof onlyChild.properties?.alt === "string" ? onlyChild.properties.alt : "";
        const title = typeof onlyChild.properties?.title === "string" ? onlyChild.properties.title : undefined;
        const resolvedSrc = resolveAssetSrc(rawSrc, assetBasePath);
        if (resolvedSrc) {
          return <ArticleFigure src={resolvedSrc} alt={alt} title={title} locale={locale} />;
        }
      }
      return <p className={className}>{children}</p>;
    },
    img: ({ src, alt, title }) => {
      const resolvedSrc = resolveAssetSrc(typeof src === "string" ? src : undefined, assetBasePath);
      if (!resolvedSrc) return null;
      return <ZoomableImage src={resolvedSrc} alt={alt ?? ""} title={title} locale={locale} />;
    },
    pre: ({ children }) => {
      const mermaidCode = extractMermaidCode(children);
      if (mermaidCode !== null) {
        return <MermaidDiagram code={mermaidCode} locale={locale} />;
      }
      return (
        <ScrollArea axis="x" stickyHorizontal insetRail className="article-code-block">
          <pre>{children}</pre>
        </ScrollArea>
      );
    },
    table: MarkdownTable,
    td: MarkdownCell,
  };
}

export function ArticleMarkdown({
  markdown,
  assetBasePath,
  locale = DEFAULT_LOCALE,
}: {
  markdown: string;
  assetBasePath?: string;
  locale?: Locale;
}) {
  const components = buildComponents(locale, assetBasePath);
  return (
    <div className="article-body">
      <ReactMarkdown
        remarkPlugins={[[remarkReferences, locale], remarkGfm, remarkHeadingIds, remarkTableLabels]}
        components={components}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  );
}

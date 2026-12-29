import Link from "next/link";
import { Fragment, type CSSProperties, type ReactNode } from "react";

import "./markdown-media.css";
import { ArticleFigure, ZoomableImage } from "@/components/ui/article-image";
import type {
  AlignType,
  BlockContent,
  HProperties,
  ListItem,
  Paragraph,
  PhrasingContent,
  Root,
  Table,
} from "@/components/ui/markdown-ast";
import {
  createFootnoteRegistry,
  registerFootnoteRef,
  renderFootnotesSection,
  type FootnoteRegistry,
} from "@/components/ui/markdown-footnotes";
import { parseMarkdown } from "@/components/ui/markdown-parse";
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

const SAFE_PROTOCOL_RE = /^(?:https?|ircs?|mailto|xmpp):/i;

export function sanitizeMarkdownUrl(rawUrl: string): string {
  const url = rawUrl.trim();
  if (!url) return "";
  const colon = url.indexOf(":");
  if (colon === -1) return url;
  const questionMark = url.indexOf("?");
  const numberSign = url.indexOf("#");
  const slash = url.indexOf("/");
  if (
    (slash !== -1 && colon > slash) ||
    (questionMark !== -1 && colon > questionMark) ||
    (numberSign !== -1 && colon > numberSign)
  ) {
    return url;
  }
  if (SAFE_PROTOCOL_RE.test(url)) return url;
  return "";
}

function assignHeadingIds(tree: Root): void {
  let index = 0;
  visitMdast(tree, "heading", (node) => {
    index += 1;
    node.data = {
      ...node.data,
      hProperties: { ...(node.data?.hProperties ?? {}), id: `h-${index}` },
    };
  });
}

function resolveAssetSrc(src: string | undefined, assetBasePath?: string): string | undefined {
  if (!src || !assetBasePath) return src;
  if (src.startsWith("/") || /^(?:https?:|data:)/i.test(src)) return src;
  const base = assetBasePath.endsWith("/") ? assetBasePath.slice(0, -1) : assetBasePath;
  const clean = src.startsWith("./") ? src.slice(2) : src;
  return `${base}/${clean}`;
}

function extractClassName(props?: HProperties): string | undefined {
  const raw = props?.className;
  if (typeof raw === "string") return raw || undefined;
  if (Array.isArray(raw)) return raw.filter(Boolean).join(" ") || undefined;
  return undefined;
}

function extractStringProp(props: HProperties | undefined, key: string): string | undefined {
  const value = props?.[key];
  return typeof value === "string" ? value : undefined;
}

function alignStyle(align: AlignType | undefined): CSSProperties | undefined {
  if (!align) return undefined;
  return { textAlign: align };
}

interface RenderContext {
  locale: Locale;
  assetBasePath?: string;
  opensInNewTab: string;
  footnotes: FootnoteRegistry;
}

function renderHeadingElement(
  depth: number,
  key: string,
  id: string | undefined,
  className: string | undefined,
  children: ReactNode,
): ReactNode {
  switch (depth) {
    case 1:
      return (
        <h1 key={key} id={id} className={className}>
          {children}
        </h1>
      );
    case 2:
      return (
        <h2 key={key} id={id} className={className}>
          {children}
        </h2>
      );
    case 3:
      return (
        <h3 key={key} id={id} className={className}>
          {children}
        </h3>
      );
    case 4:
      return (
        <h4 key={key} id={id} className={className}>
          {children}
        </h4>
      );
    case 5:
      return (
        <h5 key={key} id={id} className={className}>
          {children}
        </h5>
      );
    default:
      return (
        <h6 key={key} id={id} className={className}>
          {children}
        </h6>
      );
  }
}

function renderInlineList(nodes: readonly PhrasingContent[], ctx: RenderContext, keyPrefix: string): ReactNode[] {
  return nodes.map((node, index) => renderInlineNode(node, ctx, `${keyPrefix}-${index}`));
}

function renderInlineNode(node: PhrasingContent, ctx: RenderContext, key: string): ReactNode {
  switch (node.type) {
    case "text":
      return <Fragment key={key}>{node.value}</Fragment>;
    case "break":
      return <br key={key} />;
    case "inlineCode":
      return <code key={key}>{node.value}</code>;
    case "html":
      return null;
    case "strong":
      return <strong key={key}>{renderInlineList(node.children, ctx, key)}</strong>;
    case "delete":
      return <del key={key}>{renderInlineList(node.children, ctx, key)}</del>;
    case "emphasis": {
      const className = extractClassName(node.data?.hProperties);
      const children = renderInlineList(node.children, ctx, key);
      if (node.data?.hName === "span") {
        return (
          <span key={key} className={className}>
            {children}
          </span>
        );
      }
      return (
        <em key={key} className={className}>
          {children}
        </em>
      );
    }
    case "image": {
      const safeRaw = sanitizeMarkdownUrl(node.url);
      if (!safeRaw) return null;
      const resolvedSrc = resolveAssetSrc(safeRaw, ctx.assetBasePath);
      if (!resolvedSrc) return null;
      return (
        <ZoomableImage
          key={key}
          src={resolvedSrc}
          alt={node.alt ?? ""}
          title={node.title ?? undefined}
          locale={ctx.locale}
        />
      );
    }
    case "footnoteReference": {
      const ref = registerFootnoteRef(ctx.footnotes, node.identifier);
      if (!ref) return <Fragment key={key}>{`[^${node.label}]`}</Fragment>;
      return (
        <sup key={key}>
          <a
            href={`#user-content-fn-${ref.slug}`}
            id={ref.refId}
            data-footnote-ref=""
            aria-describedby="footnote-label"
          >
            {ref.index}
          </a>
        </sup>
      );
    }
    case "link": {
      const href = sanitizeMarkdownUrl(node.url);
      const children = renderInlineList(node.children, ctx, key);
      if (!href) return <Fragment key={key}>{children}</Fragment>;
      const className = extractClassName(node.data?.hProperties);
      const ariaLabel = extractStringProp(node.data?.hProperties, "aria-label");
      const title = node.title ?? undefined;
      if (href.startsWith("#")) {
        return (
          <a key={key} href={href} title={title} className={className} aria-label={ariaLabel}>
            {children}
          </a>
        );
      }
      if (href.startsWith("/")) {
        return (
          <Link key={key} href={asRoute(localizePath(href, ctx.locale))} title={title} className={className}>
            {children}
          </Link>
        );
      }
      return (
        <a
          key={key}
          href={href}
          title={title}
          className={className}
          aria-label={ariaLabel}
          target="_blank"
          rel="noopener noreferrer"
        >
          {children}
          <span className="sr-only">{ctx.opensInNewTab}</span>
        </a>
      );
    }
  }
}

function renderParagraph(node: Paragraph, ctx: RenderContext, key: string): ReactNode {
  const onlyChild = node.children.length === 1 ? node.children[0] : null;
  if (onlyChild && onlyChild.type === "image") {
    const safeRaw = sanitizeMarkdownUrl(onlyChild.url);
    const resolvedSrc = safeRaw ? resolveAssetSrc(safeRaw, ctx.assetBasePath) : undefined;
    if (resolvedSrc) {
      return (
        <ArticleFigure
          key={key}
          src={resolvedSrc}
          alt={onlyChild.alt ?? ""}
          title={onlyChild.title ?? undefined}
          locale={ctx.locale}
        />
      );
    }
  }
  const className = extractClassName(node.data?.hProperties);
  return (
    <p key={key} className={className}>
      {renderInlineList(node.children, ctx, key)}
    </p>
  );
}

function renderListItem(item: ListItem, listSpread: boolean, ctx: RenderContext, key: string): ReactNode {
  const id = extractStringProp(item.data?.hProperties, "id");
  const className = extractClassName(item.data?.hProperties);
  const tight = !listSpread && item.spread !== true;

  const content = item.children.map((child, idx) => {
    const childKey = `${key}-${idx}`;
    if (tight && child.type === "paragraph" && !child.data?.hProperties && !child.data?.hName) {
      return <Fragment key={childKey}>{renderInlineList(child.children, ctx, childKey)}</Fragment>;
    }
    return renderBlockNode(child, ctx, childKey);
  });

  return (
    <li key={key} id={id} className={className}>
      {typeof item.checked === "boolean" && (
        <>
          <input type="checkbox" checked={item.checked} disabled readOnly />{" "}
        </>
      )}
      {content}
    </li>
  );
}

function renderTable(table: Table, ctx: RenderContext, key: string): ReactNode {
  const [head, ...body] = table.children;
  if (!head) return null;
  const className = extractClassName(table.data?.hProperties);
  const align = table.align ?? [];

  return (
    <MarkdownTable key={key} className={className}>
      <thead>
        <tr>
          {head.children.map((cell, col) => (
            <th key={`${key}-h-${col}`} style={alignStyle(align[col])}>
              {renderInlineList(cell.children, ctx, `${key}-h-${col}`)}
            </th>
          ))}
        </tr>
      </thead>
      {body.length > 0 && (
        <tbody>
          {body.map((row, rowIdx) => (
            <tr key={`${key}-r-${rowIdx}`}>
              {row.children.map((cell, col) => {
                const dataLabel = extractStringProp(cell.data?.hProperties, "dataLabel");
                return (
                  <MarkdownCell
                    key={`${key}-r-${rowIdx}-c-${col}`}
                    data-label={dataLabel}
                    style={alignStyle(align[col])}
                  >
                    {renderInlineList(cell.children, ctx, `${key}-r-${rowIdx}-c-${col}`)}
                  </MarkdownCell>
                );
              })}
            </tr>
          ))}
        </tbody>
      )}
    </MarkdownTable>
  );
}

function renderBlockNode(node: BlockContent, ctx: RenderContext, key: string): ReactNode {
  switch (node.type) {
    case "heading": {
      const id = extractStringProp(node.data?.hProperties, "id");
      const className = extractClassName(node.data?.hProperties);
      return renderHeadingElement(node.depth, key, id, className, renderInlineList(node.children, ctx, key));
    }
    case "paragraph":
      return renderParagraph(node, ctx, key);
    case "thematicBreak":
      return <hr key={key} />;
    case "html":
      return null;
    case "blockquote":
      return (
        <blockquote key={key}>
          {node.children.map((child, idx) => renderBlockNode(child, ctx, `${key}-${idx}`))}
        </blockquote>
      );
    case "list": {
      const className = extractClassName(node.data?.hProperties);
      const spread = Boolean(node.spread);
      const items = node.children.map((item, idx) => renderListItem(item, spread, ctx, `${key}-${idx}`));
      if (node.ordered) {
        const start = node.start !== undefined && node.start !== 1 ? node.start : undefined;
        return (
          <ol key={key} start={start} className={className}>
            {items}
          </ol>
        );
      }
      return (
        <ul key={key} className={className}>
          {items}
        </ul>
      );
    }
    case "code": {
      if (node.lang && /^mermaid$/i.test(node.lang)) {
        return <MermaidDiagram key={key} code={node.value.trim()} locale={ctx.locale} />;
      }
      const codeClass = node.lang ? `language-${node.lang}` : undefined;
      const codeText = node.value.length > 0 ? `${node.value}\n` : "";
      return (
        <ScrollArea key={key} axis="x" stickyHorizontal insetRail className="article-code-block">
          <pre>
            <code className={codeClass}>{codeText}</code>
          </pre>
        </ScrollArea>
      );
    }
    case "table":
      return renderTable(node, ctx, key);
  }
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
  const tree = parseMarkdown(markdown);
  remarkReferences(locale)(tree);
  assignHeadingIds(tree);
  remarkTableLabels()(tree);

  const ctx: RenderContext = {
    locale,
    assetBasePath,
    opensInNewTab: getCommonMessages(locale).markdown.opensInNewTab,
    footnotes: createFootnoteRegistry(tree.footnotes),
  };

  const body = tree.children.map((node, index) => renderBlockNode(node, ctx, `b-${index}`));
  const footnoteSection = renderFootnotesSection(
    ctx.footnotes,
    (nodes, prefix) => renderInlineList(nodes, ctx, prefix),
    (node, key) => renderBlockNode(node, ctx, key),
  );

  return (
    <div className="article-body">
      {body}
      {footnoteSection}
    </div>
  );
}

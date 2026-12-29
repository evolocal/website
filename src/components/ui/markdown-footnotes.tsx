import { Fragment, type ReactNode } from "react";

import type { BlockContent, FootnoteDefinition, PhrasingContent } from "@/components/ui/markdown-ast";

export interface FootnoteCall {
  identifier: string;
  def: FootnoteDefinition;
  index: number;
  refIds: string[];
}

export interface FootnoteRegistry {
  byId: ReadonlyMap<string, FootnoteDefinition>;
  ordered: FootnoteCall[];
  callsById: Map<string, FootnoteCall>;
}

export function createFootnoteRegistry(defs: readonly FootnoteDefinition[] | undefined): FootnoteRegistry {
  const byId = new Map<string, FootnoteDefinition>();
  for (const def of defs ?? []) {
    byId.set(def.identifier, def);
  }
  return { byId, ordered: [], callsById: new Map() };
}

export function registerFootnoteRef(
  registry: FootnoteRegistry,
  identifier: string,
): { index: number; slug: string; refId: string } | null {
  const def = registry.byId.get(identifier);
  if (!def) return null;
  const slug = encodeURIComponent(identifier);
  let call = registry.callsById.get(identifier);
  if (!call) {
    call = { identifier, def, index: registry.ordered.length + 1, refIds: [] };
    registry.callsById.set(identifier, call);
    registry.ordered.push(call);
  }
  const count = call.refIds.length + 1;
  const refId = count === 1 ? `user-content-fnref-${slug}` : `user-content-fnref-${slug}-${count}`;
  call.refIds.push(refId);
  return { index: call.index, slug, refId };
}

export function renderFootnotesSection(
  registry: FootnoteRegistry,
  renderInline: (nodes: readonly PhrasingContent[], keyPrefix: string) => ReactNode,
  renderBlock: (node: BlockContent, key: string) => ReactNode,
): ReactNode {
  if (registry.ordered.length === 0) return null;
  const items: ReactNode[] = [];
  for (let i = 0; i < registry.ordered.length; i += 1) {
    const call = registry.ordered[i];
    if (!call) continue;
    const slug = encodeURIComponent(call.identifier);
    const backrefs = call.refIds.map((refId, idx) => (
      <Fragment key={refId}>
        {" "}
        <a
          href={`#${refId}`}
          data-footnote-backref=""
          aria-label={`Back to reference ${call.index}${idx > 0 ? `-${idx + 1}` : ""}`}
          className="data-footnote-backref"
        >
          {"↩"}
          {idx > 0 && <sup>{idx + 1}</sup>}
        </a>
      </Fragment>
    ));
    const blocks = call.def.children;
    const lastBlock = blocks[blocks.length - 1];
    const hasTrailingPara = lastBlock !== undefined && lastBlock.type === "paragraph";
    const renderedBlocks = blocks.map((child, idx) => {
      const childKey = `fn-${call.index}-${idx}`;
      if (hasTrailingPara && idx === blocks.length - 1 && child.type === "paragraph") {
        return (
          <p key={childKey}>
            {renderInline(child.children, childKey)}
            {backrefs}
          </p>
        );
      }
      return renderBlock(child, childKey);
    });
    items.push(
      <li key={`fn-li-${call.index}`} id={`user-content-fn-${slug}`}>
        {renderedBlocks}
        {!hasTrailingPara && <p>{backrefs}</p>}
      </li>,
    );
  }
  return (
    <section data-footnotes="" className="footnotes">
      <h2 className="sr-only" id="footnote-label">
        Footnotes
      </h2>
      <ol>{items}</ol>
    </section>
  );
}

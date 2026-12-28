import { CropMarks } from "@/components/ui/crop-marks";
import { ScrollArea } from "@/components/ui/scroll-area";
import { DEFAULT_LOCALE, type Locale } from "@/lib/i18n/config";

export interface MermaidFlowNode {
  id: string;
  lines: string[];
}

export interface MermaidFlowEdge {
  from: string;
  to: string;
  label?: string;
}

export interface MermaidFlowchart {
  direction: "LR" | "RL" | "TD" | "TB";
  nodes: MermaidFlowNode[];
  edges: MermaidFlowEdge[];
}

interface ParsedHeadline {
  index?: string;
  title: string;
}

type DetailLine =
  | { kind: "kv"; label: string; value: string }
  | { kind: "text"; text: string };

function unquoteLabel(raw: string): string {
  const trimmed = raw.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseNodeToken(token: string): { id: string; lines: string[] | null } | null {
  const trimmed = token.trim();
  if (!trimmed) return null;

  const bracketMatch = /^([A-Za-z_][\w-]*)\s*(?:\[([\s\S]+)\]|\(([\s\S]+)\)|\{([\s\S]+)\})$/.exec(trimmed);
  if (bracketMatch) {
    const id = bracketMatch[1];
    if (!id) return null;
    const rawLabel = bracketMatch[2] ?? bracketMatch[3] ?? bracketMatch[4] ?? "";
    const normalized = unquoteLabel(rawLabel).replace(/\\n|<br\s*\/?>/gi, "\n");
    const lines = normalized
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    return { id, lines: lines.length > 0 ? lines : [id] };
  }

  const bareMatch = /^([A-Za-z_][\w-]*)$/.exec(trimmed);
  if (bareMatch && bareMatch[1]) {
    return { id: bareMatch[1], lines: null };
  }
  return null;
}

function splitEdgeChain(line: string): Array<{ token: string; edgeLabel?: string }> | null {
  const segments: Array<{ token: string; edgeLabel?: string }> = [];
  let cursor = 0;
  let inQuotes: '"' | "'" | null = null;
  let depth = 0;
  let current = "";

  const pushSegment = (edgeLabel?: string) => {
    segments.push({ token: current.trim(), edgeLabel });
    current = "";
  };

  while (cursor < line.length) {
    const ch = line.charAt(cursor);
    if (inQuotes) {
      current += ch;
      if (ch === inQuotes && line[cursor - 1] !== "\\") inQuotes = null;
      cursor += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuotes = ch;
      current += ch;
      cursor += 1;
      continue;
    }
    if (ch === "[" || ch === "(" || ch === "{") {
      depth += 1;
      current += ch;
      cursor += 1;
      continue;
    }
    if (ch === "]" || ch === ")" || ch === "}") {
      depth = Math.max(0, depth - 1);
      current += ch;
      cursor += 1;
      continue;
    }
    if (depth === 0) {
      const arrowMatch = /^--+>\s*(?:\|([^|]+)\|)?/.exec(line.slice(cursor));
      if (arrowMatch) {
        pushSegment(arrowMatch[1]?.trim());
        cursor += arrowMatch[0].length;
        continue;
      }
    }
    current += ch;
    cursor += 1;
  }

  if (current.trim()) {
    segments.push({ token: current.trim() });
  }
  return segments.length > 0 ? segments : null;
}

export function parseMermaidFlowchart(source: string): MermaidFlowchart | null {
  const rawLines = source
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("%%"));

  if (rawLines.length < 2) return null;

  const firstLine = rawLines[0];
  if (!firstLine) return null;

  const headerMatch = /^(?:flowchart|graph)\s+(LR|RL|TD|TB)\b/i.exec(firstLine);
  const rawDir = headerMatch?.[1]?.toUpperCase();
  const direction: MermaidFlowchart["direction"] | null =
    rawDir === "LR" || rawDir === "RL" || rawDir === "TD" || rawDir === "TB" ? rawDir : null;
  if (!direction) return null;
  const nodeMap = new Map<string, MermaidFlowNode>();
  const edges: MermaidFlowEdge[] = [];

  const upsertNode = (id: string, lines: string[] | null) => {
    const existing = nodeMap.get(id);
    if (!existing) {
      nodeMap.set(id, { id, lines: lines ?? [id] });
    } else if (lines) {
      existing.lines = lines;
    }
  };

  for (const line of rawLines.slice(1)) {
    const cleaned = line.replace(/;\s*$/, "");
    const parts = splitEdgeChain(cleaned);
    if (!parts) return null;

    if (parts.length === 1) {
      const onlyPart = parts[0];
      if (!onlyPart) return null;
      const node = parseNodeToken(onlyPart.token);
      if (!node) return null;
      upsertNode(node.id, node.lines);
      continue;
    }

    const parsedNodes: Array<{ id: string; edgeLabel?: string }> = [];
    for (const part of parts) {
      const node = parseNodeToken(part.token);
      if (!node) return null;
      upsertNode(node.id, node.lines);
      parsedNodes.push({ id: node.id, edgeLabel: part.edgeLabel });
    }

    for (let i = 0; i < parsedNodes.length - 1; i++) {
      const from = parsedNodes[i];
      const to = parsedNodes[i + 1];
      if (!from || !to) continue;
      edges.push({ from: from.id, to: to.id, label: from.edgeLabel });
    }
  }

  const nodes = [...nodeMap.values()];
  if (nodes.length === 0) return null;
  return { direction, nodes, edges };
}

function isSimpleLinearChain(chart: MermaidFlowchart): boolean {
  if (chart.edges.length !== chart.nodes.length - 1) return false;
  for (let i = 0; i < chart.edges.length; i++) {
    const edge = chart.edges[i];
    const fromNode = chart.nodes[i];
    const toNode = chart.nodes[i + 1];
    if (!edge || !fromNode || !toNode || edge.from !== fromNode.id || edge.to !== toNode.id) {
      return false;
    }
  }
  return true;
}

function splitHeadline(raw: string): ParsedHeadline {
  const match = /^(\d+)[.、]\s*(.+)$/.exec(raw.trim());
  if (match && match[1] && match[2]) {
    return { index: match[1].padStart(2, "0"), title: match[2].trim() };
  }
  return { title: raw.trim() };
}

function parseDetailLine(line: string): DetailLine {
  const kvMatch = /^([^:：]{1,12})[:：]\s*(.+)$/.exec(line);
  if (kvMatch && kvMatch[1] && kvMatch[2]) {
    return { kind: "kv", label: kvMatch[1].trim(), value: kvMatch[2].trim() };
  }
  return { kind: "text", text: line };
}

function cleanParenSubline(line: string): string {
  const trimmed = line.trim();
  if (
    (trimmed.startsWith("(") && trimmed.endsWith(")")) ||
    (trimmed.startsWith("（") && trimmed.endsWith("）"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function shouldUsePipelineLayout(nodes: readonly MermaidFlowNode[], horizontal: boolean): boolean {
  if (!horizontal || nodes.length < 4 || nodes.length > 5) return false;
  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  if (!first || !last) return false;
  const middle = nodes.slice(1, -1);
  return first.lines.length <= 2 && last.lines.length <= 2 && middle.some((node) => node.lines.length >= 3);
}

function ArrowHorizontal({ label }: { label?: string }) {
  return (
    <div aria-hidden="true" className="article-flow__connector article-flow__connector--lr">
      {label && <span className="article-flow__edge-label">{label}</span>}
      <svg className="article-flow__arrow article-flow__arrow--h" viewBox="0 0 36 14" width="36" height="14">
        <line x1="0" y1="7" x2="29" y2="7" stroke="currentColor" strokeWidth="1.4" />
        <polyline points="24,2.5 30,7 24,11.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      </svg>
      <svg className="article-flow__arrow article-flow__arrow--v" viewBox="0 0 14 26" width="14" height="26">
        <line x1="7" y1="0" x2="7" y2="19" stroke="currentColor" strokeWidth="1.4" />
        <polyline points="2.5,14.5 7,20 11.5,14.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      </svg>
    </div>
  );
}

function ArrowVertical({ label }: { label?: string }) {
  return (
    <div aria-hidden="true" className="article-flow__connector article-flow__connector--td">
      <svg className="article-flow__arrow" viewBox="0 0 14 26" width="14" height="26">
        <line x1="7" y1="0" x2="7" y2="19" stroke="currentColor" strokeWidth="1.4" />
        <polyline points="2.5,14.5 7,20 11.5,14.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
      </svg>
      {label && <span className="article-flow__edge-label">{label}</span>}
    </div>
  );
}

function StageCard({ node, highlight }: { node: MermaidFlowNode; highlight: boolean }) {
  const [rawHeadline = node.id, ...restLines] = node.lines;
  const { index, title } = splitHeadline(rawHeadline);
  const parsedDetails = restLines.map(parseDetailLine);
  const descriptions = parsedDetails.filter((item): item is Extract<DetailLine, { kind: "text" }> => item.kind === "text");
  const specs = parsedDetails.filter((item): item is Extract<DetailLine, { kind: "kv" }> => item.kind === "kv");

  return (
    <div className={highlight ? "article-flow__node article-flow__node--stage" : "article-flow__node"}>
      <div className="article-flow__head">
        {index && <span className="article-flow__num">{index}</span>}
        <p className="article-flow__title">{title}</p>
      </div>

      {descriptions.length > 0 && (
        <div className="article-flow__desc-list">
          {descriptions.map((item, idx) => (
            <p key={idx} className="article-flow__desc">
              {item.text}
            </p>
          ))}
        </div>
      )}

      {specs.length > 0 && (
        <dl className="article-flow__specs">
          {specs.map((spec, idx) => (
            <div key={idx} className="article-flow__spec-row">
              <dt>{spec.label}</dt>
              <dd>{spec.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function TerminalBar({ node, badge }: { node: MermaidFlowNode; badge: "IN" | "OUT" }) {
  const [headline = node.id, ...sublines] = node.lines;
  const subtext = sublines.map(cleanParenSubline).join(" · ");

  return (
    <div className="article-flow__terminal">
      <span className={badge === "IN" ? "article-flow__badge article-flow__badge--in" : "article-flow__badge"}>
        {badge}
      </span>
      <span className="article-flow__terminal-title">{headline}</span>
      {subtext && <span className="article-flow__terminal-sub">{subtext}</span>}
    </div>
  );
}

export function MermaidDiagram({
  code,
  locale = DEFAULT_LOCALE,
}: {
  code: string;
  locale?: Locale;
}) {
  const chart = parseMermaidFlowchart(code);
  if (!chart || !isSimpleLinearChain(chart)) {
    return (
      <ScrollArea axis="x" stickyHorizontal insetRail className="article-code-block">
        <pre>
          <code className="language-mermaid">{code}</code>
        </pre>
      </ScrollArea>
    );
  }

  const orderedNodes = chart.direction === "RL" ? [...chart.nodes].reverse() : chart.nodes;
  const orderedEdges = chart.direction === "RL" ? [...chart.edges].reverse() : chart.edges;
  const horizontal = chart.direction === "LR" || chart.direction === "RL";

  const inputNode = orderedNodes[0];
  const outputNode = orderedNodes[orderedNodes.length - 1];
  if (shouldUsePipelineLayout(orderedNodes, horizontal) && inputNode && outputNode) {
    const stages = orderedNodes.slice(1, -1);

    return (
      <figure
        className="article-diagram"
        aria-label={locale === "zh" ? "推理流程图" : "Inference pipeline diagram"}
      >
        <CropMarks />
        <div className="article-diagram__canvas dot-matrix">
          <div className="article-pipeline">
            <TerminalBar node={inputNode} badge="IN" />
            <ArrowVertical label={orderedEdges[0]?.label} />

            <ol className="article-pipeline__stages">
              {stages.map((stage, idx) => {
                const edgeBetween = idx < stages.length - 1 ? orderedEdges[idx + 1] : undefined;
                return (
                  <li key={stage.id} className="article-pipeline__stage-item">
                    <StageCard node={stage} highlight />
                    {edgeBetween && <ArrowHorizontal label={edgeBetween.label} />}
                  </li>
                );
              })}
            </ol>

            <ArrowVertical label={orderedEdges[orderedEdges.length - 1]?.label} />
            <TerminalBar node={outputNode} badge="OUT" />
          </div>
        </div>
      </figure>
    );
  }

  return (
    <figure className="article-diagram" aria-label={locale === "zh" ? "流程图" : "Flowchart diagram"}>
      <CropMarks />
      <div className="article-diagram__canvas dot-matrix">
        <ol className={horizontal ? "article-flow article-flow--lr" : "article-flow article-flow--td"}>
          {orderedNodes.map((node, index) => {
            const nextEdge = index < orderedNodes.length - 1 ? orderedEdges[index] : undefined;
            const highlight = node.lines.length >= 3;
            return (
              <li key={node.id} className="article-flow__step">
                <StageCard node={node} highlight={highlight} />
                {nextEdge &&
                  (horizontal ? (
                    <ArrowHorizontal label={nextEdge.label} />
                  ) : (
                    <ArrowVertical label={nextEdge.label} />
                  ))}
              </li>
            );
          })}
        </ol>
      </div>
    </figure>
  );
}

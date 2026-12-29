import type { Nodes, Root, Table } from "@/components/ui/markdown-ast";

import { visitMdast } from "@/components/ui/mdast-visit";

function nodeText(node: Nodes): string {
  switch (node.type) {
    case "text":
    case "inlineCode":
      return node.value;
    case "image":
      return node.alt ?? "";
    case "html":
      return node.value.replace(/<[^>]*>/g, "");
    case "break":
      return "";
    default:
      return "children" in node ? node.children.map(nodeText).join("") : "";
  }
}

export function remarkTableLabels() {
  return (tree: Root) => {
    visitMdast(tree, "table", (table: Table) => {
      const [head, ...body] = table.children;
      if (!head) return;
      const labels = head.children.map(nodeText);
      if (labels.length < 3) return;
      const className = labels.length >= 6 ? ["table-compare", "table-wide"] : ["table-compare"];
      table.data = { ...table.data, hProperties: { ...table.data?.hProperties, className } };
      for (const row of body) {
        row.children.forEach((cell, column) => {
          const label = labels[column];
          if (!label) return;
          cell.data = { ...cell.data, hProperties: { ...cell.data?.hProperties, dataLabel: label } };
        });
      }
    });
  };
}

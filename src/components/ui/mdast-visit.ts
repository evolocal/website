import type { Nodes, Parents } from "@/components/ui/markdown-ast";

function isParent(node: Nodes): node is Parents {
  return "children" in node && Array.isArray(node.children);
}

function isNodeOfType<T extends Nodes["type"]>(
  node: Nodes,
  type: T,
): node is Extract<Nodes, { type: T }> {
  return node.type === type;
}

export function visitMdast<T extends Nodes["type"]>(
  tree: Nodes,
  type: T,
  visitor: (node: Extract<Nodes, { type: T }>) => void,
): void {
  const walk = (node: Nodes) => {
    if (isNodeOfType(node, type)) {
      visitor(node);
    }
    if (isParent(node)) {
      for (const child of node.children) {
        walk(child);
      }
    }
  };
  walk(tree);
}

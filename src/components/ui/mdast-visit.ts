import type { Nodes, Parents } from "mdast";

function isParent(node: Nodes): node is Parents {
  return "children" in node && Array.isArray(node.children);
}

export function visitMdast<T extends Nodes["type"]>(
  tree: Nodes,
  type: T,
  visitor: (node: Extract<Nodes, { type: T }>) => void,
): void {
  const walk = (node: Nodes) => {
    if (node.type === type) {
      visitor(node as Extract<Nodes, { type: T }>);
    }
    if (isParent(node)) {
      for (const child of node.children) {
        walk(child);
      }
    }
  };
  walk(tree);
}

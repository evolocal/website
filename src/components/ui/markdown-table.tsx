import type { ComponentProps } from "react";
import type { ExtraProps } from "react-markdown";

import { ScrollArea } from "@/components/ui/scroll-area";

// 解构剔除 react-markdown 传入的 AST node，避免透传到 DOM。
export function MarkdownTable({ node, children, ...props }: ComponentProps<"table"> & ExtraProps) {
  return (
    <ScrollArea axis="x" stickyHorizontal className="table-wrap">
      <table {...props}>{children}</table>
    </ScrollArea>
  );
}

// 内层 span 将子内容聚拢，使窄屏网格布局中整体落入取值列。
export function MarkdownCell({ node, children, ...props }: ComponentProps<"td"> & ExtraProps) {
  return (
    <td {...props}>
      <span>{children}</span>
    </td>
  );
}

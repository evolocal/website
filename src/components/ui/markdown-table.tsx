import type { ComponentProps } from "react";
import type { ExtraProps } from "react-markdown";

import { ScrollArea } from "@/components/ui/scroll-area";

export function MarkdownTable({ node, children, ...props }: ComponentProps<"table"> & ExtraProps) {
  return (
    <ScrollArea axis="x" stickyHorizontal className="table-wrap">
      <table {...props}>{children}</table>
    </ScrollArea>
  );
}

export function MarkdownCell({ node, children, ...props }: ComponentProps<"td"> & ExtraProps) {
  return (
    <td {...props}>
      <span>{children}</span>
    </td>
  );
}

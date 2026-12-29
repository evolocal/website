import type { ComponentProps } from "react";

import { ScrollArea } from "@/components/ui/scroll-area";

export function MarkdownTable({ children, ...props }: ComponentProps<"table">) {
  return (
    <ScrollArea axis="x" stickyHorizontal className="table-wrap">
      <table {...props}>{children}</table>
    </ScrollArea>
  );
}

export function MarkdownCell({ children, ...props }: ComponentProps<"td">) {
  return (
    <td {...props}>
      <span>{children}</span>
    </td>
  );
}

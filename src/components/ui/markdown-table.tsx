import type { ComponentProps } from "react";

export function MarkdownTable({ children, ...props }: ComponentProps<"table">) {
  return (
    <div className="table-wrap overflow-x-auto">
      <table {...props}>{children}</table>
    </div>
  );
}

export function MarkdownCell({ children, ...props }: ComponentProps<"td">) {
  return (
    <td {...props}>
      <span>{children}</span>
    </td>
  );
}

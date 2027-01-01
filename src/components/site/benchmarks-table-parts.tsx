import { ArrowDown, ArrowUp } from "lucide-react";

import type { BenchmarkSort, SortKey } from "@/modules/community/benchmark-rows";

export function SortHeader({
  label,
  sortKey,
  sort,
  onSort,
  align = "start",
  compact = false,
  className,
}: {
  label: string;
  sortKey: SortKey;
  sort: BenchmarkSort;
  onSort: (key: SortKey) => void;
  align?: "start" | "end";
  compact?: boolean;
  className: string;
}) {
  const active = sort.key === sortKey;
  const isEnd = align === "end";
  const Icon = sort.dir === "asc" ? ArrowUp : ArrowDown;
  const iconEl = (
    <Icon
      aria-hidden="true"
      className={`h-3 w-3 shrink-0 ${active ? "opacity-100" : "opacity-0"}`}
      strokeWidth={1.5}
    />
  );
  return (
    <th
      aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"}
      className={`whitespace-nowrap py-inset-row-y font-normal ${isEnd ? "text-end" : "text-start"} ${className}`}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`inline-flex cursor-pointer items-center gap-rel-atomic leading-4 ${
          compact ? "tracking-[0.06em]" : "tracking-[0.12em]"
        } transition-colors duration-150 hover:text-ink ${
          isEnd ? "justify-end" : ""
        } ${active ? "text-ink" : ""}`}
      >
        {isEnd && iconEl}
        <span className="optical-trim">{label}</span>
        {!isEnd && iconEl}
      </button>
    </th>
  );
}

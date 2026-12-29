"use client";

import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/forms";
import type { SourceRef } from "@/modules/admin/client-types";
import { FEED_ITEM_TYPES, FEED_ITEM_TYPE_LABELS } from "@/modules/content/contracts";

interface QueueFilterBarProps {
  sourceId?: number;
  itemType: string;
  qParam: string;
  sources: SourceRef[];
  hasFilters: boolean;
  onSourceChange: (value: string | undefined) => void;
  onTypeChange: (value: string | undefined) => void;
  onSearchSubmit: (q: string | undefined) => void;
  onReset: () => void;
}

export function QueueFilterBar({
  sourceId,
  itemType,
  qParam,
  sources,
  hasFilters,
  onSourceChange,
  onTypeChange,
  onSearchSubmit,
  onReset,
}: QueueFilterBarProps) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const qVal = String(new FormData(e.currentTarget).get("q") ?? "").trim();
        onSearchSubmit(qVal || undefined);
      }}
      className="flex flex-wrap items-center gap-rel-group"
    >
      <Select
        controlSize="sm"
        value={sourceId ?? ""}
        onChange={(e) => onSourceChange(e.target.value || undefined)}
        className="w-48 text-xs"
        aria-label="按来源筛选"
      >
        <option value="">全部来源</option>
        {sources.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </Select>

      <Select
        controlSize="sm"
        value={itemType}
        onChange={(e) => onTypeChange(e.target.value || undefined)}
        className="w-36 text-xs"
        aria-label="按类型筛选"
      >
        <option value="">全部类型</option>
        {FEED_ITEM_TYPES.map((t) => (
          <option key={t} value={t}>
            {FEED_ITEM_TYPE_LABELS[t]}
          </option>
        ))}
      </Select>

      <Input
        key={qParam}
        controlSize="sm"
        name="q"
        defaultValue={qParam}
        placeholder="搜索标题关键词..."
        className="w-52 text-xs"
      />
      <Button type="submit" variant="outline" size="sm" className="h-9 max-sm:min-h-11">
        筛选
      </Button>
      {hasFilters && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-9 max-sm:min-h-11"
          onClick={onReset}
        >
          重置
        </Button>
      )}
    </form>
  );
}

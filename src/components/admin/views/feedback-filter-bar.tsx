"use client";

import { Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/forms";
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_CATEGORY_LABEL,
  FEEDBACK_SOURCES,
  FEEDBACK_SOURCE_LABEL,
  type FeedbackCategory,
  type FeedbackSource,
} from "@/modules/community/feedback-contracts";

interface FeedbackFilterBarProps {
  source: FeedbackSource | "";
  category: FeedbackCategory | "";
  searchInput: string;
  hasActiveFilters: boolean;
  onSourceChange: (next: FeedbackSource | "") => void;
  onCategoryChange: (next: FeedbackCategory | "") => void;
  onSearchChange: (next: string) => void;
  onClearSearch: () => void;
  onSubmit: (e: React.FormEvent) => void;
  onReset: () => void;
}

function parseSource(raw: string): FeedbackSource | "" {
  return FEEDBACK_SOURCES.find((item) => item === raw) ?? "";
}

function parseCategory(raw: string): FeedbackCategory | "" {
  return FEEDBACK_CATEGORIES.find((item) => item === raw) ?? "";
}

export function FeedbackFilterBar({
  source,
  category,
  searchInput,
  hasActiveFilters,
  onSourceChange,
  onCategoryChange,
  onSearchChange,
  onClearSearch,
  onSubmit,
  onReset,
}: FeedbackFilterBarProps) {
  return (
    <form
      onSubmit={onSubmit}
      className="grid gap-rel-group sm:grid-cols-[140px_165px_minmax(0,1fr)_auto]"
    >
      <Select
        controlSize="sm"
        value={source}
        onChange={(e) => onSourceChange(parseSource(e.target.value))}
        aria-label="按来源筛选"
        className="text-xs"
      >
        <option value="">全部来源</option>
        {FEEDBACK_SOURCES.map((s) => (
          <option key={s} value={s}>
            {FEEDBACK_SOURCE_LABEL[s]}
          </option>
        ))}
      </Select>

      <Select
        controlSize="sm"
        value={category}
        onChange={(e) => onCategoryChange(parseCategory(e.target.value))}
        aria-label="按分类筛选"
        className="text-xs"
      >
        <option value="">全部分类</option>
        {FEEDBACK_CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {FEEDBACK_CATEGORY_LABEL[c]}
          </option>
        ))}
      </Select>

      <div className="relative">
        <Search
          size={14}
          strokeWidth={1.5}
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 start-3 -translate-y-1/2 text-ink-3"
        />
        <Input
          controlSize="sm"
          value={searchInput}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="搜索标题、正文、错误码或 #编号..."
          className="pe-10 ps-8 text-xs"
        />
        {searchInput && (
          <button
            type="button"
            aria-label="清空搜索词"
            onClick={onClearSearch}
            className="absolute top-1/2 end-1 inline-flex -translate-y-1/2 cursor-pointer items-center justify-center p-2 text-ink-3 hover:text-ink max-sm:min-h-11 max-sm:min-w-11"
          >
            <X size={14} strokeWidth={1.5} aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="flex items-center gap-rel-tight">
        <Button type="submit" variant="outline" size="sm" className="h-9 max-sm:min-h-11">
          搜索
        </Button>
        {hasActiveFilters && (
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
      </div>
    </form>
  );
}

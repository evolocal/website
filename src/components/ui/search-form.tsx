"use client";

import { Search } from "lucide-react";
import { useId, type SyntheticEvent } from "react";

import { cn } from "@/lib/utils";

interface SearchFormProps {
  action: string;
  defaultValue?: string;
  placeholder?: string;
  className?: string;
  hiddenParams?: Record<string, string>;
  onSubmitQuery?: (query: string) => void;
}

export function SearchForm({
  action,
  defaultValue = "",
  placeholder = "搜索工具、博客、动态",
  className,
  hiddenParams,
  onSubmitQuery,
}: SearchFormProps) {
  const id = useId();

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    if (!onSubmitQuery) return;
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const value = String(formData.get("q") ?? "").trim();
    onSubmitQuery(value);
  }

  return (
    <form action={action} role="search" onSubmit={handleSubmit} className={cn("relative", className)}>
      {hiddenParams &&
        Object.entries(hiddenParams).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
      <label htmlFor={id} className="sr-only">
        搜索
      </label>
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-3"
        strokeWidth={1.5}
      />
      <input
        key={defaultValue}
        id={id}
        name="q"
        type="search"
        defaultValue={defaultValue}
        placeholder={placeholder}
        autoComplete="off"
        className={cn(
          "h-9 w-full border border-ink bg-transparent pr-3 pl-9 text-sm leading-9 text-ink",
          "placeholder:text-ink-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-seal",
          "[&::-webkit-search-cancel-button]:appearance-none",
        )}
      />
    </form>
  );
}

"use client";

import { useRouter } from "next/navigation";

import { SearchForm, type SearchFormProps } from "@/components/ui/search-form";
import { asRoute } from "@/lib/routes";
import { buildHref } from "@/modules/content/filters";

export function LiveSearchForm({
  action,
  hiddenParams,
  debounceMs = 200,
  ...props
}: Omit<SearchFormProps, "onSubmitQuery" | "onDebouncedQuery">) {
  const router = useRouter();
  const buildTarget = (query: string) =>
    buildHref(action, { ...hiddenParams, q: query || undefined });

  return (
    <SearchForm
      {...props}
      action={action}
      hiddenParams={hiddenParams}
      debounceMs={debounceMs}
      onDebouncedQuery={(query) => router.replace(asRoute(buildTarget(query)), { scroll: false })}
      onSubmitQuery={(query) => router.push(asRoute(buildTarget(query)), { scroll: false })}
    />
  );
}

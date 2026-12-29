"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useLayoutEffect } from "react";

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function SearchParamsWatcher({ onChange }: { onChange: (queryString: string) => void }) {
  const searchParams = useSearchParams();
  const serialized = searchParams.toString();

  useIsomorphicLayoutEffect(() => {
    onChange(serialized);
  }, [serialized, onChange]);

  return null;
}

export function SearchParamsSync({ onChange }: { onChange: (queryString: string) => void }) {
  return (
    <Suspense fallback={null}>
      <SearchParamsWatcher onChange={onChange} />
    </Suspense>
  );
}

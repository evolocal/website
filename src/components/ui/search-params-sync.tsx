"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";

function SearchParamsWatcher({ onChange }: { onChange: (queryString: string) => void }) {
  const searchParams = useSearchParams();
  const serialized = searchParams.toString();

  useEffect(() => {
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

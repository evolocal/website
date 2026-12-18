"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  DEFAULT_VIEW_STATE,
  applyViewStatePatch,
  parseViewState,
  serializeViewState,
  type BenchmarkViewState,
} from "@/modules/community/benchmark-url-state";

export function useBenchmarkUrlState() {
  const [state, setState] = useState<BenchmarkViewState>(DEFAULT_VIEW_STATE);
  const [hydrated, setHydrated] = useState(false);
  const hydratedRef = useRef(false);

  // Only the first emission is applied: later ones echo our own replaceState writes and
  // could arrive after newer keystrokes, rolling the search box back.
  const handleQueryString = useCallback((queryString: string) => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    const hash = typeof window !== "undefined" ? window.location.hash : "";
    setState(parseViewState(queryString, hash));
    setHydrated(true);
  }, []);

  const update = useCallback((patch: Partial<BenchmarkViewState>) => {
    setState((prev) => applyViewStatePatch(prev, patch));
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const qs = serializeViewState(state);
    const next = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (next !== current) window.history.replaceState(null, "", next);
  }, [hydrated, state]);

  return { state, update, handleQueryString };
}

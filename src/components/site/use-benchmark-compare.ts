"use client";

import { useCallback, useEffect, useState } from "react";

import {
  MAX_COMPARE_ITEMS,
  readStoredCompareKeys,
  writeStoredCompareKeys,
} from "@/modules/community/benchmark-compare";

const COMPARE_CHANGE_EVENT = "evolocal:benchmark-compare-change";

export function useBenchmarkCompare() {
  const [keys, setKeys] = useState<string[]>([]);

  useEffect(() => {
    const sync = () => {
      setKeys(readStoredCompareKeys());
    };
    sync();
    window.addEventListener(COMPARE_CHANGE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(COMPARE_CHANGE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const commit = useCallback((next: string[]) => {
    const bounded = next.slice(0, MAX_COMPARE_ITEMS);
    writeStoredCompareKeys(bounded);
    setKeys(bounded);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(COMPARE_CHANGE_EVENT));
    }
  }, []);

  const toggle = useCallback(
    (key: string) => {
      const current = readStoredCompareKeys();
      if (current.includes(key)) {
        commit(current.filter((item) => item !== key));
      } else if (current.length < MAX_COMPARE_ITEMS) {
        commit([...current, key]);
      }
    },
    [commit],
  );

  const remove = useCallback(
    (key: string) => {
      const current = readStoredCompareKeys();
      commit(current.filter((item) => item !== key));
    },
    [commit],
  );

  const clear = useCallback(() => {
    commit([]);
  }, [commit]);

  return {
    keys,
    has: (key: string) => keys.includes(key),
    canAdd: keys.length < MAX_COMPARE_ITEMS,
    toggle,
    remove,
    clear,
  };
}

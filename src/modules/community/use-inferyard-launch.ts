"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const LAUNCH_FALLBACK_DELAY_MS = 1800;

export function useInferYardLaunch() {
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPending = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    const cancelOnLeave = () => {
      if (document.hidden || !document.hasFocus()) {
        clearPending();
      }
    };
    window.addEventListener("blur", cancelOnLeave);
    document.addEventListener("visibilitychange", cancelOnLeave);
    return () => {
      clearPending();
      window.removeEventListener("blur", cancelOnLeave);
      document.removeEventListener("visibilitychange", cancelOnLeave);
    };
  }, [clearPending]);

  const triggerLaunch = useCallback(
    (deepLink: string) => {
      clearPending();
      setFallbackOpen(false);
      timerRef.current = setTimeout(() => {
        if (!document.hidden && document.hasFocus()) {
          setFallbackOpen(true);
        }
        timerRef.current = null;
      }, LAUNCH_FALLBACK_DELAY_MS);
      window.location.href = deepLink;
    },
    [clearPending],
  );

  const dismissFallback = useCallback(() => {
    clearPending();
    setFallbackOpen(false);
  }, [clearPending]);

  return { fallbackOpen, triggerLaunch, dismissFallback };
}

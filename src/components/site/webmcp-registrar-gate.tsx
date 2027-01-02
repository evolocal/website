"use client";

import { useEffect } from "react";

function hasWebMcpHost(): boolean {
  if (typeof window === "undefined") return false;
  if (
    "toolManager" in window &&
    window.toolManager &&
    typeof window.toolManager.registerTool === "function"
  ) {
    return true;
  }
  if (
    typeof document !== "undefined" &&
    "modelContext" in document &&
    document.modelContext &&
    typeof document.modelContext.registerTool === "function"
  ) {
    return true;
  }
  if (
    typeof navigator !== "undefined" &&
    "modelContext" in navigator &&
    navigator.modelContext &&
    typeof navigator.modelContext.registerTool === "function"
  ) {
    return true;
  }
  return false;
}

export function WebMcpRegistrarGate() {
  useEffect(() => {
    if (!hasWebMcpHost()) return;
    let active = true;
    let registeredCount = 0;
    const controller = new AbortController();
    void import("./webmcp-registrar")
      .then((mod) => {
        if (!active) return;
        registeredCount = mod.registerWebMcpTools(controller.signal);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (registeredCount > 0) controller.abort();
    };
  }, []);

  return null;
}

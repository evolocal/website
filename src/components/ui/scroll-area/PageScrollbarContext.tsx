"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type { MatchSnippet } from "./scrollbar-math";

export interface PageSearchMatch {
  id: string;
  element: HTMLElement;
  snippet: MatchSnippet;
  tag?: string;
}

export interface PageLandmark {
  id: string;
  element: HTMLElement;
  title: string;
  preview?: string;
  tag?: string;
  level?: number;
}

export type PageGroupResolver = (viewportCenterY: number) => string | null;

export interface PageScrollbarState {
  matches: readonly PageSearchMatch[];
  currentMatchId: string | null;
  onMatchSelect: ((id: string) => void) | null;
  landmarks: readonly PageLandmark[];
  groupResolver: PageGroupResolver | null;
}

export interface PageScrollbarActions {
  setMatches: (
    matches: readonly PageSearchMatch[],
    options?: { currentId?: string | null; onSelect?: (id: string) => void },
  ) => void;
  setCurrentMatchId: (id: string | null) => void;
  setLandmarks: (landmarks: readonly PageLandmark[]) => void;
  setGroupResolver: (resolver: PageGroupResolver | null) => void;
}

const PageScrollbarStateContext = createContext<PageScrollbarState | null>(null);
const PageScrollbarActionsContext = createContext<PageScrollbarActions | null>(null);

export function PageScrollbarProvider({ children }: { children: ReactNode }) {
  const [matches, setMatchesState] = useState<readonly PageSearchMatch[]>([]);
  const [currentMatchId, setCurrentMatchIdState] = useState<string | null>(null);
  const [onMatchSelect, setOnMatchSelect] = useState<((id: string) => void) | null>(null);
  const [landmarks, setLandmarksState] = useState<readonly PageLandmark[]>([]);
  const [groupResolver, setGroupResolverState] = useState<PageGroupResolver | null>(null);

  const setMatches = useCallback(
    (
      nextMatches: readonly PageSearchMatch[],
      options?: { currentId?: string | null; onSelect?: (id: string) => void },
    ) => {
      setMatchesState(nextMatches);
      if (options && "currentId" in options) {
        setCurrentMatchIdState(options.currentId ?? null);
      } else if (nextMatches.length === 0) {
        setCurrentMatchIdState(null);
      }
      setOnMatchSelect(() => options?.onSelect ?? null);
    },
    [],
  );

  const setCurrentMatchId = useCallback((id: string | null) => {
    setCurrentMatchIdState(id);
  }, []);

  const setLandmarks = useCallback((nextLandmarks: readonly PageLandmark[]) => {
    setLandmarksState(nextLandmarks);
  }, []);

  const setGroupResolver = useCallback((resolver: PageGroupResolver | null) => {
    setGroupResolverState(() => resolver);
  }, []);

  const actions = useMemo<PageScrollbarActions>(
    () => ({ setMatches, setCurrentMatchId, setLandmarks, setGroupResolver }),
    [setMatches, setCurrentMatchId, setLandmarks, setGroupResolver],
  );

  const state = useMemo<PageScrollbarState>(
    () => ({ matches, currentMatchId, onMatchSelect, landmarks, groupResolver }),
    [matches, currentMatchId, onMatchSelect, landmarks, groupResolver],
  );

  return (
    <PageScrollbarActionsContext.Provider value={actions}>
      <PageScrollbarStateContext.Provider value={state}>{children}</PageScrollbarStateContext.Provider>
    </PageScrollbarActionsContext.Provider>
  );
}

export function usePageScrollbarState(): PageScrollbarState | null {
  return useContext(PageScrollbarStateContext);
}

export function usePageScrollbarActions(): PageScrollbarActions | null {
  return useContext(PageScrollbarActionsContext);
}

export function usePageScrollbarGroupResolver(resolver: PageGroupResolver | null): void {
  const actions = usePageScrollbarActions();
  useEffect(() => {
    if (!actions) return;
    actions.setGroupResolver(resolver);
    return () => actions.setGroupResolver(null);
  }, [actions, resolver]);
}

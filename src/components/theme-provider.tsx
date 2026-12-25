"use client";

import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";

export type Theme = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export interface ThemeContextValue {
  theme: Theme;
  resolvedTheme: ResolvedTheme | undefined;
  systemTheme: ResolvedTheme | undefined;
  setTheme: (theme: Theme) => void;
}

export const THEME_STORAGE_KEY = "theme";

const DEFAULT_THEME: Theme = "system";
const DARK_MEDIA_QUERY = "(prefers-color-scheme: dark)";
const DISABLE_TRANSITION_CSS =
  "*,*::before,*::after{-webkit-transition:none!important;-moz-transition:none!important;-o-transition:none!important;-ms-transition:none!important;transition:none!important}";

// 首屏同步脚本：在首次绘制前恢复主题类与 color-scheme，避免暗色模式闪烁。
export const THEME_INIT_SCRIPT =
  'try{var d=document.documentElement,t;try{t=localStorage.getItem("theme")}catch(e){}var r=t==="dark"||t==="light"?t:matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";d.classList.toggle("dark",r==="dark");d.style.colorScheme=r}catch(e){}';

const listeners = new Set<() => void>();
let memoryTheme: Theme | null = null;

function isTheme(value: unknown): value is Theme {
  return value === "light" || value === "dark" || value === "system";
}

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readStoredTheme(): Theme {
  if (typeof window === "undefined") return DEFAULT_THEME;
  if (memoryTheme !== null) return memoryTheme;
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isTheme(raw)) return raw;
  } catch {
    // 隐私模式或禁用存储时回退到内存状态。
  }
  return DEFAULT_THEME;
}

function readSystemTheme(): ResolvedTheme {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "light";
  return window.matchMedia(DARK_MEDIA_QUERY).matches ? "dark" : "light";
}

function getServerTheme(): Theme {
  return DEFAULT_THEME;
}

function getServerSystemTheme(): ResolvedTheme | undefined {
  return undefined;
}

export function resolveTheme(
  theme: Theme,
  systemTheme: ResolvedTheme | undefined,
): ResolvedTheme | undefined {
  return theme === "system" ? systemTheme : theme;
}

export function applyThemeToDocument(
  resolved: ResolvedTheme,
  disableTransitionOnChange: boolean,
): void {
  if (typeof document === "undefined") return;

  let cleanup: (() => void) | undefined;
  if (disableTransitionOnChange && document.head) {
    const style = document.createElement("style");
    style.appendChild(document.createTextNode(DISABLE_TRANSITION_CSS));
    document.head.appendChild(style);
    cleanup = () => {
      if (typeof window !== "undefined" && document.body) {
        void window.getComputedStyle(document.body).opacity;
      }
      if (typeof window !== "undefined") {
        window.setTimeout(() => {
          style.remove();
        }, 1);
      } else {
        style.remove();
      }
    };
  }

  const root = document.documentElement;
  root.classList.toggle("dark", resolved === "dark");
  root.style.colorScheme = resolved;
  cleanup?.();
}

const DEFAULT_CONTEXT: ThemeContextValue = {
  theme: DEFAULT_THEME,
  resolvedTheme: undefined,
  systemTheme: undefined,
  setTheme: () => {},
};

const ThemeContext = createContext<ThemeContextValue>(DEFAULT_CONTEXT);

const ThemeScript = memo(function ThemeScript() {
  return <script suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />;
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const theme = useSyncExternalStore(subscribe, readStoredTheme, getServerTheme);
  const systemTheme = useSyncExternalStore(subscribe, readSystemTheme, getServerSystemTheme);
  const resolvedTheme = resolveTheme(theme, systemTheme);

  const setTheme = useCallback((next: Theme) => {
    if (!isTheme(next)) return;
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
        memoryTheme = null;
      } catch {
        memoryTheme = next;
      }
    }
    const resolved = resolveTheme(next, readSystemTheme());
    if (resolved) applyThemeToDocument(resolved, true);
    emit();
  }, []);

  useEffect(() => {
    const syncDom = (disableTransitions: boolean) => {
      const resolved = resolveTheme(readStoredTheme(), readSystemTheme());
      if (resolved) applyThemeToDocument(resolved, disableTransitions);
    };

    syncDom(false);

    const media = typeof window.matchMedia === "function" ? window.matchMedia(DARK_MEDIA_QUERY) : null;
    const onMediaChange = () => {
      if (readStoredTheme() === "system") syncDom(true);
      emit();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
      memoryTheme = null;
      syncDom(true);
      emit();
    };

    if (media) {
      if (typeof media.addEventListener === "function") {
        media.addEventListener("change", onMediaChange);
      } else {
        media.addListener(onMediaChange);
      }
    }
    window.addEventListener("storage", onStorage);

    return () => {
      if (media) {
        if (typeof media.removeEventListener === "function") {
          media.removeEventListener("change", onMediaChange);
        } else {
          media.removeListener(onMediaChange);
        }
      }
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, resolvedTheme, systemTheme, setTheme }),
    [theme, resolvedTheme, systemTheme, setTheme],
  );

  return (
    <ThemeContext.Provider value={value}>
      <ThemeScript />
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

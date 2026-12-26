import { runInNewContext } from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  THEME_INIT_SCRIPT,
  THEME_STORAGE_KEY,
  ThemeProvider,
  applyThemeToDocument,
  resolveTheme,
  useTheme,
} from "@/components/theme-provider";
import { ThemeToggle } from "@/components/theme-toggle";

function runInitScript(options: { stored?: string | null; prefersDark?: boolean; throwStorage?: boolean }) {
  const classes = new Set<string>(["existing"]);
  const style: { colorScheme?: string } = {};
  const sandbox = {
    document: {
      documentElement: {
        classList: {
          toggle(name: string, force?: boolean) {
            if (force) classes.add(name);
            else classes.delete(name);
            return classes.has(name);
          },
        },
        style,
      },
    },
    localStorage: {
      getItem(key: string) {
        if (options.throwStorage) throw new Error("storage disabled");
        return key === THEME_STORAGE_KEY ? (options.stored ?? null) : null;
      },
    },
    matchMedia: () => ({ matches: Boolean(options.prefersDark) }),
  };

  runInNewContext(THEME_INIT_SCRIPT, sandbox);
  return { isDark: classes.has("dark"), colorScheme: style.colorScheme };
}

describe("components/theme-provider", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("resolves light, dark, and system themes accurately", () => {
    expect(resolveTheme("dark", "light")).toBe("dark");
    expect(resolveTheme("light", "dark")).toBe("light");
    expect(resolveTheme("system", "dark")).toBe("dark");
    expect(resolveTheme("system", "light")).toBe("light");
    expect(resolveTheme("system", undefined)).toBeUndefined();
  });

  it("renders inline FOUC-prevention script on SSR and degrades safely outside ThemeProvider", () => {
    expect(THEME_INIT_SCRIPT).toContain(`localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)})`);

    const html = renderToStaticMarkup(createElement(ThemeProvider, null, createElement(ThemeToggle)));
    expect(html).toContain("<script>");
    expect(html).toContain(THEME_STORAGE_KEY);
    expect(html).toContain("prefers-color-scheme: dark");
    expect(html).toContain("aria-hidden");

    function Probe() {
      const ctx = useTheme();
      return createElement("div", null, `${ctx.theme}:${String(ctx.resolvedTheme)}`);
    }
    expect(renderToStaticMarkup(createElement(Probe))).toBe("<div>system:undefined</div>");
  });

  it("applies stored or system theme synchronously in THEME_INIT_SCRIPT without throwing", () => {
    expect(runInitScript({ stored: "dark", prefersDark: false })).toEqual({ isDark: true, colorScheme: "dark" });
    expect(runInitScript({ stored: "light", prefersDark: true })).toEqual({ isDark: false, colorScheme: "light" });
    expect(runInitScript({ stored: "system", prefersDark: true })).toEqual({ isDark: true, colorScheme: "dark" });
    expect(runInitScript({ stored: null, prefersDark: false })).toEqual({ isDark: false, colorScheme: "light" });
    expect(runInitScript({ stored: "invalid", prefersDark: true })).toEqual({ isDark: true, colorScheme: "dark" });
    expect(runInitScript({ throwStorage: true, prefersDark: true })).toEqual({ isDark: true, colorScheme: "dark" });
  });

  it("disables CSS transitions briefly when applying theme changes to document", () => {
    vi.useFakeTimers();
    const classes = new Set<string>();
    const headChildren: Array<{ removed: boolean; css: string; appendChild: (t: string) => void; remove: () => void }> =
      [];
    const getComputedStyle = vi.fn(() => ({ opacity: "1" }));

    vi.stubGlobal("window", {
      getComputedStyle,
      setTimeout: globalThis.setTimeout,
    });
    vi.stubGlobal("document", {
      documentElement: {
        classList: {
          toggle(name: string, force?: boolean) {
            if (force) classes.add(name);
            else classes.delete(name);
          },
        },
        style: { colorScheme: "" },
      },
      body: {},
      head: {
        appendChild(node: (typeof headChildren)[number]) {
          headChildren.push(node);
        },
      },
      createElement() {
        const el = {
          removed: false,
          css: "",
          appendChild(text: string) {
            el.css += text;
          },
          remove() {
            el.removed = true;
          },
        };
        return el;
      },
      createTextNode(text: string) {
        return text;
      },
    });

    applyThemeToDocument("dark", true);

    expect(classes.has("dark")).toBe(true);
    expect((globalThis.document.documentElement.style as { colorScheme: string }).colorScheme).toBe("dark");
    expect(headChildren).toHaveLength(1);
    expect(headChildren[0]?.css).toContain("transition:none!important");
    expect(headChildren[0]?.removed).toBe(false);
    expect(getComputedStyle).toHaveBeenCalledOnce();

    vi.advanceTimersByTime(1);
    expect(headChildren[0]?.removed).toBe(true);
  });
});

"use client";

import { Moon, Sun } from "lucide-react";

import { useTheme } from "@/components/theme-provider";

import { useLocale } from "@/lib/i18n/context";
import { getCommonMessages } from "@/lib/i18n/messages/common";
import { useMounted } from "@/lib/mounted";

export function ThemeToggle() {
  const locale = useLocale();
  const t = getCommonMessages(locale).theme;
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useMounted();

  if (!mounted) {
    return <span className="inline-block h-11 w-11 rounded-full border border-transparent" aria-hidden />;
  }

  const isDark = resolvedTheme === "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? "light" : "dark")}
      aria-label={isDark ? t.toLight : t.toDark}
      className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-transparent text-ink transition-colors hover:border-rule-strong"
    >
      {isDark ? (
        <Sun className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden />
      ) : (
        <Moon className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden />
      )}
    </button>
  );
}

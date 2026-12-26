import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Tag, TagList } from "@/components/ui/tag";
import { paramPage, paramPositiveInt } from "@/lib/params";
import { cn, joinClasses } from "@/lib/utils";
import { createVariants } from "@/lib/variants";

describe("lib/utils joinClasses & cn", () => {
  it("joins strings, numbers, bigints, nested arrays, and dictionaries while ignoring falsy/boolean inputs", () => {
    const nullProto = Object.assign(Object.create(null), { "null-proto-on": 1, "null-proto-off": 0 });
    expect(
      joinClasses(
        "base",
        "",
        null,
        undefined,
        false,
        true,
        0,
        Number.NaN,
        42,
        7n,
        ["arr-a", ["arr-b", false && "skip", { nested: true, off: "" }]],
        { active: true, disabled: false },
        nullProto,
      ),
    ).toBe("base 42 7 arr-a arr-b nested active null-proto-on");
  });

  it("merges Tailwind classes including custom semantic spacing tokens", () => {
    expect(cn("px-inset-control-x text-sm", { "px-4": true, "text-lg": false }, ["gap-rel-tight", "gap-rel-section"])).toBe(
      "text-sm px-4 gap-rel-section",
    );
  });
});

describe("lib/variants & UI variant components", () => {
  it("applies defaults, explicit overrides, and ignores undefined overrides", () => {
    const badge = createVariants("base", {
      variants: {
        tone: { neutral: "text-ink", seal: "text-seal" },
        size: { sm: "h-6", md: "h-8" },
      },
      defaultVariants: { tone: "neutral", size: "md" },
    });

    expect(badge()).toBe("base text-ink h-8");
    expect(badge({ tone: undefined, size: "sm" })).toBe("base text-ink h-6");
    expect(badge({ tone: "seal", size: "sm" })).toBe("base text-seal h-6");
  });

  it("renders Button, IconButton, Tag, and TagList with expected variant classes", () => {
    const buttonHtml = renderToStaticMarkup(createElement(Button, { variant: "solid", size: "sm" }, "Go"));
    expect(buttonHtml).toContain("bg-ink");
    expect(buttonHtml).toContain("h-8");
    expect(buttonHtml).toContain("px-inset-control-compact-x");

    const iconHtml = renderToStaticMarkup(
      createElement(IconButton, { label: "Close", variant: "danger", size: "md" }, "X"),
    );
    expect(iconHtml).toContain('aria-label="Close"');
    expect(iconHtml).toContain("border-red/50");
    expect(iconHtml).toContain("h-9 w-9");

    const tagHtml = renderToStaticMarkup(createElement(Tag, { tone: "solid" }, "NEW"));
    expect(tagHtml).toContain("bg-ink");
    expect(tagHtml).toContain("px-inset-micro-x");

    const listHtml = renderToStaticMarkup(createElement(TagList, { items: ["A", "B", "C", "D"], max: 2 }));
    expect(listHtml).toContain("+2");
  });
});

describe("lib/params paramPositiveInt & paramPage", () => {
  it("accepts only safe positive decimal integers and rejects scientific, hex, overflow, and non-positive values", () => {
    expect(paramPositiveInt("1")).toBe(1);
    expect(paramPositiveInt("42")).toBe(42);
    expect(paramPositiveInt(" 7 ")).toBe(7);
    expect(paramPositiveInt(["12", "99"])).toBe(12);
    expect(paramPositiveInt(String(Number.MAX_SAFE_INTEGER))).toBe(Number.MAX_SAFE_INTEGER);

    for (const invalid of [
      undefined,
      "",
      "   ",
      "0",
      "-1",
      "+1",
      "1.5",
      "1e30",
      "1e2",
      "0x10",
      "0b10",
      "0o10",
      "1_000",
      "9007199254740992",
      "NaN",
      "Infinity",
    ]) {
      expect(paramPositiveInt(invalid), String(invalid)).toBeUndefined();
      expect(paramPage(invalid), String(invalid)).toBe(1);
    }

    expect(paramPage("3")).toBe(3);
  });
});

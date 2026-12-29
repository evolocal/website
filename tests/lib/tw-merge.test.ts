import { describe, expect, it } from "vitest";

import { mergeTailwindClasses } from "@/lib/tw-merge";
import { CUSTOM_SPACING_TOKENS } from "@/lib/tw-merge-tables";
import { cn } from "@/lib/utils";

describe("lib/tw-merge zero-dependency Tailwind v4 class conflict resolution", () => {
  it("resolves shorthand and longhand spacing, size, inset, overflow, and border conflicts with last-write-wins", () => {
    expect(cn("px-4", "p-2")).toBe("p-2");
    expect(cn("p-2", "px-4")).toBe("p-2 px-4");
    expect(cn("ps-3", "px-4")).toBe("px-4");
    expect(cn("px-4", "ps-3")).toBe("px-4 ps-3");
    expect(cn("pt-2 pb-4", "py-6")).toBe("py-6");
    expect(cn("mt-2 mr-4", "m-0")).toBe("m-0");
    expect(cn("top-2 left-4", "inset-0")).toBe("inset-0");
    expect(cn("inset-0", "top-2")).toBe("inset-0 top-2");
    expect(cn("w-6 h-8", "size-4")).toBe("size-4");
    expect(cn("size-4", "w-6 h-8")).toBe("size-4 w-6 h-8");
    expect(cn("gap-x-2 gap-y-4", "gap-6")).toBe("gap-6");
    expect(cn("overflow-x-auto", "overflow-hidden")).toBe("overflow-hidden");
    expect(cn("overflow-hidden", "overflow-x-auto")).toBe("overflow-hidden overflow-x-auto");
    expect(cn("rounded-t-sm", "rounded-none")).toBe("rounded-none");
    expect(cn("rounded-none", "rounded-t-sm")).toBe("rounded-none rounded-t-sm");
    expect(cn("w-full max-w-screen-md", "max-w-xl")).toBe("w-full max-w-xl");
  });

  it("disambiguates text-*, border-*, bg-*, font-*, flex-*, ring-*, outline-*, and shadow-* namespaces", () => {
    expect(cn("text-sm text-ink text-center text-pretty")).toBe("text-sm text-ink text-center text-pretty");
    expect(cn("text-[13px] text-sm")).toBe("text-sm");
    expect(cn("text-[#123] text-ink")).toBe("text-ink");
    expect(cn("text-sm/6 leading-5")).toBe("text-sm/6 leading-5");
    expect(cn("leading-5 text-sm/6")).toBe("text-sm/6");
    expect(cn("leading-5 text-[13px]")).toBe("text-[13px]");
    expect(cn("text-sm/6 text-lg")).toBe("text-lg");

    expect(cn("border border-rule border-dashed")).toBe("border border-rule border-dashed");
    expect(cn("border-2 border-red/50 border-0")).toBe("border-red/50 border-0");
    expect(cn("border-b border-rule border-b-2 border-b-seal")).toBe("border-rule border-b-2 border-b-seal");
    expect(cn("border-b-seal border-rule")).toBe("border-rule");
    expect(cn("border-l-4 border-x-2")).toBe("border-x-2");
    expect(cn("border-s border-rule ps-3 ps-4")).toBe("border-s border-rule ps-4");

    expect(cn("bg-ink bg-no-repeat bg-center bg-cover bg-clip-text")).toBe(
      "bg-ink bg-no-repeat bg-center bg-cover bg-clip-text",
    );
    expect(cn("bg-ink bg-seal/50")).toBe("bg-seal/50");
    expect(cn("bg-ink bg-[#123456]")).toBe("bg-[#123456]");
    expect(cn("bg-ink bg-[url(/a.png)]")).toBe("bg-ink bg-[url(/a.png)]");

    expect(cn("font-mono font-medium font-sans font-semibold")).toBe("font-sans font-semibold");

    expect(cn("flex flex-col flex-wrap flex-1")).toBe("flex flex-col flex-wrap flex-1");
    expect(cn("flex inline-flex")).toBe("inline-flex");
    expect(cn("flex-row flex-col")).toBe("flex-col");
    expect(cn("flex-1 flex-none")).toBe("flex-none");

    expect(cn("ring ring-2 ring-inset ring-seal/50")).toBe("ring-2 ring-inset ring-seal/50");
    expect(cn("outline outline-2 outline-dashed outline-ink outline-offset-2")).toBe(
      "outline-2 outline-dashed outline-ink outline-offset-2",
    );
    expect(cn("shadow shadow-sm shadow-ink/20")).toBe("shadow-sm shadow-ink/20");
    expect(cn("divide-y divide-rule divide-dashed")).toBe("divide-y divide-rule divide-dashed");
  });

  it("handles all custom semantic spacing tokens and negative spacing overrides", () => {
    expect(CUSTOM_SPACING_TOKENS.size).toBe(25);
    expect(cn("px-inset-control-x", "px-4")).toBe("px-4");
    expect(cn("px-4", "px-inset-control-compact-x")).toBe("px-inset-control-compact-x");
    expect(cn("px-inset-control-x", "p-inset-surface")).toBe("p-inset-surface");
    expect(cn("p-inset-surface", "px-inset-control-x")).toBe("p-inset-surface px-inset-control-x");
    expect(cn("gap-rel-tight", "gap-rel-section")).toBe("gap-rel-section");
    expect(cn("gap-x-rel-tight gap-y-rel-atomic", "gap-rel-block")).toBe("gap-rel-block");
    expect(cn("-mx-inset-nested", "mx-4")).toBe("mx-4");
    expect(cn("mx-4", "-mx-inset-nested-sm")).toBe("-mx-inset-nested-sm");
    expect(cn("space-y-rel-section", "space-y-4")).toBe("space-y-4");
    expect(cn("py-inset-row-y", "py-inset-row-compact-y")).toBe("py-inset-row-compact-y");
  });

  it("scopes conflicts strictly by modifier stack, handles !important and arbitrary properties, and preserves custom classes", () => {
    expect(cn("p-2 hover:p-4 sm:p-6 dark:p-8")).toBe("p-2 hover:p-4 sm:p-6 dark:p-8");
    expect(cn("hover:p-2 hover:p-4")).toBe("hover:p-4");
    expect(cn("hover:sm:p-2 sm:hover:p-4")).toBe("sm:hover:p-4");
    expect(cn("dark:text-ink dark:text-seal text-ink")).toBe("dark:text-seal text-ink");
    expect(cn("data-[state=open]:bg-ink data-[state=open]:bg-seal")).toBe("data-[state=open]:bg-seal");
    expect(cn("[&>svg]:w-4 [&>svg]:w-5")).toBe("[&>svg]:w-5");
    expect(cn("[color:red] [color:blue]")).toBe("[color:blue]");

    expect(cn("!p-4 p-2")).toBe("!p-4 p-2");
    expect(cn("p-2 !p-4")).toBe("p-2 !p-4");
    expect(cn("!p-4 p-2!")).toBe("p-2!");
    expect(cn("p-4! p-2!")).toBe("p-2!");

    expect(cn("sr-only not-sr-only")).toBe("not-sr-only");
    expect(cn("tabular-nums normal-nums")).toBe("normal-nums");
    expect(cn("truncate text-ellipsis")).toBe("truncate text-ellipsis");
    expect(cn("text-ellipsis truncate")).toBe("truncate");
    expect(cn("transition transition-colors duration-150 duration-300 ease-in ease-out")).toBe(
      "transition-colors duration-300 ease-out",
    );
    expect(cn("-rotate-12 rotate-180")).toBe("rotate-180");

    expect(cn("sb-root tool-logo dot-matrix group @container relative")).toBe(
      "sb-root tool-logo dot-matrix group @container relative",
    );
    expect(cn("font-mono font-[600]")).toBe("font-mono font-[600]");
    expect(cn("font-semibold font-[600]")).toBe("font-[600]");
    expect(cn("bg-ink bg-[linear-gradient(90deg,red,blue)]")).toBe("bg-ink bg-[linear-gradient(90deg,red,blue)]");
    expect(cn("bg-ink bg-linear-to-r bg-radial")).toBe("bg-ink bg-radial");
    expect(cn("shrink-0 flex-1")).toBe("flex-1");
    expect(cn("grow basis-1/2 flex-auto")).toBe("flex-auto");
    expect(cn("flex-1 shrink-0")).toBe("flex-1 shrink-0");
    expect(mergeTailwindClasses("")).toBe("");
    expect(mergeTailwindClasses("   foo   bar   foo  ")).toBe("foo bar foo");
  });
});

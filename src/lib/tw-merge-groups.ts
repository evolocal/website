import {
  CUSTOM_SPACING_TOKENS,
  EXACT_GROUPS,
  SIMPLE_PREFIXES,
  SPACING_KEYWORDS,
  SPACING_PREFIXES,
} from "@/lib/tw-merge-tables";

export interface UtilityClassification {
  group: string;
}

const FONT_SIZES = new Set(["xs", "sm", "base", "lg", "xl", "2xl", "3xl", "4xl", "5xl", "6xl", "7xl", "8xl", "9xl"]);
const TEXT_ALIGNS = new Set(["left", "center", "right", "justify", "start", "end"]);
const TEXT_WRAPS = new Set(["wrap", "nowrap", "balance", "pretty"]);
const TEXT_OVERFLOWS = new Set(["ellipsis", "clip"]);
const LINE_STYLES = new Set(["solid", "dashed", "dotted", "double", "hidden", "none"]);
const BORDER_SIDES = new Set(["t", "r", "b", "l", "x", "y", "s", "e"]);
const RADIUS_SIDES = new Set(["t", "r", "b", "l", "s", "e", "tl", "tr", "br", "bl", "ss", "se", "ee", "es"]);
const FONT_WEIGHTS = new Set([
  "thin",
  "extralight",
  "light",
  "normal",
  "medium",
  "semibold",
  "bold",
  "extrabold",
  "black",
]);
const BG_ATTACHMENTS = new Set(["fixed", "local", "scroll"]);
const BG_REPEATS = new Set(["repeat", "no-repeat", "repeat-x", "repeat-y", "repeat-round", "repeat-space"]);
const BG_SIZES = new Set(["auto", "cover", "contain"]);
const BG_POSITIONS = new Set([
  "bottom",
  "center",
  "left",
  "left-bottom",
  "left-top",
  "right",
  "right-bottom",
  "right-top",
  "top",
]);
const SHADOW_SIZES = new Set(["2xs", "xs", "sm", "md", "lg", "xl", "2xl", "inner", "none"]);
const OBJECT_FITS = new Set(["contain", "cover", "fill", "none", "scale-down"]);
const DECORATION_STYLES = new Set(["solid", "double", "dotted", "dashed", "wavy"]);
const FLEX_DIRECTIONS = new Set(["row", "row-reverse", "col", "col-reverse"]);
const FLEX_WRAPS = new Set(["wrap", "wrap-reverse", "nowrap"]);

const NUMBER_RE = /^\d+(?:\.\d+)?$/;
const FRACTION_RE = /^\d+\/\d+$/;
const LENGTH_LITERAL_RE =
  /^-?(?:\d+|\d*\.\d+)(?:px|rem|em|%|ch|ex|cap|ic|lh|rlh|vw|vh|vi|vb|vmin|vmax|svw|svh|lvw|lvh|dvw|dvh|cqw|cqh|cqi|cqb|cqmin|cqmax|cm|mm|in|pt|pc|Q)?$/i;

function isArbitrary(value: string): boolean {
  return (
    (value.startsWith("[") && value.endsWith("]") && value.length > 2) ||
    (value.startsWith("(") && value.endsWith(")") && value.length > 2)
  );
}

function isArbitraryLength(value: string): boolean {
  if (!isArbitrary(value)) return false;
  const inner = value.slice(1, -1).trim();
  if (
    inner.startsWith("length:") ||
    inner.startsWith("percentage:") ||
    inner.startsWith("line-width:") ||
    inner.startsWith("absolute-size:") ||
    inner.startsWith("relative-size:")
  ) {
    return true;
  }
  if (
    inner.startsWith("color:") ||
    inner.startsWith("url:") ||
    inner.startsWith("image:") ||
    inner.startsWith("shadow:") ||
    inner.startsWith("position:") ||
    inner.startsWith("family-name:") ||
    inner.startsWith("generic-name:") ||
    inner.startsWith("#") ||
    /^(?:rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|color-mix|color)\(/i.test(inner)
  ) {
    return false;
  }
  if (value.startsWith("(")) {
    return (
      inner.startsWith("--spacing-") ||
      inner.startsWith("--space-") ||
      inner.startsWith("--text-") ||
      inner.startsWith("--layout-")
    );
  }
  return (
    LENGTH_LITERAL_RE.test(inner) ||
    /^(?:calc|min|max|clamp)\(/i.test(inner) ||
    /^var\(--(?:spacing|space|text|layout)-/i.test(inner)
  );
}

function isSpacingValue(value: string): boolean {
  return (
    NUMBER_RE.test(value) ||
    FRACTION_RE.test(value) ||
    SPACING_KEYWORDS.has(value) ||
    CUSTOM_SPACING_TOKENS.has(value) ||
    isArbitrary(value)
  );
}

function splitSlashModifier(value: string): { base: string; hasModifier: boolean } {
  let bracketDepth = 0;
  let parenDepth = 0;
  let slashIndex = -1;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (ch === "[") bracketDepth += 1;
    else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === "(") parenDepth += 1;
    else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === "/" && bracketDepth === 0 && parenDepth === 0) slashIndex = i;
  }
  if (slashIndex === -1) return { base: value, hasModifier: false };
  return { base: value.slice(0, slashIndex), hasModifier: true };
}

function classifyText(rest: string): UtilityClassification {
  if (rest.startsWith("shadow-") || rest === "shadow") return { group: "text-shadow" };
  const { base, hasModifier } = splitSlashModifier(rest);
  if (!hasModifier) {
    if (TEXT_ALIGNS.has(base)) return { group: "text-align" };
    if (TEXT_WRAPS.has(base)) return { group: "text-wrap" };
    if (TEXT_OVERFLOWS.has(base)) return { group: "text-overflow" };
  }
  if (FONT_SIZES.has(base) || isArbitraryLength(base)) {
    return { group: "font-size" };
  }
  return { group: "text-color" };
}

function classifyBorder(rest: string): UtilityClassification {
  if (LINE_STYLES.has(rest)) return { group: "border-style" };
  if (rest === "collapse" || rest === "separate") return { group: "border-collapse" };
  if (rest.startsWith("spacing-x-")) return { group: "border-spacing-x" };
  if (rest.startsWith("spacing-y-")) return { group: "border-spacing-y" };
  if (rest.startsWith("spacing-")) return { group: "border-spacing" };
  if (BORDER_SIDES.has(rest)) return { group: `border-w-${rest}` };
  const dash = rest.indexOf("-");
  if (dash > 0) {
    const side = rest.slice(0, dash);
    const val = rest.slice(dash + 1);
    if (BORDER_SIDES.has(side)) {
      if (NUMBER_RE.test(val) || isArbitraryLength(val)) return { group: `border-w-${side}` };
      return { group: `border-color-${side}` };
    }
  }
  if (NUMBER_RE.test(rest) || isArbitraryLength(rest)) return { group: "border-w" };
  return { group: "border-color" };
}

function classifyBg(rest: string): UtilityClassification {
  if (BG_ATTACHMENTS.has(rest)) return { group: "bg-attachment" };
  if (rest.startsWith("clip-")) return { group: "bg-clip" };
  if (rest.startsWith("origin-")) return { group: "bg-origin" };
  if (BG_REPEATS.has(rest)) return { group: "bg-repeat" };
  if (BG_SIZES.has(rest) || (isArbitrary(rest) && /^\[(?:length|size):/.test(rest))) {
    return { group: "bg-size" };
  }
  if (BG_POSITIONS.has(rest) || (isArbitrary(rest) && /^\[position:/.test(rest))) {
    return { group: "bg-position" };
  }
  if (
    rest === "none" ||
    rest === "linear" ||
    rest === "radial" ||
    rest === "conic" ||
    rest.startsWith("gradient-") ||
    rest.startsWith("linear-") ||
    rest.startsWith("radial-") ||
    rest.startsWith("conic-") ||
    (isArbitrary(rest) && /^\[(?:url\(|image:|(?:repeating-)?(?:linear|radial|conic)-gradient\()/.test(rest))
  ) {
    return { group: "bg-image" };
  }
  if (rest.startsWith("blend-")) return { group: "bg-blend" };
  return { group: "bg-color" };
}

function classifySpecialPrefix(utility: string): UtilityClassification | null {
  if (utility.startsWith("text-")) return classifyText(utility.slice(5));
  if (utility.startsWith("border-")) return classifyBorder(utility.slice(7));
  if (utility.startsWith("bg-")) return classifyBg(utility.slice(3));

  if (utility.startsWith("font-")) {
    const rest = utility.slice(5);
    if (rest.startsWith("stretch-")) return { group: "font-stretch" };
    if (FONT_WEIGHTS.has(rest) || NUMBER_RE.test(rest) || /^\[(?:\d+(?:\.\d+)?|number:)/.test(rest)) {
      return { group: "font-weight" };
    }
    return { group: "font-family" };
  }

  if (utility.startsWith("flex-")) {
    const rest = utility.slice(5);
    if (FLEX_DIRECTIONS.has(rest)) return { group: "flex-direction" };
    if (FLEX_WRAPS.has(rest)) return { group: "flex-wrap" };
    if (rest === "grow" || rest.startsWith("grow-")) return { group: "grow" };
    if (rest === "shrink" || rest.startsWith("shrink-")) return { group: "shrink" };
    return { group: "flex" };
  }

  if (utility === "rounded") return { group: "radius" };
  if (utility.startsWith("rounded-")) {
    const rest = utility.slice(8);
    const dash = rest.indexOf("-");
    const dir = dash === -1 ? rest : rest.slice(0, dash);
    if (RADIUS_SIDES.has(dir)) return { group: `radius-${dir}` };
    return { group: "radius" };
  }

  if (utility.startsWith("ring-")) {
    const rest = utility.slice(5);
    if (rest === "inset") return { group: "ring-inset" };
    if (rest.startsWith("offset-")) {
      const off = rest.slice(7);
      if (NUMBER_RE.test(off) || isArbitraryLength(off)) return { group: "ring-offset-w" };
      return { group: "ring-offset-color" };
    }
    if (NUMBER_RE.test(rest) || isArbitraryLength(rest)) return { group: "ring-w" };
    return { group: "ring-color" };
  }

  if (utility.startsWith("outline-")) {
    const rest = utility.slice(8);
    if (LINE_STYLES.has(rest)) return { group: "outline-style" };
    if (rest.startsWith("offset-")) return { group: "outline-offset" };
    if (NUMBER_RE.test(rest) || isArbitraryLength(rest)) return { group: "outline-w" };
    return { group: "outline-color" };
  }

  if (utility.startsWith("shadow-")) {
    const rest = utility.slice(7);
    if (SHADOW_SIZES.has(rest) || /^\[shadow:/.test(rest)) return { group: "shadow" };
    return { group: "shadow-color" };
  }

  if (utility.startsWith("divide-")) {
    const rest = utility.slice(7);
    if (rest === "x-reverse") return { group: "divide-x-reverse" };
    if (rest === "y-reverse") return { group: "divide-y-reverse" };
    if (rest === "x" || rest.startsWith("x-")) return { group: "divide-x" };
    if (rest === "y" || rest.startsWith("y-")) return { group: "divide-y" };
    if (LINE_STYLES.has(rest)) return { group: "divide-style" };
    return { group: "divide-color" };
  }

  if (utility.startsWith("space-x-")) {
    const rest = utility.slice(8);
    if (rest === "reverse") return { group: "space-x-reverse" };
    return isSpacingValue(rest) ? { group: "space-x" } : null;
  }
  if (utility.startsWith("space-y-")) {
    const rest = utility.slice(8);
    if (rest === "reverse") return { group: "space-y-reverse" };
    return isSpacingValue(rest) ? { group: "space-y" } : null;
  }

  if (utility.startsWith("decoration-")) {
    const rest = utility.slice(11);
    if (DECORATION_STYLES.has(rest)) return { group: "decoration-style" };
    if (rest === "auto" || rest === "from-font" || NUMBER_RE.test(rest) || isArbitraryLength(rest)) {
      return { group: "decoration-thickness" };
    }
    return { group: "decoration-color" };
  }

  if (utility.startsWith("stroke-")) {
    const rest = utility.slice(7);
    if (NUMBER_RE.test(rest) || isArbitraryLength(rest)) return { group: "stroke-w" };
    return { group: "stroke-color" };
  }

  if (utility.startsWith("object-")) {
    const rest = utility.slice(7);
    if (OBJECT_FITS.has(rest)) return { group: "object-fit" };
    return { group: "object-position" };
  }

  if (utility.startsWith("break-")) {
    const rest = utility.slice(6);
    if (rest.startsWith("before-")) return { group: "break-before" };
    if (rest.startsWith("after-")) return { group: "break-after" };
    if (rest.startsWith("inside-")) return { group: "break-inside" };
    if (rest === "normal" || rest === "words" || rest === "all" || rest === "keep") {
      return { group: "word-break" };
    }
    return null;
  }

  if (utility.startsWith("col-")) {
    const rest = utility.slice(4);
    if (rest === "auto") return { group: "col-start-end" };
    if (rest.startsWith("span-")) return { group: "col-span" };
    if (rest.startsWith("start-")) return { group: "col-start" };
    if (rest.startsWith("end-")) return { group: "col-end" };
    return null;
  }

  if (utility.startsWith("row-")) {
    const rest = utility.slice(4);
    if (rest === "auto") return { group: "row-start-end" };
    if (rest.startsWith("span-")) return { group: "row-span" };
    if (rest.startsWith("start-")) return { group: "row-start" };
    if (rest.startsWith("end-")) return { group: "row-end" };
    return null;
  }

  if (utility.startsWith("list-")) {
    const rest = utility.slice(5);
    if (rest === "inside" || rest === "outside") return { group: "list-position" };
    if (rest.startsWith("image-")) return { group: "list-image" };
    return { group: "list-type" };
  }

  return null;
}

export function classifyUtility(utility: string): UtilityClassification | null {
  if (utility.startsWith("[") && utility.endsWith("]")) {
    const colon = utility.indexOf(":");
    if (colon > 1) return { group: `arb-prop:${utility.slice(1, colon)}` };
    return null;
  }

  const exact = EXACT_GROUPS[utility];
  if (exact) return { group: exact };

  const special = classifySpecialPrefix(utility);
  if (special) return special;

  for (const prefix of SPACING_PREFIXES) {
    if (utility.startsWith(prefix)) {
      const rest = utility.slice(prefix.length);
      if (isSpacingValue(rest)) return { group: prefix.slice(0, -1) };
      return null;
    }
  }

  for (const [prefix, group] of SIMPLE_PREFIXES) {
    if (utility.startsWith(prefix) && utility.length > prefix.length) {
      return { group };
    }
  }

  return null;
}

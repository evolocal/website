import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { buildFacetDropdownOptions } from "@/components/site/benchmarks-toolbar";
import {
  DropdownSelect,
  computeDropdownMenuMaxHeight,
  findNextDropdownIndex,
  findTypeaheadOptionIndex,
  type DropdownSelectOption,
} from "@/components/ui/dropdown-select";

const SAMPLE_OPTIONS: DropdownSelectOption[] = [
  { value: "all", label: "全部硬件", triggerMeta: "3 种", count: 76, title: "全部硬件 · 3 种 (76)", dividerAfter: true },
  { value: "m4-max", label: "Apple M4 Max 128GB", triggerMeta: "42", count: 42 },
  { value: "rtx-5090", label: "ZOTAC RTX 5090 32GB", triggerMeta: "20", count: 20 },
  { value: "rtx-4090", label: "RTX 4090 24GB", triggerMeta: "14", count: 14 },
];

describe("DropdownSelect keyboard & typeahead helpers", () => {
  it("steps and wraps cleanly on ArrowDown, ArrowUp, Home, End", () => {
    expect(findNextDropdownIndex(0, "ArrowDown", 4)).toBe(1);
    expect(findNextDropdownIndex(3, "ArrowDown", 4)).toBe(0);
    expect(findNextDropdownIndex(0, "ArrowUp", 4)).toBe(3);
    expect(findNextDropdownIndex(2, "Home", 4)).toBe(0);
    expect(findNextDropdownIndex(1, "End", 4)).toBe(3);
    expect(findNextDropdownIndex(0, "ArrowDown", 0)).toBe(-1);
  });

  it("matches options by case-insensitive prefix first and falls back to substring", () => {
    expect(findTypeaheadOptionIndex(SAMPLE_OPTIONS, "app", 0)).toBe(1);
    expect(findTypeaheadOptionIndex(SAMPLE_OPTIONS, "rtx", 0)).toBe(3);
    expect(findTypeaheadOptionIndex(SAMPLE_OPTIONS, "5090", 0)).toBe(2);
    expect(findTypeaheadOptionIndex(SAMPLE_OPTIONS, "nonexistent", 0)).toBe(-1);
  });

  it("clamps menu viewport max-height to available vertical space in short viewports", () => {
    expect(computeDropdownMenuMaxHeight(500)).toBe(272);
    expect(computeDropdownMenuMaxHeight(202)).toBe(196);
    expect(computeDropdownMenuMaxHeight(120.8)).toBe(114);
    expect(computeDropdownMenuMaxHeight(40)).toBe(72);
  });
});

describe("DropdownSelect rendering", () => {
  it("renders a closed square-edged trigger with compact metadata and listbox ARIA attributes", () => {
    const $ = load(
      renderToStaticMarkup(
        createElement(DropdownSelect, {
          value: "all",
          options: SAMPLE_OPTIONS,
          onChange: () => {},
          ariaLabel: "按硬件筛选",
        }),
      ),
    );
    const trigger = $('button[aria-label="按硬件筛选"]');
    expect(trigger.attr("aria-haspopup")).toBe("listbox");
    expect(trigger.attr("aria-expanded")).toBe("false");
    expect(trigger.attr("aria-controls")).toBeUndefined();
    expect(trigger.attr("data-active")).toBeUndefined();
    expect(trigger.attr("title")).toBe("全部硬件 · 3 种 (76)");
    expect(trigger.text()).toContain("全部硬件");
    expect(trigger.text()).toContain("3 种");
    expect($('[role="listbox"]')).toHaveLength(0);
  });

  it("renders active filter indicator and open listbox with divider and counts", () => {
    const $ = load(
      renderToStaticMarkup(
        createElement(DropdownSelect, {
          value: "rtx-5090",
          active: true,
          defaultOpen: true,
          align: "end",
          options: SAMPLE_OPTIONS,
          onChange: () => {},
          ariaLabel: "按硬件筛选",
        }),
      ),
    );
    const trigger = $('button[aria-label="按硬件筛选"]');
    expect(trigger.attr("aria-expanded")).toBe("true");
    expect(trigger.attr("data-active")).toBe("true");
    expect(trigger.attr("aria-controls")).toMatch(/-listbox$/);

    const listbox = $('[role="listbox"]');
    expect(listbox).toHaveLength(1);
    expect(listbox.attr("id")).toBe(trigger.attr("aria-controls"));

    const options = $('[role="option"]');
    expect(options).toHaveLength(4);
    expect(options.eq(0).attr("class")).toContain("border-rule-strong");
    expect(options.eq(2).attr("aria-selected")).toBe("true");
    expect(options.eq(2).text()).toContain("ZOTAC RTX 5090 32GB");
    expect(options.eq(2).text()).toContain("20");
  });
});

describe("buildFacetDropdownOptions", () => {
  it("builds All option with divider and preserves missing URL filter values", () => {
    const options = buildFacetDropdownOptions({
      allLabel: "全部硬件",
      formatAllLabel: (all, kinds, total) => `${all} · ${kinds} 种 (${total})`,
      formatTriggerMeta: (kinds) => `${kinds} 种`,
      formatMissingValue: (val) => `已下线: ${val}`,
      value: "legacy-gpu",
      options: [{ key: "m4-max", label: "Apple M4 Max 128GB", count: 12 }],
    });

    expect(options).toHaveLength(3);
    expect(options[0]).toMatchObject({
      value: "all",
      label: "全部硬件",
      triggerMeta: "1 种",
      count: 12,
      dividerAfter: true,
    });
    expect(options[1]).toMatchObject({
      value: "legacy-gpu",
      label: "已下线: legacy-gpu",
      triggerMeta: "0",
      count: 0,
    });
    expect(options[2]).toMatchObject({
      value: "m4-max",
      label: "Apple M4 Max 128GB",
      triggerMeta: "12",
      count: 12,
    });
  });
});

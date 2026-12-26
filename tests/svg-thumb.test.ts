import { describe, expect, it } from "vitest";

import { svgDataUri } from "@/modules/community/svg-thumb";

function decode(uri: string): string {
  const prefix = "data:image/svg+xml;charset=utf-8,";
  expect(uri.startsWith(prefix)).toBe(true);
  return decodeURIComponent(uri.slice(prefix.length));
}

describe("svgDataUri", () => {
  it("adds the SVG namespace when the model omitted it", () => {
    expect(decode(svgDataUri('<svg viewBox="0 0 1 1"></svg>'))).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>',
    );
  });

  it("keeps an existing namespace and declares xlink when used", () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><use xlink:href="#a"/></svg>';
    expect(decode(svgDataUri(svg))).toBe(
      '<svg xmlns:xlink="http://www.w3.org/1999/xlink" xmlns="http://www.w3.org/2000/svg"><use xlink:href="#a"/></svg>',
    );
  });

  it("leaves a prolog in place and encodes characters that would break the URI", () => {
    const svg = '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"><text>#&%</text></svg>';
    const uri = svgDataUri(svg);
    expect(uri).not.toContain("#");
    expect(decode(uri)).toBe(svg);
  });

  it("skips leading XML comments and PIs so xmlns is injected on the real root <svg>", () => {
    const withComment = '<!-- <svg> --><svg viewBox="0 0 10 10"><circle r="5"/></svg>';
    expect(decode(svgDataUri(withComment))).toBe(
      '<!-- <svg> --><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle r="5"/></svg>',
    );

    const withPiAndComment =
      '<?xml version="1.0" encoding="UTF-8"?>\n<!-- <svg> -->\n<svg viewBox="0 0 10 10"><use xlink:href="#a"/></svg>';
    expect(decode(svgDataUri(withPiAndComment))).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n<!-- <svg> -->\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10"><use xlink:href="#a"/></svg>',
    );
  });

  it("respects quoted attributes containing '>' without duplicating xmlns", () => {
    const doubleQuoted = '<svg data-expr="a>b" xmlns="http://www.w3.org/2000/svg"><circle r="5"/></svg>';
    expect(decode(svgDataUri(doubleQuoted))).toBe(doubleQuoted);

    const singleQuoted = "<svg data-expr='a>b' xmlns='http://www.w3.org/2000/svg'><circle r='5'/></svg>";
    expect(decode(svgDataUri(singleQuoted))).toBe(singleQuoted);

    const missingXmlnsWithGt = '<svg data-expr="a>b" viewBox="0 0 10 10"><circle r="5"/></svg>';
    expect(decode(svgDataUri(missingXmlnsWithGt))).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" data-expr="a>b" viewBox="0 0 10 10"><circle r="5"/></svg>',
    );

    const attrValueWithXmlnsText = '<svg data-note="xmlns=fake" viewBox="0 0 10 10"></svg>';
    expect(decode(svgDataUri(attrValueWithXmlnsText))).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" data-note="xmlns=fake" viewBox="0 0 10 10"></svg>',
    );
  });

  it("handles self-closing, namespace-prefixed, and non-svg comment-only inputs cleanly", () => {
    expect(decode(svgDataUri("<svg/>"))).toBe('<svg xmlns="http://www.w3.org/2000/svg"/>');
    expect(decode(svgDataUri('<svg:svg viewBox="0 0 10 10"></svg:svg>'))).toBe(
      '<svg:svg xmlns:svg="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg:svg>',
    );
    expect(decode(svgDataUri("<!-- <svg> -->"))).toBe("<!-- <svg> -->");
    expect(decode(svgDataUri("<!-- <svg> --><div>not svg</div>"))).toBe("<!-- <svg> --><div>not svg</div>");
  });
});

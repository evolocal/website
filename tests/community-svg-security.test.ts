import { describe, expect, it } from "vitest";

import { communitySubmissionInputSchema } from "@/modules/community/contracts";
import { isAcceptableSvg as isAcceptableSvgWeb } from "@/modules/community/svg-validate";
import { isAcceptableSvg as isAcceptableSvgEdge } from "../supabase/functions/inferyard-submit/svg";
import { parseCommunitySubmission } from "../supabase/functions/inferyard-submit/validate";

const PELICAN_BASE = {
  schema_version: "community-submission.v1" as const,
  source_manifest_sha256: "b".repeat(64),
  artifact_id: "model-qwen3-8b-q4",
  engine: "llama-cpp",
  backend: "metal",
  suite: "zh-svg-pelican",
  bundle_version: "1.0.0",
  scorer_version: "phase2.v3",
  reasoning_mode: "off" as const,
  speed_metric: "decode_tps" as const,
  speed_tps: 45.2,
  passed: null,
  total: null,
  pass_rate: null,
  peak_mem_bytes: 5_000_000_000,
  hardware_label: "Apple M4 Max 64GB",
  hardware_class: "apple-m4-max-64gb",
};

function expectSvgParity(svg: string, expected: boolean, label: string) {
  expect(isAcceptableSvgWeb(svg), `web [${label}]`).toBe(expected);
  expect(isAcceptableSvgEdge(svg), `edge [${label}]`).toBe(expected);
}

describe("WS-C1 SVG validator hardening (Edge + Web parity)", () => {
  it("shares a single canonical implementation across Edge and Web", () => {
    expect(isAcceptableSvgWeb).toBe(isAcceptableSvgEdge);
  });

  it("rejects <style> tag injection, malformed end tags, unclosed <style>, and unsafe CSS URIs", () => {
    const cases: Array<[string, string]> = [
      ["script-in-style", '<svg xmlns="http://www.w3.org/2000/svg"><style><script>alert(1)</script></style></svg>'],
      ["foreignObject-in-style", '<svg xmlns="http://www.w3.org/2000/svg"><style><foreignObject><body onload="alert(1)"/></foreignObject></style></svg>'],
      ["image-onerror-in-style", '<svg xmlns="http://www.w3.org/2000/svg"><style><image href="x" onerror="alert(1)"/></style></svg>'],
      ["style-close-slash", "<svg><style></style/><script>alert(1)</script></svg>"],
      ["style-close-attr", "<svg><style></style x><foreignObject><body onload=alert(1)/></foreignObject></svg>"],
      ["style-unclosed", "<svg><style>.a { fill: red; }</svg>"],
      ["style-unclosed-eof", "<svg><style>.a { fill: red; }"],
      ["style-comment-lt", "<svg><style><!-- <script>alert(1)</script> --></style></svg>"],
      ["style-cdata-unsafe-js", "<svg><style><![CDATA[a { background: url(javascript:alert(1)); }]]></style></svg>"],
      ["style-cdata-unsafe-data", "<svg><style><![CDATA[a { background: url(data:image/svg+xml,foo); }]]></style></svg>"],
      ["style-cdata-unsafe-import", '<svg><style><![CDATA[@import url("https://evil.example/a.css");]]></style></svg>'],
      ["style-cdata-breakout", "<svg><style><![CDATA[</style><script>alert(1)</script>]]></style></svg>"],
      ["style-cdata-split-js", "<svg><style>a { background: url(java<![CDATA[script:alert(1)]]>); }</style></svg>"],
      ["style-cdata-unclosed", "<svg><style><![CDATA[.a { fill: red; }</style></svg>"],
      ["style-url-data", '<svg><style>a { background: url(data:image/svg+xml;base64,PHN2Zy8+); }</style></svg>'],
      ["style-url-vbscript", '<svg><style>a { background: url("vbscript:msgbox(1)"); }</style></svg>'],
      ["style-url-css-escape", "<svg><style>a { background: url(\\64 ata:image/svg+xml,foo); }</style></svg>"],
      ["style-url-css-comment", "<svg><style>a { background: url(java/*x*/script:alert(1)); }</style></svg>"],
      ["style-import", '<svg><style>@import url("https://evil.example/a.css");</style></svg>'],
      ["style-expression", "<svg><style>a { width: expression(alert(1)); }</style></svg>"],
      ["style-image-set-data", '<svg><style>a { background-image: image-set("data:image/svg+xml,x" 1x); }</style></svg>'],
      ["inline-style-data", '<svg><rect style="background: url(data:image/svg+xml,foo)"/></svg>'],
      ["presentation-fill-data", '<svg><rect fill="url(data:image/svg+xml,foo)"/></svg>'],
    ];
    for (const [label, svg] of cases) {
      expectSvgParity(svg, false, label);
    }
  });

  it("rejects HTML5 abrupt comments, --!> comment close differentials, and unclosed comments", () => {
    const cases: Array<[string, string]> = [
      ["abrupt-<!-->", "<svg><!--><script>alert(1)</script></svg>"],
      ["abrupt-<!--->", "<svg><!---><script>alert(1)</script></svg>"],
      ["abrupt-onerror", "<svg><!--><img src=x onerror=alert(1)></svg>"],
      ["comment-bang-close", "<svg><!-- foo --!><script>alert(1)</script> --></svg>"],
      ["comment-unclosed", "<svg><!-- unclosed comment</svg>"],
      ["trailing-unclosed-comment", "<svg></svg><!-- unclosed"],
      ["trailing-abrupt-comment", "<svg></svg><!-->"],
    ];
    for (const [label, svg] of cases) {
      expectSvgParity(svg, false, label);
    }
  });

  it("rejects XML processing instructions except a single clean leading <?xml ...?> declaration", () => {
    const rejected: Array<[string, string]> = [
      ["xml-stylesheet-http", '<?xml-stylesheet type="text/xsl" href="https://evil.example/x.xsl"?><svg xmlns="http://www.w3.org/2000/svg"/>'],
      ["xml-stylesheet-js", '<?xml-stylesheet type="text/xsl" href="javascript:alert(1)"?><svg xmlns="http://www.w3.org/2000/svg"/>'],
      ["xml-decl-href", '<?xml version="1.0" href="javascript:alert(1)"?><svg/>'],
      ["xml-decl-after-root", '<svg><?xml version="1.0"?></svg>'],
      ["xml-decl-after-comment", '<!-- hi --><?xml version="1.0"?><svg/>'],
      ["xml-decl-duplicate", '<?xml version="1.0"?><?xml version="1.0"?><svg/>'],
      ["generic-pi", '<?target data?><svg/>'],
      ["pi-unclosed", '<?xml version="1.0"<svg/>'],
    ];
    for (const [label, svg] of rejected) {
      expectSvgParity(svg, false, label);
    }

    const accepted: Array<[string, string]> = [
      ["xml-decl-basic", '<?xml version="1.0"?><svg/>'],
      ["xml-decl-utf8-standalone", '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<svg viewBox="0 0 10 10"><circle r="4"/></svg>'],
      ["xml-decl-single-quotes", "<?xml version='1.0' encoding='UTF-8'?><svg></svg>"],
    ];
    for (const [label, svg] of accepted) {
      expectSvgParity(svg, true, label);
    }
  });

  it("rejects dangerous tags, XHTML namespace injection, and SMIL attributeName attacks while allowing safe pelican animations", () => {
    const rejected: Array<[string, string]> = [
      ["iframe-srcdoc", '<svg xmlns="http://www.w3.org/2000/svg"><iframe xmlns="http://www.w3.org/1999/xhtml" srcdoc="&lt;script&gt;alert(1)&lt;/script&gt;"/></svg>'],
      ["object", "<svg><object data='x'/></svg>"],
      ["embed", "<svg><embed src='x'/></svg>"],
      ["applet", "<svg><applet code='x'/></svg>"],
      ["base", "<svg><base href='https://evil.example/'/></svg>"],
      ["meta", "<svg><meta http-equiv='refresh' content='0;url=https://evil.example'/></svg>"],
      ["link", "<svg><link rel='stylesheet' href='https://evil.example/a.css'/></svg>"],
      ["set-onbegin", '<svg xmlns="http://www.w3.org/2000/svg"><set attributeName="onbegin" to="alert(1)"/></svg>'],
      ["handler", "<svg><handler>alert(1)</handler></svg>"],
      ["listener", "<svg><ev:listener event='load' handler='#h'/></svg>"],
      ["namespaced-iframe", "<svg><xhtml:iframe src='x'/></svg>"],
      ["xhtml-namespace", '<svg xmlns="http://www.w3.org/2000/svg"><div xmlns="http://www.w3.org/1999/xhtml">x</div></svg>'],
      ["animate-onbegin-target", '<svg><animate attributeName="onbegin" to="alert(1)"/></svg>'],
      ["animate-entity-onload-target", '<svg><animate attributeName="&#111;nload" to="alert(1)"/></svg>'],
      ["animate-href-target", '<svg><animate attributeName="href" to="https://evil.example"/></svg>'],
      ["animate-xlink-href-target", '<svg><animate attributeName="xlink:href" values="#a;#b"/></svg>'],
      ["animate-style-target", '<svg><animate attributeName="style" to="fill:red"/></svg>'],
    ];
    for (const [label, svg] of rejected) {
      expectSvgParity(svg, false, label);
    }

    const acceptedAnimations: Array<[string, string]> = [
      [
        "pelican-animateTransform",
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g><circle r="10"/><animateTransform attributeName="transform" type="rotate" from="0 50 50" to="360 50 50" dur="2s" repeatCount="indefinite"/></g></svg>',
      ],
      [
        "pelican-animate-r",
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle r="6"><animate attributeName="r" values="6;9;6" dur="1s" repeatCount="indefinite"/></circle></svg>',
      ],
      [
        "pelican-animateMotion",
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle r="5"><animateMotion path="M0,0 L80,0" dur="3s" repeatCount="indefinite"/></circle></svg>',
      ],
      [
        "css-data-pseudoclass-and-fragment-url",
        '<svg xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g"/></defs><style>.data:hover { opacity: 0.8; } rect { fill: url(#g); }</style><rect width="10" height="10"/></svg>',
      ],
      [
        "style-cdata-basic",
        '<svg xmlns="http://www.w3.org/2000/svg"><style><![CDATA[.a { fill: red; } g > path { stroke: #111; }]]></style><g><path d="M0 0 L10 10"/></g></svg>',
      ],
      [
        "style-cdata-multiline",
        '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><style>\n  <![CDATA[\n    .wing { fill: #fff; }\n  ]]>\n</style><circle class="wing" r="10"/></svg>',
      ],
    ];
    for (const [label, svg] of acceptedAnimations) {
      expectSvgParity(svg, true, label);
    }
  });

  it("rejects data: and vbscript: URIs across URL-bearing attributes and entity obfuscation", () => {
    const rejected: Array<[string, string]> = [
      ["use-data-href", '<svg xmlns="http://www.w3.org/2000/svg"><use href="data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+#a"/></svg>'],
      ["use-data-xlink-href", '<svg><use xlink:href="data:image/svg+xml,%3Csvg/%3E#a"/></svg>'],
      ["data-entity-encoded", '<svg><use href="&#100;ata&colon;image/svg+xml,foo"/></svg>'],
      ["data-whitespace-split", '<svg><use href="da&#x09;ta:image/svg+xml,foo"/></svg>'],
      ["vbscript-href", '<svg><a href="vbscript:msgbox(1)"><rect/></a></svg>'],
      ["data-src", '<svg><image src="data:image/svg+xml,foo"/></svg>'],
      ["data-action", '<svg><g action="data:text/html,foo"/></svg>'],
      ["data-formaction", '<svg><g formaction="vbscript:msgbox(1)"/></svg>'],
      ["data-from", '<svg><animate attributeName="x" from="data:text/html,foo" to="1"/></svg>'],
      ["data-to", '<svg><animate attributeName="x" from="0" to="data:text/html,foo"/></svg>'],
      ["data-values", '<svg><animate attributeName="x" values="0;data:text/html,foo"/></svg>'],
    ];
    for (const [label, svg] of rejected) {
      expectSvgParity(svg, false, label);
    }
  });

  it("requires a real closed root <svg> element and rejects malformed/unclosed tags and NUL bytes", () => {
    const rejected: Array<[string, string]> = [
      ["comment-only-svg", "<!-- <svg> -->"],
      ["comment-fake-svg-div", "<!-- <svg> --><div>not an svg at all</div>"],
      ["div-wrapping-svg", "<div><svg></svg></div>"],
      ["leading-text", "hello <svg/>"],
      ["trailing-text", "<svg/> trailing"],
      ["trailing-script", "<svg></svg><script>alert(1)</script>"],
      ["trailing-div", "<svg/><div>extra</div>"],
      ["unclosed-root-svg", '<svg viewBox="0 0 10 10"><rect width="5" height="5"/>'],
      ["mismatched-svg-close", "<svg><rect/></svg:svg>"],
      ["lt-inside-start-tag", '<svg><rect a="1"<script>alert(1)</script></svg>'],
      ["unclosed-quote", '<svg><rect x="unclosed/></svg>'],
      ["unclosed-start-tag", '<svg><rect x="1"'],
      ["unquoted-slash-event", "<svg><rect a=b/onload=alert(1)></svg>"],
      ["malformed-close-tag", "<svg><g></g/></svg>"],
      ["unclosed-cdata", "<svg><desc><![CDATA[abc</desc></svg>"],
      ["leading-cdata", "<![CDATA[><script>alert(1)</script>]]><svg/>"],
      ["nul-byte", "<svg>\u0000<circle r='1'/></svg>"],
    ];
    for (const [label, svg] of rejected) {
      expectSvgParity(svg, false, label);
    }
  });

  it("rejects bypass payloads end-to-end in zh-svg-pelican submission parsing across Edge and Zod", () => {
    const bypasses = [
      "<svg><!--><script>alert(1)</script></svg>",
      "<svg><style></style/><script>alert(1)</script></svg>",
      '<svg xmlns="http://www.w3.org/2000/svg"><style><script>alert(1)</script></style></svg>',
      '<?xml-stylesheet type="text/xsl" href="javascript:alert(1)"?><svg xmlns="http://www.w3.org/2000/svg"/>',
      '<svg xmlns="http://www.w3.org/2000/svg"><use href="data:image/svg+xml;base64,PHN2Zy8+"/></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><set attributeName="onbegin" to="alert(1)"/></svg>',
      "<!-- <svg> --><div>not an svg</div>",
    ];
    for (const svg of bypasses) {
      const payload = { ...PELICAN_BASE, svg_outputs: [{ case_id: "svg-pelican-01", svg }] };
      expect(communitySubmissionInputSchema.safeParse(payload).success, svg).toBe(false);
      expect(() => parseCommunitySubmission(payload), svg).toThrow("invalid_svg_outputs");
    }
    const validCdataSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><style><![CDATA[g > circle { fill: #2563eb; }]]></style><g><circle cx="50" cy="50" r="20"/></g></svg>';
    const validPayload = {
      ...PELICAN_BASE,
      svg_outputs: [{ case_id: "svg-pelican-cdata", svg: validCdataSvg }],
    };
    expect(communitySubmissionInputSchema.safeParse(validPayload).success).toBe(true);
    expect(parseCommunitySubmission(validPayload).svg_outputs).toEqual([
      { case_id: "svg-pelican-cdata", svg: validCdataSvg },
    ]);
  });
});

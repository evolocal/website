import { describe, expect, it } from "vitest";

import { canonicalizeUrl, dedupeKeyFor, titleKeyFor, truncate } from "@/modules/ingest/normalize";

describe("canonicalizeUrl", () => {
  it("把同一个页面的 http、https、v1、v2、pdf 写法归到同一个 arXiv 摘要页", () => {
    const expected = "https://arxiv.org/abs/2401.12345";
    expect(canonicalizeUrl("http://arxiv.org/abs/2401.12345v1")).toBe(expected);
    expect(canonicalizeUrl("https://arxiv.org/abs/2401.12345v2")).toBe(expected);
    expect(canonicalizeUrl("https://arxiv.org/pdf/2401.12345v3")).toBe(expected);
  });

  it("忽略大小写剔除 utm_* 与跟踪参数，保证去重指纹一致", () => {
    const lower = canonicalizeUrl("https://example.com/post?utm_source=hn&id=1");
    const upper = canonicalizeUrl("https://example.com/post?UTM_SOURCE=hn&Utm_Medium=web&SI=abc&id=1");
    expect(lower).toBe("https://example.com/post?id=1");
    expect(upper).toBe(lower);
    expect(dedupeKeyFor(upper)).toBe(dedupeKeyFor(lower));
  });

  it("无 ?v= 的 YouTube 路径仍走标准规范化，剥离凭据、锚点、跟踪参数并升级 HTTPS", () => {
    expect(canonicalizeUrl("http://user:secret@youtube.com/shorts/abc123?si=trackme&UTM_SOURCE=x#frag")).toBe(
      "https://youtube.com/shorts/abc123",
    );
    expect(canonicalizeUrl("http://user:secret@m.youtube.com/shorts/abc123?si=trackme#frag")).toBe(
      "https://m.youtube.com/shorts/abc123",
    );
    expect(canonicalizeUrl("http://user:secret@youtu.be/?si=trackme#frag")).toBe("https://youtu.be/");
    expect(canonicalizeUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&si=trackme")).toBe(
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    );
  });
});

describe("titleKeyFor", () => {
  it("太短的标题没有指纹，避免不同内容因为标题短而被误判重复", () => {
    expect(titleKeyFor("v0.12.3")).toBeNull();
  });
});

describe("truncate", () => {
  it("截断时不会切裂 UTF-16 代理对", () => {
    const loneSurrogateRe = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    const cutBeforeEmoji = truncate("abc🚀def", 4);
    expect(cutBeforeEmoji).toBe("abc…");
    expect(loneSurrogateRe.test(cutBeforeEmoji)).toBe(false);

    const cutAfterEmoji = truncate("abc🚀def", 5);
    expect(cutAfterEmoji).toBe("abc🚀…");
    expect(loneSurrogateRe.test(cutAfterEmoji)).toBe(false);

    const cutAtStartEmoji = truncate("🚀def", 1);
    expect(cutAtStartEmoji).toBe("…");
    expect(loneSurrogateRe.test(cutAtStartEmoji)).toBe(false);
  });
});

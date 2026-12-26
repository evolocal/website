import { afterEach, describe, expect, it, vi } from "vitest";

import { discoverFeedUrl, fetchFeed, parseDate, parseFeed } from "@/modules/ingest/adapters/feed";
import { rssAdapter } from "@/modules/ingest/adapters/rss";
import { fetchText } from "@/modules/ingest/http";
import { decodeXmlEntities, parseXml } from "@/modules/ingest/xml";

describe("ingest/xml", () => {
  it("parses BOM, XML declarations, PIs, DOCTYPE with internal subset, comments, CDATA, namespaces, and attributes", () => {
    const xml =
      '\uFEFF<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<?xml-stylesheet type="text/xsl" href="style.xsl"?>\n' +
      '<!DOCTYPE root [\n  <!ENTITY test "ignored">\n  <!-- nested comment -->\n]>\n' +
      '<!-- top comment -->\n' +
      '<ns:root xmlns:ns="https://example.com/ns" xmlns:dc="http://purl.org/dc/elements/1.1/" ns:id=\'a &amp; b\'>' +
      '  <dc:creator>Ada &amp; Grace &#39;Lovelace&#x27;</dc:creator>' +
      '  <content:encoded><![CDATA[<p>Keep &amp; raw</p>]]></content:encoded>' +
      '  <atom:link rel="alternate" href="https://example.com/?a=1&amp;b=2" />' +
      "</ns:root>\n" +
      "<!-- trailing comment -->";

    const doc = parseXml(xml);
    expect(doc).not.toBeNull();
    expect(doc?.name).toBe("root");
    expect(doc?.attrs.id).toBe("a & b");
    expect(doc?.children.map((c) => c.name)).toEqual(["creator", "encoded", "link"]);
    expect(doc?.children[0]?.text).toBe("Ada & Grace 'Lovelace'");
    expect(doc?.children[1]?.text).toBe("<p>Keep &amp; raw</p>");
    expect(doc?.children[2]?.attrs).toEqual({
      rel: "alternate",
      href: "https://example.com/?a=1&b=2",
    });
  });

  it("decodes XML entities in a single pass and handles invalid code points safely", () => {
    expect(decodeXmlEntities("&amp;lt; &quot;hi&quot; &apos;ok&apos; &#65; &#x42;")).toBe('&lt; "hi" \'ok\' A B');
    expect(decodeXmlEntities("&#0; &#xD800; &#x110000;")).toBe("\uFFFD \uFFFD \uFFFD");
  });

  it("rejects malformed XML and HTML pages strictly", () => {
    const invalidInputs = [
      "",
      "plain text only",
      "<html><head><meta charset='utf-8'><link rel='stylesheet' href='/a.css'></head><body><br></body></html>",
      "<root><a async>text</a></root>",
      "<root><a href=unquoted>text</a></root>",
      "<root><dc:creator>Alice</creator></root>",
      "<root><child></root>",
      "<root/><extra/>",
      "<root/>trailing",
      "<root><!-- unclosed",
      "<root><![CDATA[unclosed</root>",
      "<?xml version='1.0'<root/>",
      "<!DOCTYPE root [<root/>",
      '<root a="bad<val"/>',
    ];

    for (const bad of invalidInputs) {
      expect(parseXml(bad), bad).toBeNull();
    }
  });
});

describe("ingest/adapters/feed", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses RSS 2.0 feeds with CDATA, content:encoded, dc:creator, and atom:link siblings", () => {
    const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title> Local AI &amp; News </title>
    <atom:link href="https://example.com/rss.xml" rel="self" type="application/rss+xml" />
    <item>
      <title>  Release v1.2 &amp; Benchmarks  </title>
      <atom:link href="https://example.com/comments" rel="replies" />
      <link>https://example.com/posts/v1-2</link>
      <guid isPermaLink="false">post-12</guid>
      <pubDate>Tue, 02 Jun 2026 10:30:00 GMT</pubDate>
      <dc:creator><![CDATA[Jane Doe]]></dc:creator>
      <description>Short summary</description>
      <content:encoded><![CDATA[<p>Full <strong>HTML</strong> body &mdash; fast!</p>]]></content:encoded>
    </item>
    <item>
      <title>Fallback Item</title>
      <link>https://example.com/posts/fallback</link>
      <author>fallback@example.com</author>
      <description>Fallback description</description>
    </item>
  </channel>
</rss>`;

    const feed = parseFeed(rss);
    expect(feed).not.toBeNull();
    expect(feed?.title).toBe("Local AI & News");
    expect(feed?.entries).toHaveLength(2);
    expect(feed?.entries[0]).toEqual({
      externalId: "post-12",
      title: "Release v1.2 & Benchmarks",
      url: "https://example.com/posts/v1-2",
      publishedAt: new Date("2026-06-02T10:30:00.000Z"),
      content: "<p>Full <strong>HTML</strong> body &mdash; fast!</p>",
      author: "Jane Doe",
    });
    expect(feed?.entries[1]).toEqual({
      externalId: "https://example.com/posts/fallback",
      title: "Fallback Item",
      url: "https://example.com/posts/fallback",
      publishedAt: null,
      content: "Fallback description",
      author: "fallback@example.com",
    });
  });

  it("parses Atom 1.0 feeds with rel selection, author names, published/updated fallback, and XHTML content", () => {
    const atom = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>arXiv Query: Local LLM</title>
  <entry>
    <id>http://arxiv.org/abs/2606.00001v1</id>
    <title>Fast 4-bit Quantization</title>
    <link rel="related" type="application/pdf" href="https://arxiv.org/pdf/2606.00001v1"/>
    <link rel="alternate" type="text/html" href="https://arxiv.org/abs/2606.00001v1"/>
    <published>2026-06-01T12:00:00Z</published>
    <updated>2026-06-02T12:00:00Z</updated>
    <author><name>Alice Smith</name><email>alice@example.com</email></author>
    <author><name>Bob Chen</name></author>
    <summary>Abstract text here.</summary>
  </entry>
  <entry>
    <id>urn:uuid:2</id>
    <title>Release Notes</title>
    <link href="https://github.com/org/repo/releases/tag/v2.0.0" />
    <updated>2026-06-03T00:00:00Z</updated>
    <content type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml"><p>First change</p><p>Second change</p></div></content>
  </entry>
</feed>`;

    const feed = parseFeed(atom);
    expect(feed).not.toBeNull();
    expect(feed?.title).toBe("arXiv Query: Local LLM");
    expect(feed?.entries).toHaveLength(2);
    expect(feed?.entries[0]).toEqual({
      externalId: "http://arxiv.org/abs/2606.00001v1",
      title: "Fast 4-bit Quantization",
      url: "https://arxiv.org/abs/2606.00001v1",
      publishedAt: new Date("2026-06-01T12:00:00.000Z"),
      content: "Abstract text here.",
      author: "Alice Smith",
    });
    expect(feed?.entries[1]?.url).toBe("https://github.com/org/repo/releases/tag/v2.0.0");
    expect(feed?.entries[1]?.publishedAt).toEqual(new Date("2026-06-03T00:00:00.000Z"));
    expect(feed?.entries[1]?.content).toContain("First change");
    expect(feed?.entries[1]?.content).toContain("Second change");
  });

  it("parses RDF / RSS 1.0 feeds", () => {
    const rdf = `<?xml version="1.0" encoding="UTF-8"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel rdf:about="https://example.com/">
    <title>RDF Feed</title>
  </channel>
  <item rdf:about="https://example.com/1">
    <title>RDF Entry</title>
    <link>https://example.com/1</link>
    <description>RDF summary</description>
    <dc:date>2026-06-01T08:00:00Z</dc:date>
    <dc:creator>RDF Author</dc:creator>
  </item>
</rdf:RDF>`;

    const feed = parseFeed(rdf);
    expect(feed).toEqual({
      title: "RDF Feed",
      entries: [
        {
          externalId: "https://example.com/1",
          title: "RDF Entry",
          url: "https://example.com/1",
          publishedAt: new Date("2026-06-01T08:00:00.000Z"),
          content: "RDF summary",
          author: "RDF Author",
        },
      ],
    });
  });

  it("returns null on HTML pages so fetchFeed falls back to discoverFeedUrl", async () => {
    const htmlPage = `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <link rel="alternate" type="application/atom+xml" href="/blog/atom.xml">
  </head>
  <body><h1>Blog</h1></body>
</html>`;
    const atomXml = `<feed xmlns="http://www.w3.org/2005/Atom"><title>Discovered Blog</title><entry><id>1</id><title>Hello</title><link href="https://blog.example/1"/></entry></feed>`;

    expect(parseFeed(htmlPage)).toBeNull();
    expect(discoverFeedUrl(htmlPage, "https://blog.example/")).toBe("https://blog.example/blog/atom.xml");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url === "https://blog.example/") return new Response(htmlPage, { status: 200 });
        if (url === "https://blog.example/blog/atom.xml") return new Response(atomXml, { status: 200 });
        return new Response("not found", { status: 404 });
      }),
    );

    const feed = await fetchFeed("https://blog.example/");
    expect(feed.title).toBe("Discovered Blog");
    expect(feed.entries).toHaveLength(1);
    expect(feed.entries[0]?.url).toBe("https://blog.example/1");
  });

  it("prefers unprefixed RSS fields and skips whitespace-only extension tags such as atom:link and media:description", () => {
    const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <media:title>Ignored Media Channel Title</media:title>
    <title>Primary Channel Title</title>
    <item>
      <media:title>Ignored Photo Title</media:title>
      <title>Actual Post Title</title>
      <atom:link href="https://example.com/self" rel="self">
      </atom:link>
      <link>https://example.com/posts/real-link</link>
      <media:description>Photo of the hardware</media:description>
      <description>Full article summary about local inference.</description>
    </item>
  </channel>
</rss>`;

    const feed = parseFeed(rss);
    expect(feed).not.toBeNull();
    expect(feed?.title).toBe("Primary Channel Title");
    expect(feed?.entries).toHaveLength(1);
    expect(feed?.entries[0]).toMatchObject({
      title: "Actual Post Title",
      url: "https://example.com/posts/real-link",
      content: "Full article summary about local inference.",
    });
  });

  it("parses valid dates and rejects invalid ones", () => {
    expect(parseDate("2026-06-01T00:00:00Z")).toEqual(new Date("2026-06-01T00:00:00.000Z"));
    expect(parseDate("not-a-date")).toBeNull();
    expect(parseDate("")).toBeNull();
    expect(parseDate(undefined)).toBeNull();
  });

  it("resolves relative Atom links against xml:base/feed URL, trims href, and matches case-insensitive & IANA alternate rel", async () => {
    const atom = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:base="https://blog.example.com/">
  <title>Local AI Blog</title>
  <entry>
    <id>post-1</id>
    <title>Relative Link</title>
    <link rel="alternate" href="/posts/llamacpp-quant"/>
    <published>2026-12-25T10:00:00Z</published>
    <summary>Deep dive into GGUF Q4_K_M</summary>
  </entry>
  <entry>
    <id>post-2</id>
    <title>Whitespace Href</title>
    <link rel="alternate" href="  https://blog.example.com/posts/ws  "/>
    <published>2026-12-25T10:00:00Z</published>
    <summary>Deep dive into GGUF Q4_K_M</summary>
  </entry>
  <entry>
    <id>post-3</id>
    <title>IANA Alternate Rel</title>
    <link rel="http://www.iana.org/assignments/relation/alternate" href="https://blog.example.com/posts/iana"/>
    <published>2026-12-25T10:00:00Z</published>
    <summary>Deep dive into GGUF Q4_K_M</summary>
  </entry>
  <entry>
    <id>post-4</id>
    <title>Uppercase Rel</title>
    <link rel="ALTERNATE" href="https://blog.example.com/posts/upper"/>
    <published>2026-12-25T10:00:00Z</published>
    <summary>Deep dive into GGUF Q4_K_M</summary>
  </entry>
</feed>`;

    const parsed = parseFeed(atom);
    expect(parsed?.entries.map((e) => e.url)).toEqual([
      "https://blog.example.com/posts/llamacpp-quant",
      "https://blog.example.com/posts/ws",
      "https://blog.example.com/posts/iana",
      "https://blog.example.com/posts/upper",
    ]);

    // Also resolves relative href against feed URL when xml:base is absent
    const atomWithoutXmlBase = atom.replace(' xml:base="https://blog.example.com/"', "");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(atomWithoutXmlBase, { status: 200 })));
    const adapted = await rssAdapter(
      {
        id: 1,
        name: "Test Atom",
        type: "rss",
        url: "https://blog.example.com/atom.xml",
        query: null,
        homeUrl: null,
        trust: "editorial",
        autoApprove: false,
        enabled: true,
        minScore: 0,
        note: null,
        lastFetchedAt: null,
        lastStatus: null,
        lastError: null,
        lastItemCount: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      { now: new Date("2026-12-26T00:00:00Z"), lookbackDays: 10 },
    );
    expect(adapted).toHaveLength(4);
    expect(adapted.map((e) => e.url)).toEqual([
      "https://blog.example.com/posts/llamacpp-quant",
      "https://blog.example.com/posts/ws",
      "https://blog.example.com/posts/iana",
      "https://blog.example.com/posts/upper",
    ]);
  });

  it("does not allow <media:content> to shadow Atom <summary> or <content>", () => {
    const atomWithMedia = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">
  <title>Tech Video Feed</title>
  <entry>
    <id>yt:video:123</id>
    <title>Running Qwen 32B Locally on M4 Max</title>
    <link rel="alternate" href="https://example.com/video/123"/>
    <published>2026-12-25T10:00:00Z</published>
    <media:content url="https://example.com/thumb.jpg" medium="image">
      <media:credit>Photo Corp</media:credit>
    </media:content>
    <summary>Full benchmark of llama.cpp Q4_K_M quantization on Apple Silicon.</summary>
  </entry>
</feed>`;

    const parsed = parseFeed(atomWithMedia);
    expect(parsed?.entries[0]?.content.trim()).toBe(
      "Full benchmark of llama.cpp Q4_K_M quantization on Apple Silicon.",
    );
  });

  it("discoverFeedUrl ignores comments/scripts, decodes entities, skips invalid links, and accepts media type parameters", () => {
    expect(
      discoverFeedUrl(
        `<html><head><link rel="alternate" type="application/rss+xml" href="/rss?cat=local&amp;fmt=xml"></head></html>`,
        "https://example.com/",
      ),
    ).toBe("https://example.com/rss?cat=local&fmt=xml");

    expect(
      discoverFeedUrl(
        `<html><head>
          <link rel="alternate" type="application/rss+xml" href="http://[::invalid">
          <link rel="alternate" type="application/atom+xml" href="/valid-atom.xml">
        </head></html>`,
        "https://example.com/",
      ),
    ).toBe("https://example.com/valid-atom.xml");

    expect(
      discoverFeedUrl(
        `<html><head>
          <!-- <link rel="alternate" type="application/rss+xml" href="/dead.xml"> -->
          <script>const x = '<link rel="alternate" type="application/rss+xml" href="/script-dead.xml">';</script>
          <link rel="alternate" type="application/rss+xml" href="/live.xml">
        </head></html>`,
        "https://example.com/",
      ),
    ).toBe("https://example.com/live.xml");

    expect(
      discoverFeedUrl(
        `<html><head><link rel="alternate" type="application/rss+xml; charset=utf-8" href="/feed.xml"></head></html>`,
        "https://example.com/",
      ),
    ).toBe("https://example.com/feed.xml");
  });

  it("fetchText and fetchFeed decode ISO-8859-1 and XML-declared GBK feeds without replacement chars", async () => {
    const latin1Body = Buffer.from(
      '<?xml version="1.0" encoding="ISO-8859-1"?>' +
        '<rss version="2.0"><channel><title>Caf\xe9 AI</title>' +
        "<item><title>\xdcber Local LLM \xe9valuation</title><link>https://example.com/1</link>" +
        "<description>R\xe9sum\xe9 of \xdcber llama.cpp</description></item></channel></rss>",
      "latin1",
    );

    // "本地推理" in GBK: B1 BE B5 D8 CD C6 C0 ED
    const gbkXml = Buffer.concat([
      Buffer.from('<?xml version="1.0" encoding="GBK"?><rss version="2.0"><channel><title>', "ascii"),
      Buffer.from([0xb1, 0xbe, 0xb5, 0xd8, 0xcd, 0xc6, 0xc0, 0xed]),
      Buffer.from("</title><item><title>", "ascii"),
      Buffer.from([0xb1, 0xbe, 0xb5, 0xd8, 0xcd, 0xc6, 0xc0, 0xed]),
      Buffer.from("</title><link>https://example.com/gbk</link><description>OK</description></item></channel></rss>", "ascii"),
    ]);

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes("latin1")) {
          return new Response(latin1Body, {
            status: 200,
            headers: { "content-type": "application/rss+xml; charset=iso-8859-1" },
          });
        }
        if (url.includes("gbk")) {
          return new Response(gbkXml, {
            status: 200,
            headers: { "content-type": "application/rss+xml" },
          });
        }
        return new Response("ok", {
          status: 200,
          headers: { "content-type": "text/plain; charset=invalid-charset-xyz" },
        });
      }),
    );

    const latin1Feed = await fetchFeed("https://example.com/latin1.xml");
    expect(latin1Feed.title).toBe("Café AI");
    expect(latin1Feed.entries[0]?.title).toBe("Über Local LLM évaluation");
    expect(latin1Feed.entries[0]?.content).toBe("Résumé of Über llama.cpp");

    const gbkFeed = await fetchFeed("https://example.com/gbk.xml");
    expect(gbkFeed.title).toBe("本地推理");
    expect(gbkFeed.entries[0]?.title).toBe("本地推理");

    expect(await fetchText("https://example.com/fallback.txt")).toBe("ok");
  });
});

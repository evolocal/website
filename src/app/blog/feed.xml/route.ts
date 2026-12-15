import { connection } from "next/server";

import { SITE_URL } from "@/lib/site";
import { listBlogPosts } from "@/modules/blog/posts";
import { renderBlogRssXml } from "@/modules/blog/rss";

export async function GET() {
  await connection();
  const posts = await listBlogPosts("en");
  const xml = renderBlogRssXml(posts, SITE_URL, "en");

  return new Response(xml, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}

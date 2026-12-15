import { connection } from "next/server";

import { SITE_URL } from "@/lib/site";
import { getRssItems } from "@/modules/content/queries";
import { RSS_LIMIT, renderRssXml } from "@/modules/content/rss";

export async function GET() {
  // Cache Components 下先调用 connection()，避免 next build 预渲染时访问数据库。
  await connection();
  const items = await getRssItems(RSS_LIMIT);
  const xml = renderRssXml(items, SITE_URL, "en");

  return new Response(xml, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}

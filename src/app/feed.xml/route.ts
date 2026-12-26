import { connection } from "next/server";

import { SITE_URL } from "@/lib/site";
import { getRssItems } from "@/modules/content/queries";
import { RSS_LIMIT, renderRssXml } from "@/modules/content/rss";

export async function GET() {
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

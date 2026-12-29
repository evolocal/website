import type { MetadataRoute } from "next";
import { connection } from "next/server";

import { localizePath } from "@/lib/i18n/routing";
import { SITE_URL } from "@/lib/site";
import { listBlogSlugs } from "@/modules/blog/posts";
import { listToolSlugs } from "@/modules/content/queries";

function bilingualEntry(
  pathname: string,
  options: {
    lastModified?: Date;
    changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
    priority: number;
  },
): MetadataRoute.Sitemap {
  const enUrl = `${SITE_URL}${localizePath(pathname, "en")}`;
  const zhUrl = `${SITE_URL}${localizePath(pathname, "zh")}`;
  const alternates = {
    languages: {
      en: enUrl,
      "zh-CN": zhUrl,
    },
  };
  return [
    { url: enUrl, ...options, alternates },
    { url: zhUrl, ...options, alternates },
  ];
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const [tools, posts] = await Promise.all([listToolSlugs(), listBlogSlugs()]);

  return [
    ...bilingualEntry("/", { changeFrequency: "daily", priority: 1 }),
    ...bilingualEntry("/directory", { changeFrequency: "daily", priority: 0.9 }),
    ...bilingualEntry("/benchmarks", { changeFrequency: "daily", priority: 0.9 }),
    ...bilingualEntry("/benchmarks/core", { changeFrequency: "daily", priority: 0.9 }),
    ...bilingualEntry("/benchmarks/vision", { changeFrequency: "daily", priority: 0.8 }),
    ...bilingualEntry("/benchmarks/os-ops", { changeFrequency: "daily", priority: 0.8 }),
    ...bilingualEntry("/benchmarks/agent", { changeFrequency: "daily", priority: 0.8 }),
    ...bilingualEntry("/benchmarks/pelican", { changeFrequency: "weekly", priority: 0.7 }),
    ...bilingualEntry("/benchmarks/hardware", { changeFrequency: "daily", priority: 0.8 }),
    ...bilingualEntry("/benchmarks/submissions", { changeFrequency: "daily", priority: 0.7 }),
    ...bilingualEntry("/blog", { changeFrequency: "weekly", priority: 0.9 }),
    ...bilingualEntry("/feed", { changeFrequency: "daily", priority: 0.8 }),
    ...bilingualEntry("/about", { changeFrequency: "monthly", priority: 0.4 }),
    ...tools.flatMap((tool) =>
      bilingualEntry(`/tools/${tool.slug}`, {
        lastModified: tool.updatedAt,
        changeFrequency: "weekly",
        priority: 0.8,
      }),
    ),
    ...posts.flatMap((post) =>
      bilingualEntry(`/blog/${post.slug}`, {
        lastModified: post.updatedAt,
        changeFrequency: "weekly",
        priority: 0.8,
      }),
    ),
  ];
}

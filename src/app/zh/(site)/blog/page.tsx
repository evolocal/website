import type { Metadata } from "next";

import { BlogIndexPageView, buildBlogListMetadata } from "@/views/blog-list-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildBlogListMetadata("zh");
}

export default function ZhBlogIndexPage() {
  return <BlogIndexPageView locale="zh" />;
}

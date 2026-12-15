import type { Metadata } from "next";

import { BlogIndexPageView, buildBlogListMetadata } from "@/views/blog-list-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildBlogListMetadata("en");
}

export default function BlogIndexPage() {
  return <BlogIndexPageView locale="en" />;
}

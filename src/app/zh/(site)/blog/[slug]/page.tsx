import type { Metadata } from "next";

import { listBlogSlugs } from "@/modules/blog/posts";
import { BlogPostPageView, buildBlogDetailMetadata } from "@/views/blog-detail-page";

type Props = { params: Promise<{ slug: string }> };

export async function generateStaticParams() {
  const posts = await listBlogSlugs("zh");
  return posts.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return buildBlogDetailMetadata(params, "zh");
}

export default function ZhBlogPostPage({ params }: Props) {
  return <BlogPostPageView params={params} locale="zh" />;
}

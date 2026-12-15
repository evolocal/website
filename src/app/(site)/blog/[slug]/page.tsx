import type { Metadata } from "next";

import { listBlogSlugs } from "@/modules/blog/posts";
import { BlogPostPageView, buildBlogDetailMetadata } from "@/views/blog-detail-page";

type Props = PageProps<"/blog/[slug]">;

export async function generateStaticParams() {
  const posts = await listBlogSlugs("en");
  return posts.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return buildBlogDetailMetadata(params, "en");
}

export default function BlogPostPage({ params }: Props) {
  return <BlogPostPageView params={params} locale="en" />;
}

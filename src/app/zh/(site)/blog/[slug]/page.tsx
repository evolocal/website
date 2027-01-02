import { listBlogSlugs } from "@/modules/blog/posts";
import { BlogPostPageView, buildBlogDetailMetadata } from "@/views/blog-detail-page";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export async function generateStaticParams() {
  const posts = await listBlogSlugs("zh");
  return posts.map(({ slug }) => ({ slug }));
}

export const generateMetadata = ({ params }: Props) => buildBlogDetailMetadata(params, "zh");

export default function BlogPostPage({ params }: Props) {
  return <BlogPostPageView params={params} locale="zh" />;
}

import type { Metadata } from "next";

import { buildToolDetailMetadata, ToolDetailPageView } from "@/views/tool-detail-page";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return buildToolDetailMetadata(params, "zh");
}

export default function ZhToolPage({ params }: Props) {
  return <ToolDetailPageView params={params} locale="zh" />;
}

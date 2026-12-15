import type { Metadata } from "next";

import { buildDirectoryMetadata, DirectoryPageView } from "@/views/directory-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildDirectoryMetadata("zh");
}

export default function ZhDirectoryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <DirectoryPageView searchParams={searchParams} locale="zh" />;
}

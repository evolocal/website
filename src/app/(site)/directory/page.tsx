import type { Metadata } from "next";

import { buildDirectoryMetadata, DirectoryPageView } from "@/views/directory-page";

export async function generateMetadata(): Promise<Metadata> {
  return buildDirectoryMetadata("en");
}

export default function DirectoryPage({ searchParams }: PageProps<"/directory">) {
  return <DirectoryPageView searchParams={searchParams} locale="en" />;
}

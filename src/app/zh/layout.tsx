import type { ReactNode } from "react";

import { buildRootMetadata, RootDocument } from "../root-document";

export const metadata = buildRootMetadata("zh");

export default function ZhRootLayout({ children }: { children: ReactNode }) {
  return <RootDocument locale="zh">{children}</RootDocument>;
}

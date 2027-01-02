import type { ReactNode } from "react";

import { buildRootMetadata, RootDocument } from "../root-document";

export const metadata = buildRootMetadata("en");

export default function EnRootLayout({ children }: { children: ReactNode }) {
  return <RootDocument locale="en">{children}</RootDocument>;
}

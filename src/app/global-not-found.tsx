import { RootNotFoundView } from "@/views/site-shell";

import { buildRootMetadata, RootDocument } from "./root-document";

export const metadata = buildRootMetadata("en");

export default function GlobalNotFound() {
  return (
    <RootDocument locale="en">
      <RootNotFoundView locale="en" />
    </RootDocument>
  );
}

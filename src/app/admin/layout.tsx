import type { ReactNode } from "react";

import { LocaleProvider } from "@/lib/i18n/context";

export default function AdminRootLayout({ children }: { children: ReactNode }) {
  return <LocaleProvider locale="zh">{children}</LocaleProvider>;
}

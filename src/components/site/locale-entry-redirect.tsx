"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

import { readLocalePreference, resolveRememberedLocaleRedirect } from "@/lib/i18n/preference";
import { asRoute } from "@/lib/routes";

// 首屏由根布局里的内联脚本处理；这里覆盖站内客户端导航回到 "/" 的情况。
export function LocaleEntryRedirect() {
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    const target = resolveRememberedLocaleRedirect(
      pathname || "/",
      window.location.search,
      window.location.hash,
      readLocalePreference(),
    );
    if (target) router.replace(asRoute(target));
  }, [pathname, router]);

  return null;
}

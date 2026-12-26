"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";

import { readLocalePreference, resolveRememberedLocaleRedirect } from "@/lib/i18n/preference";
import { asRoute } from "@/lib/routes";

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

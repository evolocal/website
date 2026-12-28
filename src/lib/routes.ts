import type { Route } from "next";

function isRoute(href: string): href is Route {
  return (
    (href.startsWith("/") && !href.startsWith("//")) ||
    href.startsWith("#") ||
    href.startsWith("?")
  );
}

export function asRoute(href: string): Route {
  if (isRoute(href)) {
    return href;
  }
  return "/";
}

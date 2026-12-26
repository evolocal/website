import type { NextConfig } from "next";

import { SECURITY_HEADERS } from "./src/lib/security-headers";
import { DISCOVERY_LINK_HEADER } from "./src/modules/agent-ready/constants";

const isStaticExport = process.env.STATIC_EXPORT === "1";
const hasEmptyDynamicRoutes = process.env.STATIC_EMPTY_DYNAMIC_ROUTES === "1";

const nextConfig: NextConfig = {
  ...(isStaticExport
    ? {
        output: "export",
        images: { unoptimized: true },
        experimental: {
          cpus: 3,
          staticGenerationMaxConcurrency: 2,
        },
      }
    : {
        cacheComponents: true,
        partialPrefetching: true,
        output: "standalone",
      }),

  typedRoutes: !(isStaticExport && hasEmptyDynamicRoutes),

  poweredByHeader: false,

  serverExternalPackages: ["pg"],

  turbopack: {
    ...(isStaticExport ? { root: process.cwd() } : {}),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },

  ...(isStaticExport
    ? {}
    : {
        async headers() {
          return [
            {
              source: "/:path*",
              headers: [...SECURITY_HEADERS],
            },
            {
              source: "/",
              headers: [
                { key: "Link", value: DISCOVERY_LINK_HEADER },
                { key: "Vary", value: "Accept" },
              ],
            },
            {
              source: "/zh",
              headers: [
                { key: "Link", value: DISCOVERY_LINK_HEADER },
                { key: "Vary", value: "Accept" },
              ],
            },
          ];
        },
      }),
};

export default nextConfig;

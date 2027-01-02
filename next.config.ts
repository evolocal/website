import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

const hasEmptyDynamicRoutes = process.env.STATIC_EMPTY_DYNAMIC_ROUTES === "1";

export default function nextConfig(phase: string): NextConfig {
  const isDev = phase === PHASE_DEVELOPMENT_SERVER;

  return {
    ...(isDev
      ? {}
      : {
          output: "export",
          images: { unoptimized: true },
          experimental: {
            cpus: 3,
            staticGenerationMaxConcurrency: 2,
          },
        }),

    typedRoutes: !hasEmptyDynamicRoutes,

    poweredByHeader: false,

    serverExternalPackages: ["pg"],

    turbopack: {
      root: process.env.TURBOPACK_ROOT?.trim() || process.cwd(),
      rules: {
        "*.css": {
          loaders: ["@tailwindcss/turbopack"],
          as: "*.css",
        },
      },
    },
  };
}

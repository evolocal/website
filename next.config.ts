import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

export default function nextConfig(phase: string): NextConfig {
  const isDev = phase === PHASE_DEVELOPMENT_SERVER;

  return {
    ...(isDev
      ? {}
      : {
          output: "export",
          images: { unoptimized: true },
        }),

    experimental: {
      globalNotFound: true,
      ...(isDev
        ? {}
        : {
            cpus: 3,
            staticGenerationMaxConcurrency: 2,
          }),
    },

    typedRoutes: true,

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

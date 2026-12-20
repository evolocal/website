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
        // 控制静态导出 worker 数量，配合 DB_POOL_MAX=1 将构建期总连接数压在 Supabase Session Pooler 限额之内。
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

  // 静态导出移除空动态详情路由时关闭 typedRoutes，避免模板链接阻断发布。
  typedRoutes: !(isStaticExport && hasEmptyDynamicRoutes),

  poweredByHeader: false,

  // pg 按需加载可选原生依赖，交由 Node 外部解析。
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

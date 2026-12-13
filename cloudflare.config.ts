import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "local-ai",
    compatibilityDate: "2026-12-03",
    // 生产禁用 workers.dev 避免重复收录，单独开启 previewUrls 供 PR 预览
    workersDev: false,
    previewUrls: true,
    domains: ["local-ai.club", "local-ai.guoxudong.io"],
    assets: {
      htmlHandling: "drop-trailing-slash",
      notFoundHandling: "404-page",
    },
  },
});

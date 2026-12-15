import "./load-env";

import { appendFile } from "node:fs/promises";

import { closeDatabase, getDatabase } from "../src/db";
import { computePublicContentHash } from "../src/modules/static/public-hash";

const SHA256_HEX = /^[0-9a-f]{64}$/i;

function argValue(flag: string): string | null {
  const index = process.argv.indexOf(flag);
  if (index === -1) return null;
  return process.argv[index + 1] ?? null;
}

async function fetchRemoteHash(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, {
      headers: { accept: "application/json", "cache-control": "no-cache" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { contentHash?: unknown };
    return typeof data.contentHash === "string" && SHA256_HEX.test(data.contentHash)
      ? data.contentHash.toLowerCase()
      : null;
  } catch {
    return null;
  }
}

async function main() {
  const compareUrl = argValue("--compare-url");
  const jsonMode = process.argv.includes("--json");
  const writeGithubOutput = process.argv.includes("--github-output");

  const fingerprint = await computePublicContentHash(getDatabase());
  const remoteHash = compareUrl ? await fetchRemoteHash(compareUrl) : null;
  const changed = compareUrl ? remoteHash !== fingerprint.hash : true;

  if (writeGithubOutput && process.env.GITHUB_OUTPUT) {
    const lines = [
      `hash=${fingerprint.hash}`,
      `changed=${changed ? "true" : "false"}`,
      `official_catalog_sha256=${fingerprint.officialCatalogSha256 ?? ""}`,
      `tools=${fingerprint.counts.tools}`,
      `topics=${fingerprint.counts.topics}`,
      `posts=${fingerprint.counts.posts}`,
      `feed_items=${fingerprint.counts.feedItems}`,
    ];
    await appendFile(process.env.GITHUB_OUTPUT, `${lines.join("\n")}\n`, "utf8");
  }

  if (jsonMode) {
    console.log(
      JSON.stringify({
        hash: fingerprint.hash,
        officialCatalogSha256: fingerprint.officialCatalogSha256,
        remoteHash,
        changed,
        counts: fingerprint.counts,
      }),
    );
    return;
  }

  console.log(`公开内容指纹：${fingerprint.hash}`);
  console.log(`官方目录指纹：${fingerprint.officialCatalogSha256 ?? "未获取到"}`);
  console.log(
    `公开条目：${fingerprint.counts.tools} 个工具、${fingerprint.counts.topics} 个专题分类、${fingerprint.counts.posts} 篇博客、${fingerprint.counts.feedItems} 条动态`,
  );
  if (compareUrl) {
    console.log(`线上指纹：${remoteHash ?? "未获取到（视为首次发布）"}`);
    console.log(changed ? "状态：公开内容有变化，需要重新构建并发布。" : "状态：公开内容无变化，可跳过构建。");
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => closeDatabase());

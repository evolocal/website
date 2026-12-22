import { cp, mkdir, rm, stat } from "node:fs/promises";
import path from "node:path";

async function isDirectory(target: string): Promise<boolean> {
  try {
    return (await stat(target)).isDirectory();
  } catch {
    return false;
  }
}

export function resolveStaticNextCacheDir(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const raw = env.STATIC_NEXT_CACHE_DIR?.trim();
  return raw ? path.resolve(raw) : null;
}

export async function restoreStaticNextCache(stageDir: string, cacheDir: string): Promise<boolean> {
  if (!(await isDirectory(cacheDir))) return false;
  const stageNextDir = path.join(stageDir, ".next");
  const stageCacheDir = path.join(stageNextDir, "cache");
  await mkdir(stageNextDir, { recursive: true });
  await rm(stageCacheDir, { recursive: true, force: true });
  await cp(cacheDir, stageCacheDir, { recursive: true });
  return true;
}

export async function persistStaticNextCache(stageDir: string, cacheDir: string): Promise<boolean> {
  const stageCacheDir = path.join(stageDir, ".next", "cache");
  if (!(await isDirectory(stageCacheDir))) return false;
  await mkdir(path.dirname(cacheDir), { recursive: true });
  await rm(cacheDir, { recursive: true, force: true });
  await cp(stageCacheDir, cacheDir, { recursive: true });
  return true;
}

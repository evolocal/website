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

export async function restoreStaticNextCache(projectDir: string, cacheDir: string): Promise<boolean> {
  if (!(await isDirectory(cacheDir))) return false;
  const nextDir = path.join(projectDir, ".next");
  const nextCacheDir = path.join(nextDir, "cache");
  if (path.resolve(cacheDir) === path.resolve(nextCacheDir)) return true;
  await mkdir(nextDir, { recursive: true });
  await rm(nextCacheDir, { recursive: true, force: true });
  await cp(cacheDir, nextCacheDir, { recursive: true });
  return true;
}

export async function persistStaticNextCache(projectDir: string, cacheDir: string): Promise<boolean> {
  const nextCacheDir = path.join(projectDir, ".next", "cache");
  if (!(await isDirectory(nextCacheDir))) return false;
  if (path.resolve(cacheDir) === path.resolve(nextCacheDir)) return true;
  await mkdir(path.dirname(cacheDir), { recursive: true });
  await rm(cacheDir, { recursive: true, force: true });
  await cp(nextCacheDir, cacheDir, { recursive: true });
  return true;
}

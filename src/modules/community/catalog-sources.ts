export type ModelHostPlatform = "huggingface" | "modelscope";

export interface ModelHostLink {
  platform: ModelHostPlatform;
  repo: string;
  url: string;
  revision?: string;
  path?: string;
}

export interface ArtifactAuthorDisplay {
  primary: string;
  secondary: string;
}

interface ArtifactSearchModelMeta {
  title?: string;
  quantization?: string;
  model_publisher?: string;
}

interface ArtifactSearchPublisherMeta {
  artifact_publisher?: string;
  base_model?: string;
  sources?: readonly ModelHostLink[];
}

export type ArtifactSearchMeta = ArtifactSearchModelMeta & ArtifactSearchPublisherMeta;

const REPO_SEGMENT_RE = /^[A-Za-z0-9._-]+$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}

function parseRepoSlug(value: unknown): [string, string] | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  const parts = trimmed.split("/");
  if (parts.length !== 2) return null;
  const [owner, name] = parts;
  if (
    !owner ||
    !name ||
    owner === "." ||
    owner === ".." ||
    name === "." ||
    name === ".." ||
    !REPO_SEGMENT_RE.test(owner) ||
    !REPO_SEGMENT_RE.test(name)
  ) {
    return null;
  }
  return [owner, name];
}

export function buildModelHomepageUrl(platform: ModelHostPlatform, repo: string): string | null {
  const parsed = parseRepoSlug(repo);
  if (!parsed) return null;
  const encoded = `${encodeURIComponent(parsed[0])}/${encodeURIComponent(parsed[1])}`;
  switch (platform) {
    case "huggingface":
      return `https://huggingface.co/${encoded}`;
    case "modelscope":
      return `https://modelscope.cn/models/${encoded}`;
    default: {
      const exhaustive: never = platform;
      return exhaustive;
    }
  }
}

function parseOptionalRevision(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseOptionalSourcePath(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().replace(/^\/+|\/+$/g, "");
  if (!trimmed || /[\u0000-\u0020\u007f\\:]/.test(trimmed)) return undefined;
  const segments = trimmed.split("/");
  if (segments.some((seg) => !seg || seg === "." || seg === "..")) return undefined;
  return trimmed;
}

export function extractModelSources(rawSources: unknown): ModelHostLink[] {
  const sourcesObj = asRecord(rawSources);
  if (!sourcesObj) return [];

  const hfObj = asRecord(sourcesObj.hf);
  const msObj = asRecord(sourcesObj.modelscope);
  const polyObj = asRecord(sourcesObj.polystrata);
  const polyGguf = asRecord(polyObj?.gguf_sources);

  const hfRepo = parseRepoSlug(hfObj?.repo) ?? parseRepoSlug(polyGguf?.huggingface_repo);
  const msRepo = parseRepoSlug(msObj?.repo) ?? parseRepoSlug(polyGguf?.modelscope_repo);
  const hfRev =
    parseOptionalRevision(hfObj?.revision) ?? parseOptionalRevision(polyGguf?.huggingface_revision);
  const msRev =
    parseOptionalRevision(msObj?.revision) ?? parseOptionalRevision(polyGguf?.modelscope_revision);
  const hfPath =
    parseOptionalSourcePath(hfObj?.path) ?? parseOptionalSourcePath(polyGguf?.filename);
  const msPath =
    parseOptionalSourcePath(msObj?.path) ?? parseOptionalSourcePath(polyGguf?.filename);

  const links: ModelHostLink[] = [];
  if (hfRepo) {
    const repo = `${hfRepo[0]}/${hfRepo[1]}`;
    const url = buildModelHomepageUrl("huggingface", repo);
    if (url) {
      links.push({
        platform: "huggingface",
        repo,
        url,
        ...(hfRev ? { revision: hfRev } : {}),
        ...(hfPath ? { path: hfPath } : {}),
      });
    }
  }
  if (msRepo) {
    const repo = `${msRepo[0]}/${msRepo[1]}`;
    const url = buildModelHomepageUrl("modelscope", repo);
    if (url) {
      links.push({
        platform: "modelscope",
        repo,
        url,
        ...(msRev ? { revision: msRev } : {}),
        ...(msPath ? { path: msPath } : {}),
      });
    }
  }
  return links;
}

export function resolveArtifactAuthors(
  modelPublisher?: string,
  artifactPublisher?: string,
  sources: readonly ModelHostLink[] = [],
): ArtifactAuthorDisplay {
  const mp = (modelPublisher ?? "").trim();
  const fallbackOwner = sources[0]?.repo.split("/")[0] ?? "";
  const ap = (artifactPublisher ?? "").trim() || fallbackOwner;

  if (mp && mp.toLowerCase() === "community") {
    return ap ? { primary: ap, secondary: "" } : { primary: mp, secondary: "" };
  }
  if (mp && ap) {
    if (mp.toLowerCase() === ap.toLowerCase()) {
      return { primary: mp, secondary: "" };
    }
    return { primary: mp, secondary: ap };
  }
  if (mp) return { primary: mp, secondary: "" };
  if (ap) return { primary: ap, secondary: "" };
  return { primary: "", secondary: "" };
}

export function hasModelPlatform(
  sources: readonly ModelHostLink[] | undefined,
  platform: ModelHostPlatform,
): boolean {
  return Boolean(sources?.some((src) => src.platform === platform));
}

export function matchesModelHostSource(queryLower: string, src: ModelHostLink): boolean {
  if (src.repo.toLowerCase().includes(queryLower)) return true;
  if (
    src.platform === "huggingface" &&
    (queryLower === "hf" ||
      (queryLower.length >= 2 &&
        ("huggingface".startsWith(queryLower) || "hugging face".startsWith(queryLower))))
  ) {
    return true;
  }
  if (
    src.platform === "modelscope" &&
    (queryLower === "ms" ||
      (queryLower.length >= 4 && "modelscope".startsWith(queryLower)) ||
      (queryLower.length >= 2 && "魔搭社区".includes(queryLower)))
  ) {
    return true;
  }
  return false;
}

export function matchesArtifactSearch(
  queryLower: string,
  artifactId: string,
  meta?: ArtifactSearchMeta,
): boolean {
  if (!queryLower) return true;
  if (artifactId.toLowerCase().includes(queryLower)) return true;
  if (meta?.title?.toLowerCase().includes(queryLower)) return true;
  if (meta?.quantization?.toLowerCase().includes(queryLower)) return true;
  if (meta?.model_publisher?.toLowerCase().includes(queryLower)) return true;
  if (meta?.artifact_publisher?.toLowerCase().includes(queryLower)) return true;
  if (meta?.base_model?.toLowerCase().includes(queryLower)) return true;
  for (const src of meta?.sources ?? []) {
    if (matchesModelHostSource(queryLower, src)) return true;
  }
  return false;
}

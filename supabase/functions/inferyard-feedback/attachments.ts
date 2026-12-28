export const FEEDBACK_ATTACHMENTS_BUCKET = "feedback-attachments" as const;
export const MAX_FEEDBACK_ATTACHMENTS = 3;
export const MAX_FEEDBACK_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_FEEDBACK_MULTIPART_BYTES = 16 * 1024 * 1024;
export const MAX_FEEDBACK_ATTACHMENT_FILENAME_LEN = 120;

export type FeedbackAttachmentContentType = "image/png" | "image/jpeg" | "image/webp";
export type FeedbackAttachmentExt = "png" | "jpg" | "webp";

export interface FeedbackAttachment {
  path: string;
  filename: string;
  content_type: FeedbackAttachmentContentType;
  size_bytes: number;
  width: number | null;
  height: number | null;
}

export interface DetectedImageInfo {
  content_type: FeedbackAttachmentContentType;
  ext: FeedbackAttachmentExt;
  width: number | null;
  height: number | null;
}

export interface ValidatedScreenshot {
  bytes: Uint8Array;
  filename: string;
  content_type: FeedbackAttachmentContentType;
  ext: FeedbackAttachmentExt;
  size_bytes: number;
  width: number | null;
  height: number | null;
}

export type ScreenshotValidationResult =
  | { ok: true; screenshots: ValidatedScreenshot[] }
  | { ok: false; status: 400 | 413; error: string; max_bytes?: number; max_count?: number };

export interface ScreenshotFileLike {
  name: string;
  size?: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

const FILENAME_CTRL_RE = /[\u0000-\u001F\u007F]/g;
const HAS_CTRL_RE = /[\u0000-\u001F\u007F]/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isAttachmentContentType(value: unknown): value is FeedbackAttachmentContentType {
  return value === "image/png" || value === "image/jpeg" || value === "image/webp";
}

function byteAt(bytes: Uint8Array, offset: number): number {
  const value = bytes[offset];
  if (value === undefined) {
    throw new RangeError(`Byte offset ${offset} out of bounds`);
  }
  return value;
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return (byteAt(bytes, offset) << 8) | byteAt(bytes, offset + 1);
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return byteAt(bytes, offset) | (byteAt(bytes, offset + 1) << 8);
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((byteAt(bytes, offset) << 24) |
      (byteAt(bytes, offset + 1) << 16) |
      (byteAt(bytes, offset + 2) << 8) |
      byteAt(bytes, offset + 3)) >>>
    0
  );
}

function detectPng(bytes: Uint8Array): DetectedImageInfo | null {
  if (
    bytes.length < 24 ||
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47 ||
    bytes[4] !== 0x0d ||
    bytes[5] !== 0x0a ||
    bytes[6] !== 0x1a ||
    bytes[7] !== 0x0a
  ) {
    return null;
  }
  const ihdrLen = readUint32BE(bytes, 8);
  if (
    ihdrLen !== 13 ||
    bytes[12] !== 0x49 ||
    bytes[13] !== 0x48 ||
    bytes[14] !== 0x44 ||
    bytes[15] !== 0x52
  ) {
    return null;
  }
  const width = readUint32BE(bytes, 16);
  const height = readUint32BE(bytes, 20);
  if (width === 0 || height === 0 || width > 0x7fffffff || height > 0x7fffffff) {
    return null;
  }
  return { content_type: "image/png", ext: "png", width, height };
}

function isJpegSofMarker(marker: number): boolean {
  return (
    marker === 0xc0 ||
    marker === 0xc1 ||
    marker === 0xc2 ||
    marker === 0xc3 ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  );
}

function detectJpeg(bytes: Uint8Array): DetectedImageInfo | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    return null;
  }

  let offset = 2;
  let sawValidMarker = false;

  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= bytes.length) return null;

    const marker = byteAt(bytes, offset);
    offset += 1;

    if (marker === 0x00 || marker === 0xd8) return null;
    if (marker === 0xd9 || marker === 0xda) {
      return sawValidMarker
        ? { content_type: "image/jpeg", ext: "jpg", width: null, height: null }
        : null;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      sawValidMarker = true;
      continue;
    }

    if (offset + 2 > bytes.length) return null;
    const segLen = readUint16BE(bytes, offset);
    if (segLen < 2 || offset + segLen > bytes.length) return null;
    sawValidMarker = true;

    if (isJpegSofMarker(marker)) {
      if (segLen < 7) return null;
      const height = readUint16BE(bytes, offset + 3);
      const width = readUint16BE(bytes, offset + 5);
      if (width === 0 || height === 0) return null;
      return { content_type: "image/jpeg", ext: "jpg", width, height };
    }

    offset += segLen;
  }

  return null;
}

function detectWebp(bytes: Uint8Array): DetectedImageInfo | null {
  if (
    bytes.length < 20 ||
    bytes[0] !== 0x52 ||
    bytes[1] !== 0x49 ||
    bytes[2] !== 0x46 ||
    bytes[3] !== 0x46 ||
    bytes[8] !== 0x57 ||
    bytes[9] !== 0x45 ||
    bytes[10] !== 0x42 ||
    bytes[11] !== 0x50
  ) {
    return null;
  }

  const c0 = bytes[12];
  const c1 = bytes[13];
  const c2 = bytes[14];
  const c3 = bytes[15];

  if (c0 === 0x56 && c1 === 0x50 && c2 === 0x38 && c3 === 0x20) {
    if (bytes.length < 30) return null;
    if ((byteAt(bytes, 20) & 0x01) !== 0) return null;
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    const width = readUint16LE(bytes, 26) & 0x3fff;
    const height = readUint16LE(bytes, 28) & 0x3fff;
    if (width === 0 || height === 0) return null;
    return { content_type: "image/webp", ext: "webp", width, height };
  }

  if (c0 === 0x56 && c1 === 0x50 && c2 === 0x38 && c3 === 0x4c) {
    if (bytes.length < 25 || bytes[20] !== 0x2f) return null;
    const bits =
      (byteAt(bytes, 21) |
        (byteAt(bytes, 22) << 8) |
        (byteAt(bytes, 23) << 16) |
        (byteAt(bytes, 24) << 24)) >>>
      0;
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >>> 14) & 0x3fff) + 1;
    return { content_type: "image/webp", ext: "webp", width, height };
  }

  if (c0 === 0x56 && c1 === 0x50 && c2 === 0x38 && c3 === 0x58) {
    if (bytes.length < 30) return null;
    const width = ((byteAt(bytes, 24) | (byteAt(bytes, 25) << 8) | (byteAt(bytes, 26) << 16)) >>> 0) + 1;
    const height = ((byteAt(bytes, 27) | (byteAt(bytes, 28) << 8) | (byteAt(bytes, 29) << 16)) >>> 0) + 1;
    if (width === 0 || height === 0) return null;
    return { content_type: "image/webp", ext: "webp", width, height };
  }

  return null;
}

export function detectImageFormatAndDimensions(bytes: Uint8Array): DetectedImageInfo | null {
  return detectPng(bytes) ?? detectJpeg(bytes) ?? detectWebp(bytes);
}

export function sanitizeAttachmentFilename(
  raw: string,
  ext: FeedbackAttachmentExt,
  index: number,
): string {
  const base = raw
    .replace(/^.*[\\/]/, "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(FILENAME_CTRL_RE, "")
    .replace(/[\\/]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "");

  const fallback = `screenshot-${index + 1}.${ext}`;
  if (!base || base === "." || base === "..") {
    return fallback;
  }

  if (Array.from(base).length <= MAX_FEEDBACK_ATTACHMENT_FILENAME_LEN) {
    return base;
  }

  const dotIdx = base.lastIndexOf(".");
  const suffix = dotIdx > 0 && dotIdx < base.length - 1 ? base.slice(dotIdx) : `.${ext}`;
  const suffixLen = Array.from(suffix).length;
  if (suffixLen >= MAX_FEEDBACK_ATTACHMENT_FILENAME_LEN) {
    return fallback;
  }
  const stemBudget = MAX_FEEDBACK_ATTACHMENT_FILENAME_LEN - suffixLen;
  const stem = Array.from(dotIdx > 0 ? base.slice(0, dotIdx) : base)
    .slice(0, stemBudget)
    .join("")
    .trim();
  return stem ? `${stem}${suffix}` : fallback;
}

export async function validateScreenshotFiles(
  files: readonly ScreenshotFileLike[],
): Promise<ScreenshotValidationResult> {
  if (files.length > MAX_FEEDBACK_ATTACHMENTS) {
    return {
      ok: false,
      status: 400,
      error: "too_many_screenshots",
      max_count: MAX_FEEDBACK_ATTACHMENTS,
    };
  }

  const screenshots: ValidatedScreenshot[] = [];
  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    if (!file) continue;
    if (typeof file.size === "number") {
      if (file.size === 0) {
        return { ok: false, status: 400, error: "empty_screenshot" };
      }
      if (file.size > MAX_FEEDBACK_ATTACHMENT_BYTES) {
        return {
          ok: false,
          status: 413,
          error: "screenshot_too_large",
          max_bytes: MAX_FEEDBACK_ATTACHMENT_BYTES,
        };
      }
    }

    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (bytes.byteLength === 0) {
      return { ok: false, status: 400, error: "empty_screenshot" };
    }
    if (bytes.byteLength > MAX_FEEDBACK_ATTACHMENT_BYTES) {
      return {
        ok: false,
        status: 413,
        error: "screenshot_too_large",
        max_bytes: MAX_FEEDBACK_ATTACHMENT_BYTES,
      };
    }

    const detected = detectImageFormatAndDimensions(bytes);
    if (!detected) {
      return { ok: false, status: 400, error: "invalid_screenshot_type" };
    }

    screenshots.push({
      bytes,
      filename: sanitizeAttachmentFilename(file.name, detected.ext, i),
      content_type: detected.content_type,
      ext: detected.ext,
      size_bytes: bytes.byteLength,
      width: detected.width,
      height: detected.height,
    });
  }

  return { ok: true, screenshots };
}

function parseNullableDimension(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
    return value;
  }
  return undefined;
}

export function parseStoredAttachments(raw: unknown): FeedbackAttachment[] {
  if (!Array.isArray(raw)) return [];
  const out: FeedbackAttachment[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const path = typeof item.path === "string" ? item.path.trim() : "";
    const filename = typeof item.filename === "string" ? item.filename.trim() : "";
    const contentType = item.content_type;
    const sizeBytes = typeof item.size_bytes === "number" ? item.size_bytes : NaN;
    const width = parseNullableDimension(item.width);
    const height = parseNullableDimension(item.height);
    if (
      !path ||
      !filename ||
      !isAttachmentContentType(contentType) ||
      !Number.isSafeInteger(sizeBytes) ||
      sizeBytes <= 0 ||
      width === undefined ||
      height === undefined
    ) {
      continue;
    }
    out.push({
      path,
      filename,
      content_type: contentType,
      size_bytes: sizeBytes,
      width,
      height,
    });
    if (out.length >= MAX_FEEDBACK_ATTACHMENTS) break;
  }
  return out;
}

export function extractOwnedAttachmentPaths(attachments: unknown, userId: string): string[] {
  if (
    !Array.isArray(attachments) ||
    !userId ||
    userId.includes("/") ||
    userId.includes("\\") ||
    userId.includes("..")
  ) {
    return [];
  }
  const prefix = `${userId}/`;
  const paths: string[] = [];
  const seen = new Set<string>();
  for (const item of attachments) {
    if (!isRecord(item)) continue;
    const rawPath = item.path;
    if (typeof rawPath !== "string") continue;
    const p = rawPath.trim();
    if (
      p.length <= prefix.length ||
      !p.startsWith(prefix) ||
      p.includes("..") ||
      p.includes("\\") ||
      HAS_CTRL_RE.test(p) ||
      seen.has(p)
    ) {
      continue;
    }
    seen.add(p);
    paths.push(p);
  }
  return paths;
}

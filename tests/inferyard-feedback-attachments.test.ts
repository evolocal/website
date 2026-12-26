import { describe, expect, it } from "vitest";

import {
  MAX_FEEDBACK_ATTACHMENTS,
  MAX_FEEDBACK_ATTACHMENT_BYTES,
  MAX_FEEDBACK_ATTACHMENT_FILENAME_LEN,
  detectImageFormatAndDimensions,
  extractOwnedAttachmentPaths,
  parseStoredAttachments,
  sanitizeAttachmentFilename,
  validateScreenshotFiles,
} from "../supabase/functions/inferyard-feedback/attachments";

function makePng(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(33);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(buf.buffer);
  view.setUint32(8, 13, false);
  buf.set([0x49, 0x48, 0x44, 0x52], 12);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return buf;
}

function makeJpeg(width: number, height: number, sofMarker = 0xc0): Uint8Array {
  const buf = new Uint8Array(2 + 6 + 13 + 2);
  let o = 0;
  buf[o++] = 0xff;
  buf[o++] = 0xd8;
  buf[o++] = 0xff;
  buf[o++] = 0xe0;
  buf[o++] = 0x00;
  buf[o++] = 0x04;
  buf[o++] = 0x00;
  buf[o++] = 0x00;
  buf[o++] = 0xff;
  buf[o++] = sofMarker;
  buf[o++] = 0x00;
  buf[o++] = 0x0b;
  buf[o++] = 0x08;
  buf[o++] = (height >> 8) & 0xff;
  buf[o++] = height & 0xff;
  buf[o++] = (width >> 8) & 0xff;
  buf[o++] = width & 0xff;
  buf[buf.length - 2] = 0xff;
  buf[buf.length - 1] = 0xd9;
  return buf;
}

function makeWebpVp8(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(30);
  buf.set([0x52, 0x49, 0x46, 0x46], 0);
  buf.set([0x57, 0x45, 0x42, 0x50], 8);
  buf.set([0x56, 0x50, 0x38, 0x20], 12);
  buf[20] = 0x00;
  buf.set([0x9d, 0x01, 0x2a], 23);
  buf[26] = width & 0xff;
  buf[27] = (width >> 8) & 0x3f;
  buf[28] = height & 0xff;
  buf[29] = (height >> 8) & 0x3f;
  return buf;
}

function makeWebpVp8l(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(25);
  buf.set([0x52, 0x49, 0x46, 0x46], 0);
  buf.set([0x57, 0x45, 0x42, 0x50], 8);
  buf.set([0x56, 0x50, 0x38, 0x4c], 12);
  buf[20] = 0x2f;
  const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
  buf[21] = bits & 0xff;
  buf[22] = (bits >>> 8) & 0xff;
  buf[23] = (bits >>> 16) & 0xff;
  buf[24] = (bits >>> 24) & 0xff;
  return buf;
}

function makeWebpVp8x(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(30);
  buf.set([0x52, 0x49, 0x46, 0x46], 0);
  buf.set([0x57, 0x45, 0x42, 0x50], 8);
  buf.set([0x56, 0x50, 0x38, 0x58], 12);
  const w = width - 1;
  const h = height - 1;
  buf[24] = w & 0xff;
  buf[25] = (w >> 8) & 0xff;
  buf[26] = (w >> 16) & 0xff;
  buf[27] = h & 0xff;
  buf[28] = (h >> 8) & 0xff;
  buf[29] = (h >> 16) & 0xff;
  return buf;
}

function fileFromBytes(
  bytes: Uint8Array,
  name: string,
  type = "application/octet-stream",
): File {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy.buffer], name, { type });
}

describe("feedback attachment magic-byte detection, dimensions & filename sanitization", () => {
  it("detects PNG, JPEG (SOF0/SOF1/SOF2), and WebP (VP8/VP8L/VP8X) with dimensions", () => {
    expect(detectImageFormatAndDimensions(makePng(1920, 1080))).toEqual({
      content_type: "image/png",
      ext: "png",
      width: 1920,
      height: 1080,
    });
    expect(detectImageFormatAndDimensions(makeJpeg(640, 480, 0xc0))).toEqual({
      content_type: "image/jpeg",
      ext: "jpg",
      width: 640,
      height: 480,
    });
    expect(detectImageFormatAndDimensions(makeJpeg(800, 600, 0xc1))).toEqual({
      content_type: "image/jpeg",
      ext: "jpg",
      width: 800,
      height: 600,
    });
    expect(detectImageFormatAndDimensions(makeJpeg(1024, 768, 0xc2))).toEqual({
      content_type: "image/jpeg",
      ext: "jpg",
      width: 1024,
      height: 768,
    });
    expect(detectImageFormatAndDimensions(makeWebpVp8(320, 240))).toEqual({
      content_type: "image/webp",
      ext: "webp",
      width: 320,
      height: 240,
    });
    expect(detectImageFormatAndDimensions(makeWebpVp8l(512, 256))).toEqual({
      content_type: "image/webp",
      ext: "webp",
      width: 512,
      height: 256,
    });
    expect(detectImageFormatAndDimensions(makeWebpVp8x(1280, 720))).toEqual({
      content_type: "image/webp",
      ext: "webp",
      width: 1280,
      height: 720,
    });
  });

  it("rejects SVG, HTML, GIF, empty, and corrupt image payloads", () => {
    const enc = new TextEncoder();
    const badSamples = [
      new Uint8Array(0),
      enc.encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
      enc.encode("<!DOCTYPE html><html><body>xss</body></html>"),
      enc.encode("GIF89a\x01\x00\x01\x00"),
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      new Uint8Array([0xff, 0xd8, 0xff]),
      new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]),
      enc.encode("RIFF0000WEBPVP8 "),
      enc.encode("RIFF0000WEBPXXXX12345678901234567890"),
    ];
    for (const sample of badSamples) {
      expect(detectImageFormatAndDimensions(sample)).toBeNull();
    }
  });

  it("sanitizes filenames, strips traversal/control chars, and caps code-point length at 120", () => {
    expect(sanitizeAttachmentFilename("../../etc/passwd.png", "png", 0)).toBe("passwd.png");
    expect(sanitizeAttachmentFilename("C:\\Users\\demo\\shot\r\n\u0000.jpg", "jpg", 1)).toBe("shot .jpg");
    expect(sanitizeAttachmentFilename("...", "webp", 2)).toBe("screenshot-3.webp");
    expect(sanitizeAttachmentFilename("", "png", 0)).toBe("screenshot-1.png");

    const longName = `${"图".repeat(150)}.png`;
    const sanitized = sanitizeAttachmentFilename(longName, "png", 0);
    expect(Array.from(sanitized).length).toBeLessThanOrEqual(MAX_FEEDBACK_ATTACHMENT_FILENAME_LEN);
    expect(sanitized.endsWith(".png")).toBe(true);
  });

  it("validates screenshot limits, empty files, oversized files, and owned path filtering", async () => {
    const png = makePng(100, 100);
    const tooMany = await validateScreenshotFiles([
      fileFromBytes(png, "1.png"),
      fileFromBytes(png, "2.png"),
      fileFromBytes(png, "3.png"),
      fileFromBytes(png, "4.png"),
    ]);
    expect(tooMany).toMatchObject({ ok: false, status: 400, error: "too_many_screenshots" });

    const empty = await validateScreenshotFiles([fileFromBytes(new Uint8Array(0), "empty.png")]);
    expect(empty).toMatchObject({ ok: false, status: 400, error: "empty_screenshot" });

    const huge = await validateScreenshotFiles([
      {
        name: "huge.png",
        size: MAX_FEEDBACK_ATTACHMENT_BYTES + 1,
        async arrayBuffer() {
          return new ArrayBuffer(0);
        },
      },
    ]);
    expect(huge).toMatchObject({ ok: false, status: 413, error: "screenshot_too_large" });

    const disguisedSvg = await validateScreenshotFiles([
      fileFromBytes(new TextEncoder().encode("<svg></svg>"), "fake.png", "image/png"),
    ]);
    expect(disguisedSvg).toMatchObject({ ok: false, status: 400, error: "invalid_screenshot_type" });

    const owned = extractOwnedAttachmentPaths(
      [
        {
          path: "u1/42/a.png",
          filename: "a.png",
          content_type: "image/png",
          size_bytes: 100,
          width: 10,
          height: 10,
        },
        {
          path: "u2/42/b.png",
          filename: "b.png",
          content_type: "image/png",
          size_bytes: 100,
          width: 10,
          height: 10,
        },
        {
          path: "u1/../u2/c.png",
          filename: "c.png",
          content_type: "image/png",
          size_bytes: 100,
          width: 10,
          height: 10,
        },
      ],
      "u1",
    );
    expect(owned).toEqual(["u1/42/a.png"]);
    expect(
      extractOwnedAttachmentPaths(
        [
          {
            path: "u1/42/bad\u0007-1.png",
            filename: "1.png",
            content_type: "image/png",
            size_bytes: 100,
            width: 10,
            height: 10,
          },
          {
            path: "u1/42/bad\u0007-2.png",
            filename: "2.png",
            content_type: "image/png",
            size_bytes: 100,
            width: 10,
            height: 10,
          },
        ],
        "u1",
      ),
    ).toEqual([]);
    expect(parseStoredAttachments("not-an-array")).toEqual([]);
    expect(MAX_FEEDBACK_ATTACHMENTS).toBe(3);
  });

  it("extractOwnedAttachmentPaths returns all owned paths beyond cap=3 and despite invalid display metadata", () => {
    const rawAttachments = [
      { path: "u1/55/1.png", filename: "1.png", content_type: "image/png", size_bytes: 10, width: 10, height: 10 },
      { path: "u1/55/2.png", filename: "2.png", content_type: "image/png", size_bytes: 10, width: 10, height: 10 },
      { path: "u1/55/3.png", filename: "3.png", content_type: "image/png", size_bytes: 10, width: 10, height: 10 },
      { path: "u1/55/4-extra.png", filename: "4.png", content_type: "image/png", size_bytes: 10, width: 10, height: 10 },
      { path: "u1/55/5-badmeta.png", filename: "", content_type: "application/octet-stream", size_bytes: 0, width: 0, height: -1 },
      { path: "u1/55/5-badmeta.png", size_bytes: -5 }, // duplicate
      { path: "u2/55/foreign.png", size_bytes: 10 },
      { path: "u1/../u2/escape.png", size_bytes: 10 },
      { path: "u1/", size_bytes: 10 },
    ];

    expect(parseStoredAttachments(rawAttachments)).toHaveLength(MAX_FEEDBACK_ATTACHMENTS);
    expect(extractOwnedAttachmentPaths(rawAttachments, "u1")).toEqual([
      "u1/55/1.png",
      "u1/55/2.png",
      "u1/55/3.png",
      "u1/55/4-extra.png",
      "u1/55/5-badmeta.png",
    ]);
    expect(extractOwnedAttachmentPaths(rawAttachments, "")).toEqual([]);
    expect(extractOwnedAttachmentPaths(rawAttachments, "u1/nested")).toEqual([]);
  });
});

import { describe, expect, it, vi } from "vitest";

import {
  FEEDBACK_ATTACHMENTS_BUCKET,
  extractOwnedAttachmentPaths,
  validateScreenshotFiles,
} from "../supabase/functions/inferyard-feedback/attachments";
import {
  handleFeedbackRequest,
  type FeedbackAdminClient,
  type FeedbackHandlerDeps,
} from "../supabase/functions/inferyard-feedback/handler";
import { parseFeedbackTicket } from "../supabase/functions/inferyard-feedback/validate";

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

function makeJpeg(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(23);
  buf.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08], 0);
  buf[13] = (height >> 8) & 0xff;
  buf[14] = height & 0xff;
  buf[15] = (width >> 8) & 0xff;
  buf[16] = width & 0xff;
  buf[21] = 0xff;
  buf[22] = 0xd9;
  return buf;
}

function makeWebpVp8x(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(30);
  buf.set([0x52, 0x49, 0x46, 0x46], 0);
  buf.set([0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58], 8);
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

function fileFromBytes(bytes: Uint8Array, name: string, type = "application/octet-stream"): File {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new File([copy.buffer], name, { type });
}

describe("inferyard-feedback handler: JSON, multipart upload, rollback, and DELETE", () => {
  const USER_ID = "11111111-1111-1111-1111-111111111111";
  const VALID_PAYLOAD = {
    schema_version: "feedback-ticket.v1",
    source: "web",
    category: "bug",
    title: "UI freezes after screenshot",
    description: "Repro steps",
  };

  function createFakeAdmin(overrides: {
    failUploadAtCall?: number;
    throwUploadAtCall?: number;
    failAttachmentsUpdate?: boolean;
    failStorageRemove?: boolean;
    rollbackResult?: { data: unknown; error: { message: string } | null };
    ticketLookupRow?: Record<string, unknown> | null;
  } = {}) {
    const rpcCalls: Array<{ fn: string; params: Record<string, unknown> | undefined }> = [];
    const uploaded: Array<{ bucket: string; path: string; contentType: string; upsert: boolean }> = [];
    const removed: Array<{ bucket: string; paths: string[] }> = [];
    const updatedAttachments: unknown[] = [];
    let deletedTicketId: unknown = null;
    let uploadCallCount = 0;

    const adminClient: FeedbackAdminClient = {
      auth: {
        async getUser(token: string) {
          if (token !== "valid-jwt") {
            return { data: { user: null }, error: { message: "bad token" } };
          }
          return {
            data: { user: { id: USER_ID, identities: [{ provider: "github" }] } },
            error: null,
          };
        },
      },
      async rpc(fn: string, params?: Record<string, unknown>) {
        rpcCalls.push({ fn, params });
        if (fn === "sync_profile_from_github_identity") return { data: {}, error: null };
        if (fn === "ingest_feedback_ticket") {
          return {
            data: { outcome: "created", ticket_id: 77, status: "open", http_status: 201 },
            error: null,
          };
        }
        if (fn === "rollback_feedback_ticket") {
          return overrides.rollbackResult ?? { data: true, error: null };
        }
        return { data: null, error: null };
      },
      from(table: string) {
        if (table !== "feedback_tickets") throw new Error(`unexpected table ${table}`);
        return {
          update(patch: Record<string, unknown>) {
            updatedAttachments.push(patch.attachments);
            return {
              eq() {
                return {
                  eq() {
                    return {
                      select() {
                        return Promise.resolve(
                          overrides.failAttachmentsUpdate
                            ? { data: null, error: { message: "db update failed" } }
                            : { data: [{ id: 77 }], error: null },
                        );
                      },
                    };
                  },
                };
              },
            };
          },
          select() {
            return {
              eq() {
                return {
                  eq() {
                    return {
                      async maybeSingle() {
                        return { data: overrides.ticketLookupRow ?? null, error: null };
                      },
                    };
                  },
                };
              },
            };
          },
          delete() {
            return {
              eq(_col: string, idVal: unknown) {
                return {
                  eq() {
                    return {
                      select() {
                        deletedTicketId = idVal;
                        return Promise.resolve({ data: [{ id: idVal }], error: null });
                      },
                    };
                  },
                };
              },
            };
          },
        };
      },
      storage: {
        from(bucket: string) {
          return {
            async upload(path: string, _bytes: Uint8Array, options: { contentType: string; upsert: boolean }) {
              uploadCallCount += 1;
              if (overrides.throwUploadAtCall === uploadCallCount) {
                throw new Error("connection reset after write");
              }
              if (overrides.failUploadAtCall === uploadCallCount) {
                return { data: null, error: { message: "storage write failed" } };
              }
              uploaded.push({ bucket, path, contentType: options.contentType, upsert: options.upsert });
              return { data: { path }, error: null };
            },
            async remove(paths: string[]) {
              if (overrides.failStorageRemove) {
                return { data: null, error: { message: "storage remove failed" } };
              }
              removed.push({ bucket, paths });
              return { data: paths, error: null };
            },
          };
        },
      },
    };

    const makeDeps = (extra?: Partial<FeedbackHandlerDeps>): FeedbackHandlerDeps => ({
      adminClient,
      parseTicket: parseFeedbackTicket,
      validateScreenshots: validateScreenshotFiles,
      extractOwnedPaths: extractOwnedAttachmentPaths,
      siteUrl: "https://evolocal.ai",
      ...extra,
    });

    return {
      makeDeps,
      rpcCalls,
      uploaded,
      removed,
      updatedAttachments,
      getDeletedTicketId: () => deletedTicketId,
    };
  }

  it("preserves CORS DELETE method and JSON POST backwards compatibility", async () => {
    const fake = createFakeAdmin();
    const optRes = await handleFeedbackRequest(
      new Request("https://example.com/functions/v1/inferyard-feedback", { method: "OPTIONS" }),
      fake.makeDeps(),
    );
    expect(optRes.headers.get("Access-Control-Allow-Methods")).toBe("POST, DELETE, OPTIONS");

    const res = await handleFeedbackRequest(
      new Request("https://example.com/functions/v1/inferyard-feedback", {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-jwt",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(VALID_PAYLOAD),
      }),
      fake.makeDeps(),
    );
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      outcome: "created",
      ticket_id: 77,
      status: "open",
      workspace_url: "https://evolocal.ai/me#feedback-77",
      attachments_count: 0,
    });
    expect(fake.uploaded).toHaveLength(0);
  });

  it("uploads verified multipart screenshots, saves metadata, and rejects bad files before DB ingest", async () => {
    const badFake = createFakeAdmin();
    const badForm = new FormData();
    badForm.append("payload", JSON.stringify(VALID_PAYLOAD));
    badForm.append(
      "screenshots",
      fileFromBytes(new TextEncoder().encode("<svg></svg>"), "x.png", "image/png"),
    );
    const badRes = await handleFeedbackRequest(
      new Request("https://example.com/functions/v1/inferyard-feedback", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt" },
        body: badForm,
      }),
      badFake.makeDeps(),
    );
    expect(badRes.status).toBe(400);
    expect(await badRes.json()).toMatchObject({ error: "invalid_screenshot_type" });
    expect(badFake.rpcCalls).toHaveLength(0);

    const missingPayloadForm = new FormData();
    missingPayloadForm.append("screenshots", fileFromBytes(makePng(10, 10), "a.png"));
    const missingPayloadRes = await handleFeedbackRequest(
      new Request("https://example.com/functions/v1/inferyard-feedback", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt" },
        body: missingPayloadForm,
      }),
      badFake.makeDeps(),
    );
    expect(missingPayloadRes.status).toBe(400);
    expect(await missingPayloadRes.json()).toEqual({ error: "invalid_multipart_payload" });

    const okFake = createFakeAdmin();
    const okForm = new FormData();
    okForm.append("payload", JSON.stringify(VALID_PAYLOAD));
    okForm.append("screenshots", fileFromBytes(makePng(800, 600), "screen.jpg", "image/jpeg"));
    okForm.append("screenshots", fileFromBytes(makeWebpVp8x(640, 360), "clip.webp", "image/webp"));

    let uuidSeq = 0;
    const okRes = await handleFeedbackRequest(
      new Request("https://example.com/functions/v1/inferyard-feedback", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt" },
        body: okForm,
      }),
      okFake.makeDeps({ randomUUID: () => `uuid-${++uuidSeq}` }),
    );
    expect(okRes.status).toBe(201);
    expect(await okRes.json()).toEqual({
      outcome: "created",
      ticket_id: 77,
      status: "open",
      workspace_url: "https://evolocal.ai/me#feedback-77",
      attachments_count: 2,
    });
    expect(okFake.uploaded).toEqual([
      {
        bucket: FEEDBACK_ATTACHMENTS_BUCKET,
        path: `${USER_ID}/77/uuid-1.png`,
        contentType: "image/png",
        upsert: false,
      },
      {
        bucket: FEEDBACK_ATTACHMENTS_BUCKET,
        path: `${USER_ID}/77/uuid-2.webp`,
        contentType: "image/webp",
        upsert: false,
      },
    ]);
    expect(okFake.updatedAttachments[0]).toEqual([
      {
        path: `${USER_ID}/77/uuid-1.png`,
        filename: "screen.jpg",
        content_type: "image/png",
        size_bytes: 33,
        width: 800,
        height: 600,
      },
      {
        path: `${USER_ID}/77/uuid-2.webp`,
        filename: "clip.webp",
        content_type: "image/webp",
        size_bytes: 30,
        width: 640,
        height: 360,
      },
    ]);
  });

  it("rolls back uploaded files and ticket on Storage upload failure or DB update failure", async () => {
    const uploadFailFake = createFakeAdmin({ failUploadAtCall: 2 });
    const form = new FormData();
    form.append("payload", JSON.stringify(VALID_PAYLOAD));
    form.append("screenshots", fileFromBytes(makePng(100, 100), "a.png"));
    form.append("screenshots", fileFromBytes(makeJpeg(100, 100), "b.jpg"));

    let seq = 0;
    const res = await handleFeedbackRequest(
      new Request("https://example.com/functions/v1/inferyard-feedback", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt" },
        body: form,
      }),
      uploadFailFake.makeDeps({ randomUUID: () => `id-${++seq}` }),
    );
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "screenshot_upload_failed", rolled_back: true });
    expect(uploadFailFake.removed).toEqual([
      {
        bucket: FEEDBACK_ATTACHMENTS_BUCKET,
        paths: [`${USER_ID}/77/id-1.png`, `${USER_ID}/77/id-2.jpg`],
      },
    ]);
    expect(uploadFailFake.rpcCalls.some((c) => c.fn === "rollback_feedback_ticket")).toBe(true);

    const dbFailFake = createFakeAdmin({ failAttachmentsUpdate: true });
    const form2 = new FormData();
    form2.append("payload", JSON.stringify(VALID_PAYLOAD));
    form2.append("screenshots", fileFromBytes(makePng(100, 100), "a.png"));
    const res2 = await handleFeedbackRequest(
      new Request("https://example.com/functions/v1/inferyard-feedback", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt" },
        body: form2,
      }),
      dbFailFake.makeDeps({ randomUUID: () => "id-db" }),
    );
    expect(res2.status).toBe(500);
    expect(await res2.json()).toEqual({ error: "screenshot_upload_failed", rolled_back: true });
    expect(dbFailFake.removed).toEqual([
      { bucket: FEEDBACK_ATTACHMENTS_BUCKET, paths: [`${USER_ID}/77/id-db.png`] },
    ]);
    expect(dbFailFake.rpcCalls.some((c) => c.fn === "rollback_feedback_ticket")).toBe(true);
  });

  it("removes attempted paths when upload throws and reports screenshot_upload_incomplete when rollback is unconfirmed", async () => {
    const makeSingleShotReq = () => {
      const form = new FormData();
      form.append("payload", JSON.stringify(VALID_PAYLOAD));
      form.append("screenshots", fileFromBytes(makePng(100, 100), "a.png"));
      return new Request("https://example.com/functions/v1/inferyard-feedback", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt" },
        body: form,
      });
    };

    const throwFake = createFakeAdmin({ throwUploadAtCall: 1 });
    const throwRes = await handleFeedbackRequest(makeSingleShotReq(), throwFake.makeDeps({ randomUUID: () => "id-throw" }));
    expect(throwRes.status).toBe(500);
    expect(await throwRes.json()).toEqual({ error: "screenshot_upload_failed", rolled_back: true });
    expect(throwFake.removed).toEqual([{ bucket: FEEDBACK_ATTACHMENTS_BUCKET, paths: [`${USER_ID}/77/id-throw.png`] }]);

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      for (const rollbackResult of [{ data: null, error: { message: "rpc down" } }, { data: false, error: null }]) {
        const rbFake = createFakeAdmin({ failUploadAtCall: 1, rollbackResult });
        const rbRes = await handleFeedbackRequest(makeSingleShotReq(), rbFake.makeDeps({ randomUUID: () => "id-rb" }));
        expect(rbRes.status).toBe(500);
        expect(await rbRes.json()).toEqual({ error: "screenshot_upload_incomplete", ticket_id: 77, rolled_back: false });
      }

      const rmFake = createFakeAdmin({ failUploadAtCall: 1, failStorageRemove: true });
      const rmRes = await handleFeedbackRequest(makeSingleShotReq(), rmFake.makeDeps({ randomUUID: () => "id-rm" }));
      expect(rmRes.status).toBe(500);
      expect(await rmRes.json()).toEqual({ error: "screenshot_upload_incomplete", ticket_id: 77, rolled_back: true });
      expect(errSpy).toHaveBeenCalledTimes(3);
    } finally {
      errSpy.mockRestore();
    }
  });

  it("handles DELETE with ID validation, owned Storage cleanup, and 502 guard on cleanup error", async () => {
    const badIdFake = createFakeAdmin();
    const badIdRes = await handleFeedbackRequest(
      new Request("https://example.com/functions/v1/inferyard-feedback?id=abc", {
        method: "DELETE",
        headers: { Authorization: "Bearer valid-jwt" },
      }),
      badIdFake.makeDeps(),
    );
    expect(badIdRes.status).toBe(400);
    expect(await badIdRes.json()).toEqual({ error: "invalid_ticket_id" });

    const missingRes = await handleFeedbackRequest(
      new Request("https://example.com/functions/v1/inferyard-feedback?id=99", {
        method: "DELETE",
        headers: { Authorization: "Bearer valid-jwt" },
      }),
      badIdFake.makeDeps(),
    );
    expect(missingRes.status).toBe(404);
    expect(await missingRes.json()).toEqual({ error: "ticket_not_found" });

    const ownedRow = {
      id: 42,
      user_id: USER_ID,
      attachments: [
        {
          path: `${USER_ID}/42/one.png`,
          filename: "one.png",
          content_type: "image/png",
          size_bytes: 120,
          width: 100,
          height: 100,
        },
        {
          path: "other-user/42/stolen.png",
          filename: "stolen.png",
          content_type: "image/png",
          size_bytes: 120,
          width: 100,
          height: 100,
        },
      ],
    };

    const failCleanupFake = createFakeAdmin({ ticketLookupRow: ownedRow, failStorageRemove: true });
    const failCleanupRes = await handleFeedbackRequest(
      new Request("https://example.com/functions/v1/inferyard-feedback?id=42", {
        method: "DELETE",
        headers: { Authorization: "Bearer valid-jwt" },
      }),
      failCleanupFake.makeDeps(),
    );
    expect(failCleanupRes.status).toBe(502);
    expect(await failCleanupRes.json()).toEqual({ error: "attachment_cleanup_failed" });
    expect(failCleanupFake.getDeletedTicketId()).toBeNull();

    const okDeleteFake = createFakeAdmin({ ticketLookupRow: ownedRow });
    const okDeleteRes = await handleFeedbackRequest(
      new Request("https://example.com/functions/v1/inferyard-feedback?id=42", {
        method: "DELETE",
        headers: { Authorization: "Bearer valid-jwt" },
      }),
      okDeleteFake.makeDeps(),
    );
    expect(okDeleteRes.status).toBe(200);
    expect(await okDeleteRes.json()).toEqual({ outcome: "deleted", ticket_id: 42 });
    expect(okDeleteFake.removed).toEqual([
      { bucket: FEEDBACK_ATTACHMENTS_BUCKET, paths: [`${USER_ID}/42/one.png`] },
    ]);
    expect(okDeleteFake.getDeletedTicketId()).toBe(42);
  });

  it("rejects invalid UTF-8 JSON bodies with 400 invalid_utf8 instead of silently replacing bytes", async () => {
    const fake = createFakeAdmin();
    const raw = new TextEncoder().encode(JSON.stringify({ ...VALID_PAYLOAD, title: "BUG_PLACEHOLDER" }));
    const badBytes = new Uint8Array(raw);
    badBytes.set([0xff, 0xfe, 0x80, 0x81, 0xc0], new TextDecoder().decode(raw).indexOf("PLACE"));

    const res = await handleFeedbackRequest(
      new Request("https://example.com/functions/v1/inferyard-feedback", {
        method: "POST",
        headers: { Authorization: "Bearer valid-jwt", "Content-Type": "application/json" },
        body: badBytes,
      }),
      fake.makeDeps(),
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_utf8" });
    expect(fake.rpcCalls).toHaveLength(0);
  });

  it("fails closed with 500 on array/malformed RPC results, bad http_status, or created outcome with invalid ticket_id", async () => {
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const badRpcResults: unknown[] = [
        [],
        "ok",
        { outcome: "created", ticket_id: 77 },
        { outcome: "created", ticket_id: 77, http_status: "201" },
        { outcome: "created", ticket_id: 77, http_status: Number.NaN },
        { outcome: "created", ticket_id: 77, http_status: 99 },
        { outcome: "created", ticket_id: 77, http_status: 600 },
        { outcome: "created", ticket_id: 77, http_status: 201.5 },
        { outcome: "created", ticket_id: null, http_status: 201 },
        { outcome: "created", ticket_id: true, http_status: 201 },
        { outcome: "created", ticket_id: 0, http_status: 201 },
      ];

      for (const rpcData of badRpcResults) {
        let uploadCalled = false;
        const adminClient: FeedbackAdminClient = {
          auth: {
            async getUser() {
              return { data: { user: { id: USER_ID, identities: [{ provider: "github" }] } }, error: null };
            },
          },
          async rpc(fn) {
            if (fn === "sync_profile_from_github_identity") return { data: {}, error: null };
            return { data: rpcData, error: null };
          },
          from() {
            throw new Error("unused");
          },
          storage: {
            from() {
              return {
                async upload() {
                  uploadCalled = true;
                  return { data: null, error: null };
                },
                async remove() {
                  return { data: null, error: null };
                },
              };
            },
          },
        };

        const form = new FormData();
        form.append("payload", JSON.stringify(VALID_PAYLOAD));
        form.append("screenshots", fileFromBytes(makePng(10, 10), "shot.png", "image/png"));

        const res = await handleFeedbackRequest(
          new Request("https://example.com/functions/v1/inferyard-feedback", {
            method: "POST",
            headers: { Authorization: "Bearer valid-jwt" },
            body: form,
          }),
          {
            adminClient,
            parseTicket: parseFeedbackTicket,
            validateScreenshots: validateScreenshotFiles,
            extractOwnedPaths: extractOwnedAttachmentPaths,
          },
        );
        expect(res.status).toBe(500);
        expect(await res.json()).toEqual({ error: "ingest_failed" });
        expect(uploadCalled).toBe(false);
      }
    } finally {
      errSpy.mockRestore();
    }
  });
});

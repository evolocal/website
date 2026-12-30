import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  redactString as redactStringWeb, resolveRequestId as resolveRequestIdWeb, safeUrlForLog,
  serializeError as serializeErrorWeb, withRequestId as withRequestIdWeb,
} from "@/lib/logger";
import {
  redactString as redactStringEdge, resolveRequestId as resolveRequestIdEdge,
  serializeError as serializeErrorEdge, withRequestId as withRequestIdEdge,
} from "../../supabase/functions/_shared/logger";
import { redactSecretString } from "../../supabase/functions/inferyard-feedback/validate";

const SAFE_REQUEST_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;

describe("WEB-99-01: hyphen_terminated_secret_token_redaction_parity", () => {
  const arbPrefix = fc.constantFrom("", " ", "\n", "tok: ", "val=", '"', "'", "(");
  const arbSuffix = fc.constantFrom("", " ", "\n", '"', "'", ",", ")", "]", ";", ".");

  const arbHyphenJwt = fc
    .tuple(fc.stringMatching(/^[A-Za-z0-9_-]{10,18}$/), fc.stringMatching(/^[A-Za-z0-9_-]{10,18}$/), fc.stringMatching(/^[A-Za-z0-9_]{9,16}$/), fc.stringMatching(/^-{1,3}$/))
    .map(([h, p, s, trail]) => `eyJ${h}.eyJ${p}.${s}${trail}`);

  const arbHyphenSk = fc
    .tuple(fc.constantFrom("", "proj-", "live-", "test-"), fc.stringMatching(/^[A-Za-z0-9_]{11,18}$/), fc.stringMatching(/^-{1,3}$/))
    .map(([sub, body, trail]) => `sk-${sub}${body}${trail}`);

  const arbHyphenSbSecret = fc
    .tuple(fc.stringMatching(/^[A-Za-z0-9_]{4,18}$/), fc.stringMatching(/^-{1,3}$/))
    .map(([body, trail]) => `sb_secret_${body}${trail}`);

  it("redacts hyphen-terminated JWT and sk- tokens identically across Web, Edge, and feedback validators", async () => {
    await fc.assert(
      fc.property(arbPrefix, fc.oneof(arbHyphenJwt, arbHyphenSk), arbSuffix, (prefix, token, suffix) => {
        const input = `${prefix}${token}${suffix}`;
        const expected = `${prefix}[REDACTED]${suffix}`;
        const webOut = redactStringWeb(input);
        const edgeOut = redactStringEdge(input);
        const fbOut = redactSecretString(input);
        expect(webOut).toBe(expected);
        expect(edgeOut).toBe(expected);
        expect(fbOut).toBe(expected);
        expect(webOut).not.toContain(token);
        expect(redactStringWeb(webOut)).toBe(webOut);
        expect(redactStringEdge(edgeOut)).toBe(edgeOut);
        expect(redactSecretString(fbOut)).toBe(fbOut);
      }),
      { numRuns: 180 },
    );
  });

  it("redacts hyphen-terminated sb_secret_ tokens identically across Web and Edge loggers", async () => {
    await fc.assert(
      fc.property(arbPrefix, arbHyphenSbSecret, arbSuffix, (prefix, token, suffix) => {
        const input = `${prefix}${token}${suffix}`;
        const expected = `${prefix}[REDACTED]${suffix}`;
        const webOut = redactStringWeb(input);
        const edgeOut = redactStringEdge(input);
        expect(webOut).toBe(expected);
        expect(edgeOut).toBe(expected);
        expect(webOut).not.toContain(token);
        expect(redactStringWeb(webOut)).toBe(webOut);
        expect(redactStringEdge(edgeOut)).toBe(edgeOut);
      }),
      { numRuns: 150 },
    );
  });
});

describe("WEB-92-20: logger_request_id_safe_url_and_error_serialization", () => {
  it("enforces strict X-Request-Id character set across resolveRequestId and withRequestId in Web and Edge", async () => {
    const arbRawId = fc.oneof(
      fc.string({ maxLength: 160 }),
      fc.stringMatching(/^[A-Za-z0-9._:-]{1,128}$/),
      fc.constantFrom("bad id with space", "req\r\nX-Injected: 1", "id;semi=1", "a".repeat(129), "req-\u0000-nul", "<script>1</script>", "🚀-req", "   ", ""),
    );

    await fc.assert(
      fc.property(arbRawId, fc.constantFrom("cf-ray", "x-request-id"), (rawId, headerName) => {
        const trimmed = rawId.trim();
        const isValid = SAFE_REQUEST_ID_RE.test(trimmed);
        const webResolved = resolveRequestIdWeb({ [headerName]: rawId });
        const edgeResolved = resolveRequestIdEdge({ [headerName]: rawId });
        const webHeader = withRequestIdWeb(new Response("ok"), rawId).headers.get("X-Request-Id");
        const edgeHeader = withRequestIdEdge(new Response("ok"), rawId).headers.get("X-Request-Id");
        expect(webResolved).toMatch(SAFE_REQUEST_ID_RE);
        expect(edgeResolved).toMatch(SAFE_REQUEST_ID_RE);
        expect(webHeader).toMatch(SAFE_REQUEST_ID_RE);
        expect(edgeHeader).toMatch(SAFE_REQUEST_ID_RE);
        if (isValid) {
          expect(webResolved).toBe(trimmed);
          expect(edgeResolved).toBe(trimmed);
          expect(webHeader).toBe(trimmed);
          expect(edgeHeader).toBe(trimmed);
        } else {
          expect(webResolved).not.toBe(rawId);
          expect(edgeResolved).not.toBe(rawId);
          expect(webHeader).not.toBe(rawId);
          expect(edgeHeader).not.toBe(rawId);
        }
      }),
      { numRuns: 180 },
    );

    for (const status of [204, 304] as const) {
      const wRes = withRequestIdWeb(new Response(null, { status }), "bad id");
      const eRes = withRequestIdEdge(new Response(null, { status }), "bad id");
      expect(wRes.status).toBe(status);
      expect(eRes.status).toBe(status);
      expect(wRes.headers.get("X-Request-Id")).toMatch(SAFE_REQUEST_ID_RE);
      expect(eRes.headers.get("X-Request-Id")).toMatch(SAFE_REQUEST_ID_RE);
    }
  });

  it("strips query/fragment and redacts embedded path tokens in safeUrlForLog", async () => {
    const arbPathToken = fc.oneof(
      fc.stringMatching(/^[A-Za-z0-9_]{10,18}$/).map((s) => `sk-proj-${s}`),
      fc.stringMatching(/^[A-Za-z0-9_]{10,18}$/).map((s) => `sb_secret_${s}`),
      fc.stringMatching(/^[A-Za-z0-9]{10,18}$/).map((s) => `hf_${s}`),
      fc.stringMatching(/^[A-Za-z0-9]{10,18}$/).map((s) => `ghp_${s}`),
      fc.tuple(fc.stringMatching(/^[A-Za-z0-9_-]{8,12}$/), fc.stringMatching(/^[A-Za-z0-9_-]{8,12}$/), fc.stringMatching(/^[A-Za-z0-9_-]{8,12}$/))
        .map(([a, b, c]) => `eyJ${a}.eyJ${b}.${c}`),
    );

    await fc.assert(
      fc.property(
        fc.stringMatching(/^[a-z]{3,10}\.example$/),
        arbPathToken,
        fc.stringMatching(/^QSEC_[A-Za-z0-9]{8,16}$/),
        fc.stringMatching(/^FSEC_[A-Za-z0-9]{8,16}$/),
        fc.boolean(),
        (host, pathToken, querySecret, fragSecret, withUserPass) => {
          const auth = withUserPass ? `alice:PASS_${querySecret}@` : "";
          const safe = safeUrlForLog(`https://${auth}${host}/api/${pathToken}/items?token=${querySecret}&sig=${querySecret}#${fragSecret}`);
          expect(safe).not.toContain("?");
          expect(safe).not.toContain("#");
          expect(safe).not.toContain(pathToken);
          expect(safe).not.toContain(querySecret);
          expect(safe).not.toContain(fragSecret);
          expect(safe).toContain("[REDACTED]");
          expect(safeUrlForLog(safe)).toBe(safe);

          const safeMalformed = safeUrlForLog(`not-a-url/${pathToken}?sig=${querySecret}#${fragSecret}`);
          expect(safeMalformed).not.toContain("?");
          expect(safeMalformed).not.toContain("#");
          expect(safeMalformed).not.toContain(pathToken);
          expect(safeMalformed).not.toContain(querySecret);
          expect(safeMalformed).not.toContain(fragSecret);
        },
      ),
      { numRuns: 150 },
    );
  });

  it("serializes null-proto, circular, throwing-toString, and secret-bearing non-Error causes safely in Web and Edge", async () => {
    const arbSecretKey = fc.constantFrom("apiKey", "password", "authorization", "access_token", "clientSecret");
    const arbSecretVal = fc.stringMatching(/^SECRET_[A-Za-z0-9]{10,16}$/);
    const arbToken = fc.stringMatching(/^[A-Za-z0-9_]{10,16}$/).map((s) => `sk-proj-${s}`);

    await fc.assert(
      fc.property(arbSecretKey, arbSecretVal, arbToken, fc.constantFrom("null_proto", "circular", "throwing_to_string", "throwing_both"), (secretKey, secretVal, token, kind) => {
        const buildAdversarial = (): unknown => {
          if (kind === "null_proto") {
            const obj = Object.create(null) as Record<string, unknown>;
            obj[secretKey] = secretVal;
            obj.detail = `leak ${token}`;
            return obj;
          }
          if (kind === "circular") {
            const obj: Record<string, unknown> = { [secretKey]: secretVal, note: `tok=${token}` };
            obj.self = obj;
            return obj;
          }
          if (kind === "throwing_to_string") {
            return { [secretKey]: secretVal, toString() { throw new Error("toString boom"); } };
          }
          return { toJSON() { throw new Error("toJSON boom"); }, toString() { throw new Error("toString boom"); } };
        };

        const adv = buildAdversarial();
        const directWeb = serializeErrorWeb(adv);
        const directEdge = serializeErrorEdge(adv);
        expect(directWeb).toEqual(directEdge);
        const directJson = JSON.stringify(directWeb);
        expect(directJson).not.toContain(secretVal);
        expect(directJson).not.toContain(token);

        const wrappedErr = new Error(`outer ${token}`, { cause: buildAdversarial() });
        const errWeb = serializeErrorWeb(wrappedErr);
        const errEdge = serializeErrorEdge(wrappedErr);
        expect({ name: errWeb.name, message: errWeb.message, cause: errWeb.cause }).toEqual({
          name: errEdge.name, message: errEdge.message, cause: errEdge.cause,
        });
        const errJson = JSON.stringify(errWeb);
        expect(errJson).not.toContain(secretVal);
        expect(errJson).not.toContain(token);
        if (kind !== "throwing_both") expect(String(errWeb.cause)).toContain("[REDACTED]");
      }),
      { numRuns: 120 },
    );
  });
});

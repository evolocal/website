import { createHash } from "node:crypto";

export function sha256HexSync(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

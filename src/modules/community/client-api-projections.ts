"use client";

import { createLogger, serializeError } from "@/lib/logger";
import {
  AGGREGATE_PROJECTIONS,
  MY_SUBMISSION_PROJECTIONS,
  PUBLIC_SUBMISSION_PROJECTIONS,
  SVG_GALLERY_PROJECTIONS,
} from "../../../supabase/functions/_shared/contracts/benchmark-projections.ts";

export {
  AGGREGATE_PROJECTIONS,
  MY_SUBMISSION_PROJECTIONS,
  PUBLIC_SUBMISSION_PROJECTIONS,
  SVG_GALLERY_PROJECTIONS,
};

const logger = createLogger("community:client-api");

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function isRowArray<T>(value: unknown): value is T[] {
  return Array.isArray(value) && value.every(isPlainObject);
}

export function isMissingColumnError(err: unknown): boolean {
  return err instanceof Error && /column .* does not exist|42703/i.test(err.message);
}

export function isRangeOutOfBoundsError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = "code" in err ? String(err.code ?? "") : "";
  const message = "message" in err ? String(err.message ?? "") : "";
  return code === "PGRST103" || /range not satisfiable/i.test(message);
}

export async function withColumnFallbacks<T>(
  source: string,
  projections: readonly string[],
  run: (columns: string) => Promise<T>,
): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await run(projections[i]);
    } catch (err) {
      if (i >= projections.length - 1 || !isMissingColumnError(err)) throw err;
      logger.warn("community_column_fallback", {
        source,
        from_index: i,
        to_index: i + 1,
        error: serializeError(err),
      });
    }
  }
}

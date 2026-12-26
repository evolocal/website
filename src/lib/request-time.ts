import { cache } from "react";
import { connection } from "next/server";

export const atRequestTime = cache(async () => {
  if (process.env.STATIC_EXPORT === "1") return;
  await connection();
});

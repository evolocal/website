import "./load-env";

import { spawn } from "node:child_process";
import path from "node:path";

import { closeDatabase, getDatabase } from "../src/db";
import { exportStaticDataSnapshots } from "../src/modules/static/export-data";

const ROOT = process.cwd();

async function syncDevStaticData(): Promise<void> {
  const db = getDatabase();
  try {
    await exportStaticDataSnapshots(db, path.join(ROOT, "public"));
  } finally {
    await closeDatabase();
  }
}

async function main(): Promise<void> {
  await syncDevStaticData();
  const nextBin = path.join(ROOT, "node_modules/next/dist/bin/next");
  const child = spawn(process.execPath, [nextBin, "dev", ...process.argv.slice(2)], {
    cwd: ROOT,
    stdio: "inherit",
    env: process.env,
  });

  const forwardSignal = (signal: NodeJS.Signals) => {
    if (!child.killed) child.kill(signal);
  };
  process.on("SIGINT", forwardSignal);
  process.on("SIGTERM", forwardSignal);

  const exitCode = await new Promise<number>((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code, signal) => {
      if (signal) resolve(1);
      else resolve(code ?? 0);
    });
  });

  process.exitCode = exitCode;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

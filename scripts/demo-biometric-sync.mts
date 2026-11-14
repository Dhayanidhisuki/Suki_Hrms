/**
 * Phase 3 — drives a REAL biometric sync against the mock device.
 *
 * Calls the same functions the /api/biometric/sync route and the 8-hourly
 * scheduler call: testDeviceConnection() and runBiometricSync() from
 * src/lib. BiometricSyncRun / BiometricAttendanceImport rows therefore come
 * from the real code path, not inserts.
 *
 *   npx tsx scripts/demo-biometric-sync.mts \
 *     --mode normal --start 2026-08-01 --end 2026-10-30
 *
 * --mode fail / partial flips the mock device first (POST localhost:4010/__mode)
 * to produce a failed or thin run.
 */

import { readFileSync, existsSync } from "node:fs";
import path from "node:path";

const ROOT = path.dirname(new URL(import.meta.url).pathname);
const REPO = path.join(ROOT, "..");
for (const envFile of [".env", ".env.local"]) {
  const p = path.join(REPO, envFile);
  if (!existsSync(p)) continue;
  for (const line of readFileSync(p, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m) continue;
    process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
}

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();
const { runBiometricSync } = await import("../src/lib/biometricSync");
const { testDeviceConnection } = await import("../src/lib/biometricApi");

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > -1 ? process.argv[i + 1] : d;
};
const mode = arg("mode", "normal");
const start = arg("start", "2026-08-01");
const end = arg("end", "2026-10-30");

async function assertDemoDatabase() {
  const [{ db }] = await prisma.$queryRawUnsafe<any[]>("SELECT DB_NAME() AS db");
  if (db !== "hrmsdemo") {
    console.error(`REFUSING TO RUN: connected to "${db}", not "hrmsdemo".`);
    process.exit(1);
  }
}

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  if (!company) throw new Error("no DEMO company");

  if (mode !== "normal") {
    const r = await fetch(`${process.env.BIOMETRIC_API_URL}/__mode`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode }),
    });
    console.log(`mock mode -> ${JSON.stringify(await r.json())}`);
  }

  console.log("connection test:", JSON.stringify(await testDeviceConnection()));

  const outcome = await runBiometricSync({
    companyId: company.id,
    rangeStart: new Date(`${start}T00:00:00Z`),
    rangeEnd: new Date(`${end}T00:00:00Z`),
    trigger: "manual",
  });
  console.log("sync outcome:", JSON.stringify(outcome, null, 1));

  if (mode !== "normal") {
    await fetch(`${process.env.BIOMETRIC_API_URL}/__mode`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "normal" }),
    });
    console.log("mock mode restored to normal");
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());

/**
 * Fixes a real gap, not a data-completeness one: `LeaveMaster` had no row
 * with `isPaid: false`, so there was no way for an employee to apply for
 * Loss of Pay through the normal Leave screen, and nothing for a manager
 * or HR to approve — even though the workflow for it was already fully
 * built (validateLeaveSubmission skips the balance check when
 * `isPaid` is false; finalizeApproval marks the attendance day `LOP`
 * instead of `Leave` on approval). This was reported live as "I can't
 * apply LOP leave / HR and manager can't approve it" — the fix is one
 * LeaveMaster row, not a code change.
 *
 * Same manager → HR approval chain as CL/SL/EL — no special-casing
 * needed anywhere else in the app.
 *
 * SAFETY: refuses to run against anything but a database literally named
 * "hrmsdemo". Idempotent — upsert by code.
 *
 *   node scripts/seed-demo-tier8-lop-leave-type.mjs
 */

import { readFileSync } from "node:fs";

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

async function assertDemoDatabase() {
  const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  if (db !== "hrmsdemo") {
    console.error(`REFUSING TO RUN: connected to database "${db}", not "hrmsdemo". Check DATABASE_URL.`);
    process.exit(1);
  }
  console.log(`Connected to "${db}" — confirmed safe to seed.`);
}

async function main() {
  await assertDemoDatabase();

  const lop = await prisma.leaveMaster.upsert({
    where: { code: "LOP" },
    update: {},
    create: {
      code: "LOP",
      name: "Loss of Pay",
      description: "Unpaid leave — no balance required, goes through the same Manager → HR approval chain as paid leave. Approval marks the day LOP on attendance and excludes it from payable days.",
      defaultAnnualDays: 0,
      accrualType: "NONE",
      carryForwardAllowed: false,
      probationEligible: true,
      isPaid: false,
      halfDayAllowed: true,
      negativeBalanceAllowed: true,
      isActive: true,
      displayOrder: 99,
    },
  });
  console.log(`LeaveMaster "LOP" (id ${lop.id}) ready — selectable on Apply Leave, isPaid=${lop.isPaid}.`);
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
